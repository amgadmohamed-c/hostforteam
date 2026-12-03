import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { RequireVerifiedEmail } from '../auth/verified-email.guard';
import { League, LeagueAccess, LeagueAccessGuard, LeagueCtx } from '../leagues/league-access.guard';
import { ApplicationsService } from './applications.service';
import {
  ApplyDto,
  ApproveApplicationDto,
  CreatePlayerDto,
  DecisionDto,
  ListApplicationsQuery,
  ListLinkRequestsQuery,
  ListPlayersQuery,
  UpdatePlayerDto,
} from './dto/player.dto';
import {
  AdminApplicationItemDto,
  ApplicationResponseDto,
  ApproveApplicationResponseDto,
  ApproveLinkResponseDto,
  LinkRequestAdminItemDto,
  LinkRequestResponseDto,
  PlayerListResponseDto,
  PlayerResponseDto,
  RejectApplicationResponseDto,
  RejectLinkResponseDto,
} from './dto/player-response.dto';
import { PlayersService } from './players.service';

@ApiTags('players')
@ApiBearerAuth()
@UseGuards(LeagueAccessGuard)
@Controller('leagues/:leagueId')
export class PlayersController {
  constructor(
    private readonly players: PlayersService,
    private readonly apps: ApplicationsService,
  ) {}

  // ---- players (members read, admins write)
  @Get('players')
  @ApiOkResponse({ type: PlayerListResponseDto, description: 'Paginated player list (filter by position, eligibility, name; archived excluded by default)' })
  list(@League() l: LeagueCtx, @Query() q: ListPlayersQuery) {
    return this.players.list(l.leagueId, q);
  }
  @Get('players/:playerId')
  @ApiOkResponse({ type: PlayerResponseDto })
  get(@League() l: LeagueCtx, @Param('playerId', ParseUUIDPipe) id: string) {
    return this.players.get(l.leagueId, id);
  }
  @LeagueAccess('ADMIN', { write: true }) @Post('players')
  @ApiCreatedResponse({ type: PlayerResponseDto, description: 'Player created (ADMIN_CREATED source, ELIGIBLE by default)' })
  create(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: CreatePlayerDto) {
    return this.players.create(l.leagueId, u.id, dto);
  }
  @LeagueAccess('ADMIN', { write: true }) @Patch('players/:playerId')
  @ApiOkResponse({ type: PlayerResponseDto, description: 'Player updated; position/price/rating changes are recorded in history tables' })
  update(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('playerId', ParseUUIDPipe) id: string, @Body() dto: UpdatePlayerDto) {
    return this.players.update(l.leagueId, u.id, id, dto);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post('players/:playerId/archive')
  @ApiOkResponse({ type: PlayerResponseDto, description: 'Soft-deleted player; already-archived players return unchanged' })
  archive(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('playerId', ParseUUIDPipe) id: string) {
    return this.players.archive(l.leagueId, u.id, id);
  }

  // ---- applications to become a player
  @RequireVerifiedEmail() @LeagueAccess('MEMBER', { write: true }) @Post('applications')
  @ApiCreatedResponse({ type: ApplicationResponseDto, description: 'Application submitted (PENDING); one pending application per user' })
  apply(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: ApplyDto) {
    return this.apps.apply(l.leagueId, u.id, dto.note);
  }
  @Get('applications/mine')
  @ApiOkResponse({ type: ApplicationResponseDto, isArray: true, description: "The caller's own applications, newest first" })
  mine(@League() l: LeagueCtx, @CurrentUser() u: AuthUser) {
    return this.apps.listMine(l.leagueId, u.id);
  }
  @LeagueAccess('ADMIN') @Get('applications')
  @ApiOkResponse({ type: AdminApplicationItemDto, isArray: true, description: 'All applications (optionally filtered by status) with applicant summaries, oldest first' })
  listApps(@League() l: LeagueCtx, @Query() q: ListApplicationsQuery) {
    return this.apps.listForAdmin(l.leagueId, q.status);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post('applications/:applicationId/approve')
  @ApiOkResponse({ type: ApproveApplicationResponseDto, description: 'Application approved; a linked player identity is created' })
  approve(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('applicationId', ParseUUIDPipe) id: string, @Body() dto: ApproveApplicationDto) {
    return this.apps.approve(l.leagueId, u.id, id, dto);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post('applications/:applicationId/reject')
  @ApiOkResponse({ type: RejectApplicationResponseDto, description: 'Application rejected with an optional decision note' })
  reject(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('applicationId', ParseUUIDPipe) id: string, @Body() dto: DecisionDto) {
    return this.apps.reject(l.leagueId, u.id, id, dto.decisionNote);
  }

  // ---- linking an existing player to your account
  @LeagueAccess('MEMBER', { write: true }) @Post('players/:playerId/link-requests')
  @ApiCreatedResponse({ type: LinkRequestResponseDto, description: 'Link request created (PENDING); never matched by name' })
  requestLink(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('playerId', ParseUUIDPipe) id: string) {
    return this.apps.requestLink(l.leagueId, u.id, id);
  }
  @LeagueAccess('ADMIN') @Get('link-requests')
  @ApiOkResponse({ type: LinkRequestAdminItemDto, isArray: true, description: 'All link requests (optionally filtered by status), oldest first' })
  listLinks(@League() l: LeagueCtx, @Query() q: ListLinkRequestsQuery) {
    return this.apps.listLinkRequests(l.leagueId, q.status);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post('link-requests/:requestId/approve')
  @ApiOkResponse({ type: ApproveLinkResponseDto, description: 'Request approved; the player is linked to the requester and competing requests are rejected' })
  approveLink(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('requestId', ParseUUIDPipe) id: string) {
    return this.apps.approveLink(l.leagueId, u.id, id);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post('link-requests/:requestId/reject')
  @ApiOkResponse({ type: RejectLinkResponseDto, description: 'Request rejected; the player stays unlinked' })
  rejectLink(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('requestId', ParseUUIDPipe) id: string) {
    return this.apps.rejectLink(l.leagueId, u.id, id);
  }
}
