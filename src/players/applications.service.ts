import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { isUniqueViolation } from '../common/prisma-errors';
import { ConflictError, NotFoundError } from '../domain/errors';
import { assertPlayerNumbers, assertPositions } from '../domain/leagues/player-rules';
import { PrismaService } from '../prisma/prisma.service';
import { ApproveApplicationDto } from './dto/player.dto';
import { playerView } from './players.service';

type AppStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

@Injectable()
export class ApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------ player applications
  async apply(leagueId: string, userId: string, note?: string) {
    const existingPlayer = await this.prisma.player.findFirst({ where: { leagueId, linkedUserId: userId, archivedAt: null } });
    if (existingPlayer) throw new ConflictError('ALREADY_A_PLAYER', 'You are already registered as a player in this league');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const app = await tx.playerApplication.create({ data: { leagueId, userId, note: note?.trim() } });
        await this.audit.record(tx, { leagueId, actorId: userId, action: 'application.submitted', resourceType: 'PlayerApplication', resourceId: app.id });
        return this.appView(app);
      });
    } catch (e) {
      // one_pending_application partial unique index
      if (isUniqueViolation(e)) throw new ConflictError('APPLICATION_PENDING', 'You already have a pending application');
      throw e;
    }
  }

  async listForAdmin(leagueId: string, status?: AppStatus) {
    const rows = await this.prisma.playerApplication.findMany({
      where: { leagueId, ...(status ? { status } : {}) },
      include: { user: { include: { profile: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((a) => ({ ...this.appView(a), applicant: { userId: a.userId, displayName: a.user.profile?.displayName ?? null } }));
  }

  async listMine(leagueId: string, userId: string) {
    const rows = await this.prisma.playerApplication.findMany({ where: { leagueId, userId }, orderBy: { createdAt: 'desc' } });
    return rows.map((a) => this.appView(a));
  }

  async approve(leagueId: string, actorId: string, applicationId: string, dto: ApproveApplicationDto) {
    assertPositions(dto.primaryPosition, dto.secondaryPosition);
    assertPlayerNumbers(dto.ratingCenti, dto.priceUnits);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const app = await tx.playerApplication.findFirst({ where: { id: applicationId, leagueId }, include: { user: { include: { profile: true } } } });
        if (!app) throw new NotFoundError('APPLICATION_NOT_FOUND', 'Application not found');
        const m = await tx.leagueMembership.findUnique({ where: { leagueId_userId: { leagueId, userId: app.userId } } });
        if (!m || m.leftAt) throw new ConflictError('APPLICANT_NOT_MEMBER', 'The applicant is no longer a member of this league');
        // Claim the decision atomically: of two admins deciding at once, exactly one wins.
        const claimed = await tx.playerApplication.updateMany({
          where: { id: app.id, status: 'PENDING' },
          data: { status: 'APPROVED', decidedById: actorId, decidedAt: new Date() },
        });
        if (claimed.count !== 1) throw new ConflictError('ALREADY_DECIDED', 'This application was already decided');
        const player = await tx.player.create({
          data: {
            leagueId,
            linkedUserId: app.userId,
            name: (dto.name ?? app.user.profile?.displayName ?? 'Player').trim(),
            primaryPosition: dto.primaryPosition,
            secondaryPosition: dto.secondaryPosition,
            ratingCenti: dto.ratingCenti,
            priceUnits: dto.priceUnits,
            source: 'APPLICATION',
          },
        });
        await this.audit.record(tx, { leagueId, actorId, action: 'application.approved', resourceType: 'PlayerApplication', resourceId: app.id, after: { playerId: player.id } });
        return { applicationId: app.id, player: playerView(player) };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictError('ALREADY_LINKED', 'That user is already linked to a player in this league');
      throw e;
    }
  }

  async reject(leagueId: string, actorId: string, applicationId: string, decisionNote?: string) {
    return this.prisma.$transaction(async (tx) => {
      const app = await tx.playerApplication.findFirst({ where: { id: applicationId, leagueId } });
      if (!app) throw new NotFoundError('APPLICATION_NOT_FOUND', 'Application not found');
      const claimed = await tx.playerApplication.updateMany({
        where: { id: app.id, status: 'PENDING' },
        data: { status: 'REJECTED', decidedById: actorId, decidedAt: new Date(), decisionNote: decisionNote?.trim() },
      });
      if (claimed.count !== 1) throw new ConflictError('ALREADY_DECIDED', 'This application was already decided');
      await this.audit.record(tx, { leagueId, actorId, action: 'application.rejected', resourceType: 'PlayerApplication', resourceId: app.id });
      return { applicationId: app.id, status: 'REJECTED' as const };
    });
  }

  // ------------------------------------------------------- link requests
  // A member claims an existing admin-created, unlinked player as themselves. Never matched by name.
  async requestLink(leagueId: string, userId: string, playerId: string) {
    const player = await this.prisma.player.findFirst({ where: { id: playerId, leagueId, archivedAt: null } });
    if (!player) throw new NotFoundError('PLAYER_NOT_FOUND', 'Player not found');
    if (player.linkedUserId) throw new ConflictError('ALREADY_LINKED', 'This player is already linked to an account');
    const mine = await this.prisma.player.findFirst({ where: { leagueId, linkedUserId: userId, archivedAt: null } });
    if (mine) throw new ConflictError('ALREADY_A_PLAYER', 'You are already linked to a player in this league');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const req = await tx.playerLinkRequest.create({ data: { playerId, userId } });
        await this.audit.record(tx, { leagueId, actorId: userId, action: 'link_request.submitted', resourceType: 'PlayerLinkRequest', resourceId: req.id, after: { playerId } });
        return { id: req.id, playerId, status: req.status };
      });
    } catch (e) {
      // one_pending_link_request partial unique index
      if (isUniqueViolation(e)) throw new ConflictError('LINK_REQUEST_PENDING', 'You already have a pending request for this player');
      throw e;
    }
  }

  async listLinkRequests(leagueId: string, status?: AppStatus) {
    const rows = await this.prisma.playerLinkRequest.findMany({
      where: { player: { leagueId }, ...(status ? { status } : {}) },
      include: { player: true },
      orderBy: { createdAt: 'asc' },
    });
    const users = await this.prisma.userProfile.findMany({ where: { userId: { in: rows.map((r) => r.userId) } } });
    const names = new Map(users.map((u) => [u.userId, u.displayName]));
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      createdAt: r.createdAt,
      player: { id: r.player.id, name: r.player.name },
      requester: { userId: r.userId, displayName: names.get(r.userId) ?? null },
    }));
  }

  async approveLink(leagueId: string, actorId: string, requestId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const req = await tx.playerLinkRequest.findFirst({ where: { id: requestId, player: { leagueId } } });
        if (!req) throw new NotFoundError('LINK_REQUEST_NOT_FOUND', 'Link request not found');
        const m = await tx.leagueMembership.findUnique({ where: { leagueId_userId: { leagueId, userId: req.userId } } });
        if (!m || m.leftAt) throw new ConflictError('REQUESTER_NOT_MEMBER', 'The requester is no longer a member of this league');
        const now = new Date();
        const claimed = await tx.playerLinkRequest.updateMany({ where: { id: req.id, status: 'PENDING' }, data: { status: 'APPROVED', decidedById: actorId, decidedAt: now } });
        if (claimed.count !== 1) throw new ConflictError('ALREADY_DECIDED', 'This request was already decided');
        // Only links if still unlinked; unique(leagueId, linkedUserId) guards "one identity per user".
        const linked = await tx.player.updateMany({ where: { id: req.playerId, linkedUserId: null, archivedAt: null }, data: { linkedUserId: req.userId } });
        if (linked.count !== 1) throw new ConflictError('ALREADY_LINKED', 'This player is already linked or archived');
        await tx.playerLinkRequest.updateMany({ where: { playerId: req.playerId, status: 'PENDING' }, data: { status: 'REJECTED', decidedById: actorId, decidedAt: now } });
        await this.audit.record(tx, { leagueId, actorId, action: 'link_request.approved', resourceType: 'PlayerLinkRequest', resourceId: req.id, after: { playerId: req.playerId, userId: req.userId } });
        return { id: req.id, status: 'APPROVED' as const, playerId: req.playerId, userId: req.userId };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictError('ALREADY_LINKED', 'That user is already linked to a player in this league');
      throw e;
    }
  }

  async rejectLink(leagueId: string, actorId: string, requestId: string) {
    return this.prisma.$transaction(async (tx) => {
      const req = await tx.playerLinkRequest.findFirst({ where: { id: requestId, player: { leagueId } } });
      if (!req) throw new NotFoundError('LINK_REQUEST_NOT_FOUND', 'Link request not found');
      const claimed = await tx.playerLinkRequest.updateMany({ where: { id: req.id, status: 'PENDING' }, data: { status: 'REJECTED', decidedById: actorId, decidedAt: new Date() } });
      if (claimed.count !== 1) throw new ConflictError('ALREADY_DECIDED', 'This request was already decided');
      await this.audit.record(tx, { leagueId, actorId, action: 'link_request.rejected', resourceType: 'PlayerLinkRequest', resourceId: req.id });
      return { id: req.id, status: 'REJECTED' as const };
    });
  }

  private appView(a: { id: string; leagueId: string; userId: string; status: string; note: string | null; decisionNote?: string | null; decidedAt: Date | null; createdAt: Date }) {
    return { id: a.id, leagueId: a.leagueId, userId: a.userId, status: a.status, note: a.note, decisionNote: a.decisionNote ?? null, decidedAt: a.decidedAt, createdAt: a.createdAt };
  }
}
