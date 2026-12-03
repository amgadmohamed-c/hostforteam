import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CardTypeValue } from '../../rules/dto/rule-version-response.dto';

export enum CardSourceValue {
  SEASON_GRANT = 'SEASON_GRANT',
  ADMIN_GRANT = 'ADMIN_GRANT',
  ACHIEVEMENT = 'ACHIEVEMENT',
}

/** One card in the caller's inventory (GET .../teams/me/cards). */
export class MyCardResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  inventoryId!: string;

  @ApiProperty({ enum: CardTypeValue })
  type!: CardTypeValue;

  @ApiProperty({ enum: CardSourceValue })
  source!: CardSourceValue;

  @ApiProperty({ description: 'True while the card has not been consumed' })
  available!: boolean;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Gameweek the card was activated in; null if unused' })
  usedInGameweekId!: string | null;

  @ApiProperty({ description: 'True when the card is active in the league’s currently open gameweek' })
  activeNow!: boolean;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'FantasyCardUsage row id when activated; null if unused' })
  usageId!: string | null;
}

/** POST .../teams/me/cards/activate — 201 applied, 200 idempotent replay. */
export class ActivateCardResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  usageId!: string;

  @ApiProperty({ enum: CardTypeValue })
  type!: CardTypeValue;

  @ApiProperty({ type: String, format: 'uuid', description: 'The open gameweek the card applies to' })
  gameweekId!: string;

  @ApiProperty({ description: 'True when this idempotencyKey had already been used for the same card' })
  replayed!: boolean;
}

/** POST .../teams/me/cards/:usageId/cancel */
export class CancelCardResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  usageId!: string;

  @ApiProperty({ enum: CardTypeValue })
  type!: CardTypeValue;

  @ApiProperty({ example: true, description: 'Always true; the activation was deleted and the card returned to the inventory' })
  cancelled!: true;
}

/** POST .../teams/:teamId/cards — admin grant. */
export class GrantCardResponseDto {
  @ApiProperty({ type: String, format: 'uuid', description: 'Inventory row created by the grant' })
  inventoryId!: string;

  @ApiProperty({ enum: CardTypeValue })
  type!: CardTypeValue;
}
