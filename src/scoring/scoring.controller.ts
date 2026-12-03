import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { League, LeagueAccess, LeagueAccessGuard, LeagueCtx } from '../leagues/league-access.guard';
import {
  FinalizeGameweekResponseDto,
  GameweekTeamPointsResponseDto,
  MyGameweekPointsResponseDto,
  ScoreGameweekResponseDto,
} from './dto/scoring-response.dto';
import { ScoringService } from './scoring.service';

@ApiTags('scoring')
@ApiBearerAuth()
@UseGuards(LeagueAccessGuard)
@Controller('leagues/:leagueId/gameweeks/:gameweekId')
export class ScoringController {
  constructor(private readonly scoring: ScoringService) {}

  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post('score')
  @ApiOkResponse({ type: ScoreGameweekResponseDto, description: 'Team totals computed from frozen squad snapshots, captains, cards and transfer penalties; re-runnable until finalized' })
  score(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('gameweekId', ParseUUIDPipe) id: string) {
    return this.scoring.scoreGameweek(l.leagueId, u.id, id);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post('finalize')
  @ApiOkResponse({ type: FinalizeGameweekResponseDto, description: 'Results published; members notified. Refuses if any calculation is stale.' })
  finalize(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('gameweekId', ParseUUIDPipe) id: string) {
    return this.scoring.finalizeGameweek(l.leagueId, u.id, id);
  }
  @Get('points')
  @ApiOkResponse({ type: GameweekTeamPointsResponseDto, isArray: true, description: 'Ranked team totals; members only after FINALIZED, admins also while SCORING' })
  points(@League() l: LeagueCtx, @Param('gameweekId', ParseUUIDPipe) id: string) {
    return this.scoring.gameweekPoints(l.leagueId, id, l.role);
  }
  @Get('points/me')
  @ApiOkResponse({ type: MyGameweekPointsResponseDto, description: "The caller's own total and breakdown, available as soon as the gameweek is being scored" })
  mine(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('gameweekId', ParseUUIDPipe) id: string) {
    return this.scoring.myGameweekPoints(l.leagueId, id, u.id);
  }
}
