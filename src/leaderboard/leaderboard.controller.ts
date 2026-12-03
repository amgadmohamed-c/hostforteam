import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { League, LeagueAccess, LeagueAccessGuard, LeagueCtx } from '../leagues/league-access.guard';
import { LeaderboardQuery, SetAwardDto } from './dto/leaderboard.dto';
import { AwardResponseDto, SetAwardResponseDto, StandingsResponseDto } from './dto/leaderboard-response.dto';
import { LeaderboardService } from './leaderboard.service';

@ApiTags('leaderboard')
@ApiBearerAuth()
@UseGuards(LeagueAccessGuard)
@Controller('leagues/:leagueId')
export class LeaderboardController {
  constructor(private readonly leaderboard: LeaderboardService) {}

  @Get('leaderboard')
  @ApiOkResponse({ type: StandingsResponseDto, description: 'Season standings from FINALIZED gameweeks only, with rank movement vs the previous finalized gameweek' })
  standings(@League() l: LeagueCtx, @Query() q: LeaderboardQuery) {
    return this.leaderboard.standings(l.leagueId, q.upToGameweek);
  }
  @Get('awards')
  @ApiOkResponse({ type: AwardResponseDto, isArray: true, description: 'Weekly awards, newest gameweek first' })
  awards(@League() l: LeagueCtx) {
    return this.leaderboard.listAwards(l.leagueId);
  }
  @LeagueAccess('ADMIN', { write: true }) @Put('gameweeks/:gameweekId/award')
  @ApiOkResponse({ type: SetAwardResponseDto, description: 'Award set (or replaced) for a finalized gameweek; league members are notified' })
  setAward(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('gameweekId', ParseUUIDPipe) id: string, @Body() dto: SetAwardDto) {
    return this.leaderboard.setAward(l.leagueId, u.id, id, dto);
  }
}
