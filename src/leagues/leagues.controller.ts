import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { RequireVerifiedEmail } from '../auth/verified-email.guard';
import { CreateLeagueDto, JoinLeagueDto, SetRoleDto, TransferOwnershipDto, UpdateLeagueDto } from './dto/league.dto';
import {
  InviteCodeResponseDto,
  LeagueMemberResponseDto,
  LeagueResponseDto,
  LeagueWithRoleResponseDto,
  SetRoleResponseDto,
} from './dto/league-response.dto';
import { League, LeagueAccess, LeagueAccessGuard, LeagueCtx } from './league-access.guard';
import { LeaguesService } from './leagues.service';

@ApiTags('leagues')
@ApiBearerAuth()
@Controller('leagues')
export class LeaguesController {
  constructor(private readonly leagues: LeaguesService) {}

  @RequireVerifiedEmail() @Post()
  @ApiCreatedResponse({ type: LeagueWithRoleResponseDto, description: 'League created; the caller becomes OWNER and receives an invite code' })
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateLeagueDto) {
    return this.leagues.create(u.id, dto);
  }

  @Get()
  @ApiOkResponse({ type: LeagueWithRoleResponseDto, isArray: true, description: 'Leagues the caller is an active member of (invite codes are not included)' })
  mine(@CurrentUser() u: AuthUser) {
    return this.leagues.listMine(u.id);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @RequireVerifiedEmail() @HttpCode(200) @Post('join')
  @ApiOkResponse({ type: LeagueWithRoleResponseDto, description: 'Joined the league as MEMBER (or rejoined with role reset)' })
  join(@CurrentUser() u: AuthUser, @Body() dto: JoinLeagueDto) {
    return this.leagues.join(u.id, dto.inviteCode);
  }

  @UseGuards(LeagueAccessGuard) @Get(':leagueId')
  @ApiOkResponse({ type: LeagueWithRoleResponseDto, description: 'League details; inviteCode included for ADMIN/OWNER only' })
  get(@League() l: LeagueCtx) {
    return this.leagues.get(l.leagueId, l.role);
  }

  @UseGuards(LeagueAccessGuard) @LeagueAccess('ADMIN', { write: true }) @Patch(':leagueId')
  @ApiOkResponse({ type: LeagueResponseDto, description: 'Updated league (no role or invite code in the response)' })
  update(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: UpdateLeagueDto) {
    return this.leagues.update(l.leagueId, u.id, dto);
  }

  @UseGuards(LeagueAccessGuard) @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post(':leagueId/invite-code/rotate')
  @ApiOkResponse({ type: InviteCodeResponseDto, description: 'New invite code; the previous one is invalidated' })
  rotate(@League() l: LeagueCtx, @CurrentUser() u: AuthUser) {
    return this.leagues.rotateInviteCode(l.leagueId, u.id);
  }

  @UseGuards(LeagueAccessGuard) @LeagueAccess('OWNER', { write: true }) @HttpCode(200) @Post(':leagueId/activate')
  @ApiOkResponse({ type: LeagueResponseDto, description: 'League moved to ACTIVE; initial rule version published' })
  activate(@League() l: LeagueCtx, @CurrentUser() u: AuthUser) {
    return this.leagues.activate(l.leagueId, u.id);
  }

  @UseGuards(LeagueAccessGuard) @LeagueAccess('OWNER', { write: true }) @HttpCode(200) @Post(':leagueId/archive')
  @ApiOkResponse({ type: LeagueResponseDto, description: 'League moved to ARCHIVED' })
  archive(@League() l: LeagueCtx, @CurrentUser() u: AuthUser) {
    return this.leagues.archive(l.leagueId, u.id);
  }

  @UseGuards(LeagueAccessGuard) @LeagueAccess('OWNER', { write: true }) @HttpCode(204) @Post(':leagueId/transfer-ownership')
  @ApiNoContentResponse({ description: 'Ownership transferred; the previous owner becomes ADMIN' })
  async transfer(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: TransferOwnershipDto): Promise<void> {
    await this.leagues.transferOwnership(l.leagueId, u.id, dto.userId);
  }

  @UseGuards(LeagueAccessGuard) @LeagueAccess('MEMBER', { write: true }) @HttpCode(204) @Post(':leagueId/leave')
  @ApiNoContentResponse({ description: 'Membership deactivated (owners must transfer ownership first)' })
  async leave(@League() l: LeagueCtx, @CurrentUser() u: AuthUser): Promise<void> {
    await this.leagues.leave(l.leagueId, u.id, l.role);
  }

  @UseGuards(LeagueAccessGuard) @Get(':leagueId/members')
  @ApiOkResponse({ type: LeagueMemberResponseDto, isArray: true, description: 'Active members (leftAt = null), oldest join first' })
  members(@League() l: LeagueCtx) {
    return this.leagues.listMembers(l.leagueId);
  }

  @UseGuards(LeagueAccessGuard) @LeagueAccess('OWNER', { write: true }) @Patch(':leagueId/members/:userId/role')
  @ApiOkResponse({ type: SetRoleResponseDto, description: 'The member’s new role' })
  setRole(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('userId', ParseUUIDPipe) userId: string, @Body() dto: SetRoleDto) {
    return this.leagues.setRole(l.leagueId, { id: u.id, role: l.role }, userId, dto.role);
  }

  @UseGuards(LeagueAccessGuard) @LeagueAccess('ADMIN', { write: true }) @HttpCode(204) @Delete(':leagueId/members/:userId')
  @ApiNoContentResponse({ description: 'Member removed from the league' })
  async remove(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    await this.leagues.removeMember(l.leagueId, { id: u.id, role: l.role }, userId);
  }
}
