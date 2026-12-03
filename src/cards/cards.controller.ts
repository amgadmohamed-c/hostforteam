import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { League, LeagueAccess, LeagueAccessGuard, LeagueCtx } from '../leagues/league-access.guard';
import { CardsService } from './cards.service';
import { ActivateCardDto, GrantCardDto } from './dto/card.dto';
import { ActivateCardResponseDto, CancelCardResponseDto, GrantCardResponseDto, MyCardResponseDto } from './dto/card-response.dto';

@ApiTags('cards')
@ApiBearerAuth()
@UseGuards(LeagueAccessGuard)
@Controller('leagues/:leagueId/teams')
export class CardsController {
  constructor(private readonly cards: CardsService) {}

  @Get('me/cards')
  @ApiOkResponse({ type: MyCardResponseDto, isArray: true, description: "The caller's card inventory (season grants plus admin grants), oldest first" })
  mine(@League() l: LeagueCtx, @CurrentUser() u: AuthUser) {
    return this.cards.mine(l.leagueId, u.id);
  }

  @LeagueAccess('MEMBER', { write: true }) @Post('me/cards/activate')
  @ApiCreatedResponse({ type: ActivateCardResponseDto, description: 'Card activated for the open gameweek' })
  @ApiOkResponse({ type: ActivateCardResponseDto, description: 'Idempotent replay: this idempotencyKey was already used for the same card' })
  async activate(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Body() dto: ActivateCardDto, @Res({ passthrough: true }) res: Response) {
    const r = await this.cards.activate(l.leagueId, u.id, dto.type, dto.idempotencyKey);
    res.status(r.replayed ? 200 : 201);
    return r;
  }

  @LeagueAccess('MEMBER', { write: true }) @HttpCode(200) @Post('me/cards/:usageId/cancel')
  @ApiOkResponse({ type: CancelCardResponseDto, description: 'Activation deleted and the card returned to the inventory (before the deadline only)' })
  cancel(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('usageId', ParseUUIDPipe) id: string) {
    return this.cards.cancel(l.leagueId, u.id, id);
  }

  @LeagueAccess('ADMIN', { write: true }) @Post(':teamId/cards')
  @ApiCreatedResponse({ type: GrantCardResponseDto, description: 'Extra card granted to a team' })
  grant(@League() l: LeagueCtx, @CurrentUser() u: AuthUser, @Param('teamId', ParseUUIDPipe) teamId: string, @Body() dto: GrantCardDto) {
    return this.cards.adminGrant(l.leagueId, u.id, teamId, dto.type);
  }
}
