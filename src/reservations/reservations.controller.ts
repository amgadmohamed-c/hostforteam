import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { League, LeagueAccess, LeagueAccessGuard, LeagueCtx } from '../leagues/league-access.guard';
import { CreateReservationDto, RsvpDto, UpdateReservationDto } from './dto/reservation.dto';
import {
  ReservationResponseDto,
  ReservationResponsesResponseDto,
  ReservationTransitionResponseDto,
  RsvpResponseDto,
} from './dto/reservation-response.dto';
import { ReservationsService } from './reservations.service';

@ApiTags('reservations')
@ApiBearerAuth()
@UseGuards(LeagueAccessGuard)
@Controller('leagues/:leagueId/reservations')
export class ReservationsController {
  constructor(private readonly svc: ReservationsService) {}

  @Get()
  @ApiOkResponse({ type: ReservationResponseDto, isArray: true, description: 'Reservations, newest first, max 100; members never see DRAFT rows' })
  list(@League() l: LeagueCtx) {
    return this.svc.list(l.leagueId, l.role);
  }
  @Get(':id')
  @ApiOkResponse({ type: ReservationResponseDto, description: 'Single reservation; DRAFT rows are admin-only (404 for members)' })
  get(@League() l: LeagueCtx, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(l.leagueId, id, l.role);
  }
  @LeagueAccess('ADMIN', { write: true }) @Post()
  @ApiCreatedResponse({ type: ReservationResponseDto, description: 'Reservation created as DRAFT' })
  create(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: CreateReservationDto) {
    return this.svc.create(l.leagueId, u.id, dto);
  }
  @LeagueAccess('ADMIN', { write: true }) @Patch(':id')
  @ApiOkResponse({ type: ReservationResponseDto, description: 'Updated reservation; CANCELLED/CLOSED rows cannot be edited' })
  update(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateReservationDto) {
    return this.svc.update(l.leagueId, u.id, id, dto);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':id/publish')
  @ApiOkResponse({ type: ReservationTransitionResponseDto, description: 'DRAFT → PUBLISHED; RSVPs open' })
  publish(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.publish(l.leagueId, u.id, id);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':id/cancel')
  @ApiOkResponse({ type: ReservationTransitionResponseDto, description: 'DRAFT/PUBLISHED → CANCELLED' })
  cancel(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.cancel(l.leagueId, u.id, id);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':id/close')
  @ApiOkResponse({ type: ReservationTransitionResponseDto, description: 'PUBLISHED → CLOSED; RSVPs stop' })
  close(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.close(l.leagueId, u.id, id);
  }
  @LeagueAccess('MEMBER', { write: true }) @Put(':id/rsvp')
  @ApiOkResponse({ type: RsvpResponseDto, description: 'RSVP recorded for the player linked to the caller (upsert, until the deadline)' })
  rsvp(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RsvpDto) {
    return this.svc.rsvp(l.leagueId, u.id, id, dto.status);
  }
  @Get(':id/responses')
  @ApiOkResponse({ type: ReservationResponsesResponseDto, description: 'Response counts and the caller’s own answer; admins additionally get the per-player list' })
  responses(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.responses(l.leagueId, id, u.id, l.role);
  }
}
