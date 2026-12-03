import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { isAdminLimitViolation, isUniqueViolation, lockLeague } from '../common/prisma-errors';
import { ConflictError, DomainError, NotFoundError } from '../domain/errors';
import {
  MAX_ADMINS_INCL_OWNER,
  Role,
  assertCanRemove,
  assertCanSetRole,
  assertCanTransferOwnership,
  generateInviteCode,
  normalizeInviteCode,
} from '../domain/leagues/membership-policy';
import { PrismaService } from '../prisma/prisma.service';
import { RuleVersionsService } from '../rules/rule-versions.service';

const leagueView = (l: { id: string; name: string; description: string | null; status: string; ownerId: string; createdAt: Date; activatedAt: Date | null }) => ({
  id: l.id,
  name: l.name,
  description: l.description,
  status: l.status,
  ownerId: l.ownerId,
  createdAt: l.createdAt,
  activatedAt: l.activatedAt,
});

@Injectable()
export class LeaguesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rules: RuleVersionsService,
  ) {}

  // ------------------------------------------------------------------ leagues
  async create(userId: string, input: { name: string; description?: string }) {
    // Invite code is unique in the DB; retry on the (astronomically rare) collision.
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const league = await tx.league.create({
            data: {
              name: input.name.trim(),
              description: input.description?.trim(),
              ownerId: userId,
              inviteCode: generateInviteCode(),
              memberships: { create: { userId, role: 'OWNER' } },
            },
          });
          await this.audit.record(tx, { leagueId: league.id, actorId: userId, action: 'league.created', resourceType: 'League', resourceId: league.id, after: { name: league.name } });
          return { ...leagueView(league), inviteCode: league.inviteCode, myRole: 'OWNER' as Role };
        });
      } catch (e) {
        if (!isUniqueViolation(e) || attempt === 4) throw e;
      }
    }
    throw new Error('unreachable');
  }

  async listMine(userId: string) {
    const rows = await this.prisma.leagueMembership.findMany({
      where: { userId, leftAt: null, league: { archivedAt: null } },
      include: { league: true },
      orderBy: { joinedAt: 'desc' },
    });
    return rows.map((m) => ({ ...leagueView(m.league), myRole: m.role }));
  }

  async get(leagueId: string, role: Role) {
    const l = await this.prisma.league.findUniqueOrThrow({ where: { id: leagueId } });
    // The invite code is a join credential: admins and the owner only.
    return { ...leagueView(l), myRole: role, ...(role !== 'MEMBER' ? { inviteCode: l.inviteCode } : {}) };
  }

  async update(leagueId: string, actorId: string, input: { name?: string; description?: string }) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.league.findUniqueOrThrow({ where: { id: leagueId } });
      const after = await tx.league.update({
        where: { id: leagueId },
        data: { name: input.name?.trim(), description: input.description?.trim() },
      });
      await this.audit.record(tx, { leagueId, actorId, action: 'league.updated', resourceType: 'League', resourceId: leagueId, before: { name: before.name, description: before.description }, after: { name: after.name, description: after.description } });
      return leagueView(after);
    });
  }

  async rotateInviteCode(leagueId: string, actorId: string) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const l = await tx.league.update({ where: { id: leagueId }, data: { inviteCode: generateInviteCode() } });
          await this.audit.record(tx, { leagueId, actorId, action: 'league.invite_rotated', resourceType: 'League', resourceId: leagueId });
          return { inviteCode: l.inviteCode };
        });
      } catch (e) {
        if (!isUniqueViolation(e) || attempt === 4) throw e;
      }
    }
    throw new Error('unreachable');
  }

  async activate(leagueId: string, actorId: string) {
    // A league cannot go live without a published rule version (gameweeks freeze one).
    return this.transition(leagueId, actorId, ['DRAFT'], { status: 'ACTIVE', activatedAt: new Date() }, 'league.activated', (tx) =>
      this.rules.ensureInitialVersion(tx, leagueId, actorId),
    );
  }
  async archive(leagueId: string, actorId: string) {
    return this.transition(leagueId, actorId, ['DRAFT', 'ACTIVE'], { status: 'ARCHIVED', archivedAt: new Date() }, 'league.archived');
  }
  private async transition(leagueId: string, actorId: string, from: string[], data: Prisma.LeagueUpdateInput, action: string, beforeUpdate?: (tx: Prisma.TransactionClient) => Promise<void>) {
    return this.prisma.$transaction(async (tx) => {
      await lockLeague(tx, leagueId);
      const l = await tx.league.findUniqueOrThrow({ where: { id: leagueId } });
      if (!from.includes(l.status)) throw new ConflictError('INVALID_LEAGUE_STATE', `Cannot do this while the league is ${l.status}`);
      await beforeUpdate?.(tx);
      const after = await tx.league.update({ where: { id: leagueId }, data });
      await this.audit.record(tx, { leagueId, actorId, action, resourceType: 'League', resourceId: leagueId, before: { status: l.status }, after: { status: after.status } });
      return leagueView(after);
    });
  }

  // --------------------------------------------------------------- membership
  async join(userId: string, rawCode: string) {
    const league = await this.prisma.league.findUnique({ where: { inviteCode: normalizeInviteCode(rawCode) } });
    // One generic error for unknown/archived so codes cannot be enumerated or probed.
    if (!league || league.status === 'ARCHIVED') throw new NotFoundError('INVITE_INVALID', 'Invalid invite code');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.leagueMembership.findUnique({ where: { leagueId_userId: { leagueId: league.id, userId } } });
        if (existing && !existing.leftAt) throw new ConflictError('ALREADY_MEMBER', 'You are already in this league');
        if (existing) {
          await tx.leagueMembership.update({ where: { id: existing.id }, data: { leftAt: null, role: 'MEMBER', joinedAt: new Date() } });
        } else {
          await tx.leagueMembership.create({ data: { leagueId: league.id, userId, role: 'MEMBER' } });
        }
        await this.audit.record(tx, { leagueId: league.id, actorId: userId, action: 'member.joined', resourceType: 'LeagueMembership', resourceId: userId });
        return { ...leagueView(league), myRole: 'MEMBER' as Role };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictError('ALREADY_MEMBER', 'You are already in this league');
      throw e;
    }
  }

  async leave(leagueId: string, userId: string, role: Role) {
    if (role === 'OWNER') throw new ConflictError('OWNER_CANNOT_LEAVE', 'Transfer ownership before leaving');
    await this.deactivate(leagueId, userId, userId, 'member.left');
  }

  async listMembers(leagueId: string) {
    const rows = await this.prisma.leagueMembership.findMany({
      where: { leagueId, leftAt: null },
      include: { user: { include: { profile: true } } },
      orderBy: [{ joinedAt: 'asc' }],
    });
    return rows.map((m) => ({ userId: m.userId, role: m.role, joinedAt: m.joinedAt, displayName: m.user.profile?.displayName ?? null }));
  }

  async setRole(leagueId: string, actor: { id: string; role: Role }, targetUserId: string, newRole: Role) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockLeague(tx, leagueId);
        const target = await this.activeMember(tx, leagueId, targetUserId);
        const admins = await tx.leagueMembership.count({ where: { leagueId, leftAt: null, role: { in: ['OWNER', 'ADMIN'] } } });
        assertCanSetRole(actor.role, target.role, newRole, admins);
        if (target.role !== newRole) {
          await tx.leagueMembership.update({ where: { id: target.id }, data: { role: newRole } });
          await this.audit.record(tx, { leagueId, actorId: actor.id, action: 'member.role_changed', resourceType: 'LeagueMembership', resourceId: targetUserId, before: { role: target.role }, after: { role: newRole } });
        }
        return { userId: targetUserId, role: newRole };
      });
    } catch (e) {
      if (isAdminLimitViolation(e)) throw new ConflictError('ADMIN_LIMIT', `A league can have at most ${MAX_ADMINS_INCL_OWNER} admins including the owner`);
      throw e;
    }
  }

  async removeMember(leagueId: string, actor: { id: string; role: Role }, targetUserId: string) {
    await this.prisma.$transaction(async (tx) => {
      await lockLeague(tx, leagueId);
      const target = await this.activeMember(tx, leagueId, targetUserId);
      assertCanRemove(actor.role, target.role);
      await this.deactivateTx(tx, leagueId, targetUserId, actor.id, 'member.removed');
    });
  }

  async transferOwnership(leagueId: string, actorId: string, targetUserId: string) {
    if (targetUserId === actorId) throw new DomainError('INVALID_TARGET', 'You already own this league', 422);
    try {
      await this.prisma.$transaction(async (tx) => {
        await lockLeague(tx, leagueId);
        const target = await this.activeMember(tx, leagueId, targetUserId);
        const owner = await this.activeMember(tx, leagueId, actorId);
        if (owner.role !== 'OWNER') throw new ConflictError('NOT_OWNER', 'Ownership already changed');
        const admins = await tx.leagueMembership.count({ where: { leagueId, leftAt: null, role: { in: ['OWNER', 'ADMIN'] } } });
        assertCanTransferOwnership(target.role, admins);
        // Order matters: the partial unique index allows one OWNER at a time.
        await tx.leagueMembership.update({ where: { id: owner.id }, data: { role: 'ADMIN' } });
        await tx.leagueMembership.update({ where: { id: target.id }, data: { role: 'OWNER' } });
        await tx.league.update({ where: { id: leagueId }, data: { ownerId: targetUserId } });
        await this.audit.record(tx, { leagueId, actorId, action: 'league.ownership_transferred', resourceType: 'League', resourceId: leagueId, before: { ownerId: actorId }, after: { ownerId: targetUserId } });
      });
    } catch (e) {
      if (isAdminLimitViolation(e)) throw new ConflictError('ADMIN_LIMIT', 'Admin limit reached');
      throw e;
    }
  }

  // ----------------------------------------------------------------- internals
  private async activeMember(tx: Prisma.TransactionClient, leagueId: string, userId: string) {
    const m = await tx.leagueMembership.findUnique({ where: { leagueId_userId: { leagueId, userId } } });
    if (!m || m.leftAt) throw new NotFoundError('MEMBER_NOT_FOUND', 'Member not found in this league');
    return m;
  }
  private deactivate(leagueId: string, userId: string, actorId: string, action: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockLeague(tx, leagueId);
      await this.activeMember(tx, leagueId, userId);
      await this.deactivateTx(tx, leagueId, userId, actorId, action);
    });
  }
  private async deactivateTx(tx: Prisma.TransactionClient, leagueId: string, userId: string, actorId: string, action: string) {
    // Role reset keeps history in the audit log and the admin-cap count clean.
    await tx.leagueMembership.update({ where: { leagueId_userId: { leagueId, userId } }, data: { leftAt: new Date(), role: 'MEMBER' } });
    await this.audit.record(tx, { leagueId, actorId, action, resourceType: 'LeagueMembership', resourceId: userId });
  }
}
