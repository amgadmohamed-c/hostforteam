import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { League, LeagueAccess, LeagueAccessGuard, LeagueCtx } from '../leagues/league-access.guard';
import { CreateGameweekDto } from './dto/gameweek.dto';
import { GameweekResponseDto } from './dto/gameweek-response.dto';
import { GameweeksService } from './gameweeks.service';

@ApiTags('gameweeks')
@ApiBearerAuth()
@UseGuards(LeagueAccessGuard)
@Controller('leagues/:leagueId/gameweeks')
export class GameweeksController {
  constructor(private readonly gws: GameweeksService) {}

  @Get()
  @ApiOkResponse({ type: GameweekResponseDto, isArray: true, description: 'All gameweeks of the league, number ascending' })
  list(@League() l: LeagueCtx) {
    return this.gws.list(l.leagueId);
  }
  @Get(':gameweekId')
  @ApiOkResponse({ type: GameweekResponseDto })
  get(@League() l: LeagueCtx, @Param('gameweekId', ParseUUIDPipe) id: string) {
    return this.gws.get(l.leagueId, id);
  }
  @LeagueAccess('ADMIN', { write: true }) @Post()
  @ApiCreatedResponse({ type: GameweekResponseDto, description: 'Next sequential gameweek, created UPCOMING with the current rule version frozen in' })
  create(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: CreateGameweekDto) {
    return this.gws.create(l.leagueId, u.id, dto);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':gameweekId/open')
  @ApiOkResponse({ type: GameweekResponseDto, description: 'UPCOMING → OPEN; at most one OPEN gameweek per league' })
  open(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('gameweekId', ParseUUIDPipe) id: string) {
    return this.gws.open(l.leagueId, u.id, id);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':gameweekId/lock')
  @ApiOkResponse({ type: GameweekResponseDto, description: 'OPEN → LOCKED; every squad is snapshotted and the transfer market closes' })
  lock(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('gameweekId', ParseUUIDPipe) id: string) {
    return this.gws.lock(l.leagueId, u.id, id);
  }
}
