import { Injectable } from '@nestjs/common';
import { Reservation } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ConflictError, DomainError, ForbiddenError, NotFoundError } from '../domain/errors';
import { Role, isAdminRole } from '../domain/leagues/membership-policy';
import { PrismaService } from '../prisma/prisma.service';
import { CreateReservationDto, UpdateReservationDto } from './dto/reservation.dto';

export function assertTimezone(tz: string): void {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    throw new DomainError('INVALID_TIMEZONE', `"${tz}" is not a valid IANA time zone`, 422);
  }
}
export function assertReservationDates(startsAt: Date, rsvpDeadline: Date): void {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(rsvpDeadline.getTime())) throw new DomainError('INVALID_DATES', 'Invalid date', 422);
  if (rsvpDeadline > startsAt) throw new DomainError('INVALID_DATES', 'rsvpDeadline must not be after startsAt', 422);
}

const view = (r: Reservation) => ({
  id: r.id, title: r.title, location: r.location, startsAt: r.startsAt, timezone: r.timezone,
  rsvpDeadline: r.rsvpDeadline, instructions: r.instructions, status: r.status,
});

@Injectable()
export class ReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(leagueId: string, actorId: string, dto: CreateReservationDto) {
    assertTimezone(dto.timezone);
    assertReservationDates(dto.startsAt, dto.rsvpDeadline);
    if (dto.startsAt <= new Date()) throw new DomainError('INVALID_DATES', 'startsAt must be in the future', 422);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.reservation.create({
        data: { leagueId, title: dto.title.trim(), location: dto.location.trim(), startsAt: dto.startsAt, timezone: dto.timezone, rsvpDeadline: dto.rsvpDeadline, instructions: dto.instructions?.trim(), createdById: actorId },
      });
      await this.audit.record(tx, { leagueId, actorId, action: 'reservation.created', resourceType: 'Reservation', resourceId: r.id, after: view(r) });
      return view(r);
    });
  }

  /** Members only see PUBLISHED/CLOSED/CANCELLED reservations; drafts are admin-only. */
  async list(leagueId: string, role: Role) {
    const rows = await this.prisma.reservation.findMany({
      where: { leagueId, ...(isAdminRole(role) ? {} : { status: { not: 'DRAFT' } }) },
      orderBy: { startsAt: 'desc' },
      take: 100,
    });
    return rows.map(view);
  }

  async get(leagueId: string, id: string, role: Role) {
    const r = await this.find(leagueId, id);
    if (r.status === 'DRAFT' && !isAdminRole(role)) throw new NotFoundError('RESERVATION_NOT_FOUND', 'Reservation not found');
    return view(r);
  }

  async update(leagueId: string, actorId: string, id: string, dto: UpdateReservationDto) {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.reservation.findFirst({ where: { id, leagueId } });
      if (!cur) throw new NotFoundError('RESERVATION_NOT_FOUND', 'Reservation not found');
      if (cur.status === 'CANCELLED' || cur.status === 'CLOSED') throw new ConflictError('INVALID_RESERVATION_STATE', `Reservation is ${cur.status}`);
      const startsAt = dto.startsAt ?? cur.startsAt;
      const rsvpDeadline = dto.rsvpDeadline ?? cur.rsvpDeadline;
      if (dto.timezone) assertTimezone(dto.timezone);
      assertReservationDates(startsAt, rsvpDeadline);
      const next = await tx.reservation.update({
        where: { id },
        data: { title: dto.title?.trim(), location: dto.location?.trim(), startsAt, timezone: dto.timezone, rsvpDeadline, instructions: dto.instructions?.trim() },
      });
      await this.audit.record(tx, { leagueId, actorId, action: 'reservation.updated', resourceType: 'Reservation', resourceId: id, before: view(cur), after: view(next) });
      return view(next);
    });
  }

  publish(leagueId: string, actorId: string, id: string) {
    return this.transition(leagueId, actorId, id, ['DRAFT'], 'PUBLISHED', 'reservation.published');
  }
  cancel(leagueId: string, actorId: string, id: string) {
    return this.transition(leagueId, actorId, id, ['DRAFT', 'PUBLISHED'], 'CANCELLED', 'reservation.cancelled');
  }
  close(leagueId: string, actorId: string, id: string) {
    return this.transition(leagueId, actorId, id, ['PUBLISHED'], 'CLOSED', 'reservation.closed');
  }

  /** A player answers for THEMSELVES: the caller must be linked to a player in this league. */
  async rsvp(leagueId: string, userId: string, id: string, status: 'IN' | 'NOT_SURE' | 'OUT') {
    const r = await this.find(leagueId, id);
    if (r.status !== 'PUBLISHED') throw new ConflictError('RSVP_CLOSED', 'This reservation is not open for responses');
    if (new Date() >= r.rsvpDeadline) throw new ConflictError('RSVP_DEADLINE_PASSED', 'The RSVP deadline has passed');
    const me = await this.prisma.player.findFirst({ where: { leagueId, linkedUserId: userId, archivedAt: null }, select: { id: true } });
    if (!me) throw new ForbiddenError('NO_LINKED_PLAYER', 'Only players linked to your account can RSVP');
    const row = await this.prisma.reservationResponse.upsert({
      where: { reservationId_playerId: { reservationId: id, playerId: me.id } },
      create: { reservationId: id, playerId: me.id, status },
      update: { status },
    });
    return { reservationId: id, playerId: me.id, status: row.status };
  }

  async responses(leagueId: string, id: string, userId: string, role: Role) {
    const r = await this.find(leagueId, id);
    if (r.status === 'DRAFT' && !isAdminRole(role)) throw new NotFoundError('RESERVATION_NOT_FOUND', 'Reservation not found');
    const rows = await this.prisma.reservationResponse.findMany({ where: { reservationId: id }, include: { reservation: false } });
    const counts = { IN: 0, NOT_SURE: 0, OUT: 0 };
    for (const x of rows) counts[x.status]++;
    const me = await this.prisma.player.findFirst({ where: { leagueId, linkedUserId: userId, archivedAt: null }, select: { id: true } });
    const mine = me ? (rows.find((x) => x.playerId === me.id)?.status ?? null) : null;
    if (!isAdminRole(role)) return { counts, mine };
    const players = await this.prisma.player.findMany({ where: { id: { in: rows.map((x) => x.playerId) } }, select: { id: true, name: true } });
    const names = new Map(players.map((p) => [p.id, p.name]));
    return { counts, mine, responses: rows.map((x) => ({ playerId: x.playerId, name: names.get(x.playerId) ?? null, status: x.status, updatedAt: x.updatedAt })) };
  }

  private async find(leagueId: string, id: string) {
    const r = await this.prisma.reservation.findFirst({ where: { id, leagueId } });
    if (!r) throw new NotFoundError('RESERVATION_NOT_FOUND', 'Reservation not found');
    return r;
  }

  private transition(leagueId: string, actorId: string, id: string, from: string[], to: 'PUBLISHED' | 'CANCELLED' | 'CLOSED', action: string) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.reservation.updateMany({ where: { id, leagueId, status: { in: from as never[] } }, data: { status: to } });
      if (claimed.count !== 1) {
        const exists = await tx.reservation.findFirst({ where: { id, leagueId }, select: { status: true } });
        if (!exists) throw new NotFoundError('RESERVATION_NOT_FOUND', 'Reservation not found');
        throw new ConflictError('INVALID_RESERVATION_STATE', `Cannot do this while the reservation is ${exists.status}`);
      }
      await this.audit.record(tx, { leagueId, actorId, action, resourceType: 'Reservation', resourceId: id, after: { status: to } });
      return { id, status: to };
    });
  }
}
