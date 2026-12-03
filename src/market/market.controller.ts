import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { League, LeagueAccess, LeagueAccessGuard, LeagueCtx } from '../leagues/league-access.guard';
import { PreviewMarketDto } from './dto/market.dto';
import {
  MarketUpdateDetailDto,
  MarketUpdateSummaryDto,
  PriceHistoryEntryDto,
  PublishMarketResponseDto,
} from './dto/market-response.dto';
import { MarketService } from './market.service';

@ApiTags('market')
@ApiBearerAuth()
@UseGuards(LeagueAccessGuard)
@Controller('leagues/:leagueId')
export class MarketController {
  constructor(private readonly market: MarketService) {}

  @Get('market/updates')
  @ApiOkResponse({ type: MarketUpdateSummaryDto, isArray: true, description: 'Market updates, newest period first; members only see PUBLISHED ones' })
  list(@League() l: LeagueCtx) {
    return this.market.list(l.leagueId, l.role);
  }
  @Get('market/updates/:updateId')
  @ApiOkResponse({ type: MarketUpdateDetailDto, description: 'Full update with every price proposal; non-published updates are admin-only' })
  get(@League() l: LeagueCtx, @Param('updateId', ParseUUIDPipe) id: string) {
    return this.market.get(l.leagueId, id, l.role);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post('market/updates/preview')
  @ApiOkResponse({ type: MarketUpdateDetailDto, description: 'Computed but not applied; older previews for other periods become SUPERSEDED' })
  preview(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: PreviewMarketDto) {
    return this.market.preview(l.leagueId, u.id, dto);
  }
  @LeagueAccess('ADMIN', { write: true }) @HttpCode(200) @Post('market/updates/:updateId/publish')
  @ApiOkResponse({ type: PublishMarketResponseDto, description: 'Previewed prices applied all-or-nothing; refused while a gameweek is OPEN or prices went stale' })
  publish(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('updateId', ParseUUIDPipe) id: string) {
    return this.market.publish(l.leagueId, u.id, id);
  }
  @Get('players/:playerId/price-history')
  @ApiOkResponse({ type: PriceHistoryEntryDto, isArray: true, description: 'Price changes for the player (market updates and admin edits), newest first, max 100' })
  history(@League() l: LeagueCtx, @Param('playerId', ParseUUIDPipe) id: string) {
    return this.market.priceHistory(l.leagueId, id);
  }
}
