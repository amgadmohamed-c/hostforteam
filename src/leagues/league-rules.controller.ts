import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { RuleOverridesDto } from '../rules/dto/rules.dto';
import {
  RulePreviewResponseDto,
  RuleVersionResponseDto,
  RuleVersionSummaryDto,
} from '../rules/dto/rule-version-response.dto';
import { RuleVersionsService } from '../rules/rule-versions.service';
import { League, LeagueAccess, LeagueAccessGuard, LeagueCtx } from './league-access.guard';

@ApiTags('league-rules')
@ApiBearerAuth()
@UseGuards(LeagueAccessGuard)
@Controller('leagues/:leagueId/rules')
export class LeagueRulesController {
  constructor(private readonly rules: RuleVersionsService) {}

  @Get() @ApiOperation({ summary: 'Current effective rules (latest published version, or global defaults if none yet)' })
  @ApiOkResponse({ type: RuleVersionResponseDto, description: 'Effective rules; version 0 / published=false when falling back to global defaults' })
  current(@League() l: LeagueCtx) {
    return this.rules.current(l.leagueId);
  }

  @Get('versions')
  @ApiOkResponse({ type: RuleVersionSummaryDto, isArray: true, description: 'Immutable version history, newest first (summaries without the resolved snapshot)' })
  versions(@League() l: LeagueCtx) {
    return this.rules.list(l.leagueId);
  }

  @Get('versions/:versionId')
  @ApiOkResponse({ type: RuleVersionResponseDto, description: 'A single published rule version with its resolved snapshot' })
  version(@League() l: LeagueCtx, @Param('versionId', ParseUUIDPipe) id: string) {
    return this.rules.getVersion(l.leagueId, id);
  }

  @LeagueAccess('ADMIN') @HttpCode(200) @Post('preview')
  @ApiOperation({ summary: 'Validate overrides and show the resolved result without saving' })
  @ApiOkResponse({ type: RulePreviewResponseDto, description: 'Resolved result of the overrides; nothing is persisted' })
  preview(@Body() dto: RuleOverridesDto) {
    return this.rules.preview(dto.overrides);
  }

  @LeagueAccess('OWNER', { write: true }) @Put('overrides')
  @ApiOperation({ summary: 'Publish a new immutable rule version. Applies to gameweeks created afterwards.' })
  @ApiOkResponse({ type: RuleVersionResponseDto, description: 'The newly published version' })
  publish(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: RuleOverridesDto) {
    return this.rules.publish(l.leagueId, u.id, dto.overrides);
  }
}
