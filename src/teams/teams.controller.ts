import { Body, Controller, Get, Post, Put, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { League, LeagueAccess, LeagueAccessGuard, LeagueCtx } from '../leagues/league-access.guard';
import { CaptainService } from './captain.service';
import { CreateTeamDto, SetCaptainDto, TransferDto } from './dto/team.dto';
import {
  MyTeamResponseDto,
  SetCaptainResponseDto,
  TeamCreatedResponseDto,
  TeamSummaryResponseDto,
  TransferResponseDto,
} from './dto/team-response.dto';
import { TeamsService } from './teams.service';
import { TransfersService } from './transfers.service';

@ApiTags('teams')
@ApiBearerAuth()
@UseGuards(LeagueAccessGuard)
@Controller('leagues/:leagueId/teams')
export class TeamsController {
  constructor(
    private readonly teams: TeamsService,
    private readonly transfers: TransfersService,
    private readonly captain: CaptainService,
  ) {}

  @Get()
  @ApiOkResponse({ type: TeamSummaryResponseDto, isArray: true, description: 'All teams in the league, oldest first (no squad contents)' })
  list(@League() l: LeagueCtx) {
    return this.teams.listInLeague(l.leagueId);
  }

  @LeagueAccess('MEMBER', { write: true }) @Post()
  @ApiCreatedResponse({ type: TeamCreatedResponseDto, description: 'Team created with the rule-config starting budget; season cards granted' })
  create(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: CreateTeamDto) {
    return this.teams.create(l.leagueId, u.id, dto.name);
  }

  @Get('me')
  @ApiOkResponse({ type: MyTeamResponseDto, description: 'The caller’s team with its private squad and the currently open gameweek' })
  mine(@League() l: LeagueCtx, @CurrentUser() u: AuthUser) {
    return this.teams.mine(l.leagueId, u.id);
  }

  @LeagueAccess('MEMBER', { write: true }) @Post('me/transfers')
  @ApiOperation({ summary: '201 = applied, 200 = idempotent replay of an earlier identical request' })
  @ApiCreatedResponse({ type: TransferResponseDto, description: 'Transfer applied (new transfer ledger row)' })
  @ApiOkResponse({ type: TransferResponseDto, description: 'Idempotent replay: this idempotencyKey was already used for the same transfer' })
  async transfer(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: TransferDto, @Res({ passthrough: true }) res: Response) {
    const r = await this.transfers.execute(l.leagueId, u.id, dto);
    res.status(r.replayed ? 200 : 201);
    return r.transfer;
  }

  @LeagueAccess('MEMBER', { write: true }) @Put('me/captain')
  @ApiOkResponse({ type: SetCaptainResponseDto, description: 'Captain set or changed for the open gameweek' })
  setCaptain(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: SetCaptainDto) {
    return this.captain.set(l.leagueId, u.id, dto.playerId);
  }

  @Get('me/transfers')
  @ApiOkResponse({ type: TransferResponseDto, isArray: true, description: 'The caller’s transfer ledger, newest first, max 200' })
  history(@League() l: LeagueCtx, @CurrentUser() u: AuthUser) {
    return this.transfers.history(l.leagueId, u.id);
  }
}
