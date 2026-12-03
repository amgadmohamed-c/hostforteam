import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { League, LeagueAccess, LeagueAccessGuard, LeagueCtx } from '../leagues/league-access.guard';
import { ScoringService } from '../scoring/scoring.service';
import { CompleteMatchDto, ConfirmStatsDto, CreateMatchDto, SetLineupDto, SubmitStatsDto } from './dto/match.dto';
import {
  ConfirmStatsResponseDto,
  ConfirmedStatLineResponseDto,
  MatchDetailResponseDto,
  MatchResponseDto,
  SetLineupResponseDto,
  StatsOverviewResponseDto,
  StatsSubmissionResponseDto,
} from './dto/match-response.dto';
import { MatchesService } from './matches.service';
import { StatsService } from './stats.service';
import { MatchPointsResponseDto, ScoreMatchResponseDto } from '../scoring/dto/scoring-response.dto';

class ListMatchesQuery {
  @IsOptional() @IsUUID() gameweekId?: string;
}

@ApiTags('matches')
@ApiBearerAuth()
@UseGuards(LeagueAccessGuard)
@Controller('leagues/:leagueId/matches')
export class MatchesController {
  constructor(
    private readonly matches: MatchesService,
    private readonly stats: StatsService,
    private readonly scoring: ScoringService,
  ) {}

  @Get()
  @ApiOkResponse({ type: MatchResponseDto, isArray: true, description: 'Matches of the league (optionally filtered by gameweek), scheduledAt ascending, max 200' })
  list(@League() l: LeagueCtx, @Query() q: ListMatchesQuery) {
    return this.matches.list(l.leagueId, q.gameweekId);
  }
  @Get(':matchId')
  @ApiOkResponse({ type: MatchDetailResponseDto, description: 'Match detail; draft lineups are hidden (null) from members while SCHEDULED' })
  get(@League() l: LeagueCtx, @Param('matchId', ParseUUIDPipe) id: string) {
    return this.matches.get(l.leagueId, id, l.role);
  }

  @LeagueAccess('ADMIN', { write: true }) @Post()
  @ApiCreatedResponse({ type: MatchResponseDto, description: 'Match created in SCHEDULED state' })
  create(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: CreateMatchDto) {
    return this.matches.create(l.leagueId, u.id, dto);
  }
  @LeagueAccess('ADMIN', { write: true }) @Put(':matchId/lineup')
  @ApiOkResponse({ type: SetLineupResponseDto, description: 'Draft lineups replaced for both sides' })
  setLineup(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('matchId', ParseUUIDPipe) id: string, @Body() dto: SetLineupDto) {
    return this.matches.setLineup(l.leagueId, u.id, id, dto);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':matchId/finalize-lineup')
  @ApiOkResponse({ type: MatchResponseDto, description: 'Draft lineups frozen; status becomes LINEUP_FINALIZED' })
  finalize(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('matchId', ParseUUIDPipe) id: string) {
    return this.matches.finalizeLineup(l.leagueId, u.id, id);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':matchId/start')
  @ApiOkResponse({ type: MatchResponseDto, description: 'Status becomes IN_PROGRESS' })
  start(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('matchId', ParseUUIDPipe) id: string) {
    return this.matches.start(l.leagueId, u.id, id);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':matchId/complete')
  @ApiOkResponse({ type: MatchResponseDto, description: 'Status becomes COMPLETED with the submitted score' })
  complete(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('matchId', ParseUUIDPipe) id: string, @Body() dto: CompleteMatchDto) {
    return this.matches.complete(l.leagueId, u.id, id, dto);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':matchId/cancel')
  @ApiOkResponse({ type: MatchResponseDto, description: 'Status becomes CANCELLED' })
  cancel(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('matchId', ParseUUIDPipe) id: string) {
    return this.matches.cancel(l.leagueId, u.id, id);
  }

  // ---- statistics (admins)
  @LeagueAccess('ADMIN', { write: true }) @Post(':matchId/statistics/submissions')
  @ApiCreatedResponse({ type: StatsSubmissionResponseDto, description: 'Stat line appended (submissions are append-only; nothing is overwritten)' })
  submit(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('matchId', ParseUUIDPipe) id: string, @Body() dto: SubmitStatsDto) {
    return this.stats.submit(l.leagueId, u.id, id, dto.playerId, dto.stats);
  }
  @LeagueAccess('ADMIN') @Get(':matchId/statistics/submissions')
  @ApiOkResponse({ type: StatsOverviewResponseDto, description: 'Per player: all submissions, whether they conflict, and what is confirmed' })
  overview(@League() l: LeagueCtx, @Param('matchId', ParseUUIDPipe) id: string) {
    return this.stats.overview(l.leagueId, id);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':matchId/statistics/confirm')
  @ApiOkResponse({ type: ConfirmStatsResponseDto, description: 'Submission confirmed as the official stat line (creates or revises the MatchStatistic)' })
  confirm(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('matchId', ParseUUIDPipe) id: string, @Body() dto: ConfirmStatsDto) {
    return this.stats.confirm(l.leagueId, u.id, id, dto.submissionId);
  }
  @Get(':matchId/statistics')
  @ApiOkResponse({ type: ConfirmedStatLineResponseDto, isArray: true, description: 'Confirmed stat lines, playerId ascending' })
  confirmed(@League() l: LeagueCtx, @Param('matchId', ParseUUIDPipe) id: string) {
    return this.stats.confirmed(l.leagueId, id);
  }

  // ---- scoring
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':matchId/score')
  @ApiOkResponse({ type: ScoreMatchResponseDto, description: 'Confirmed stats turned into per-player base points; replayed=true if already scored' })
  score(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('matchId', ParseUUIDPipe) id: string) {
    return this.scoring.scoreMatch(l.leagueId, u.id, id);
  }
  @Get(':matchId/points')
  @ApiOkResponse({ type: MatchPointsResponseDto, isArray: true, description: 'Published per-player base points (match must be SCORED), highest first' })
  points(@League() l: LeagueCtx, @Param('matchId', ParseUUIDPipe) id: string) {
    return this.scoring.matchPoints(l.leagueId, id);
  }
}
