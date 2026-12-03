import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum MarketUpdateStatusValue {
  PREVIEW = 'PREVIEW',
  PUBLISHED = 'PUBLISHED',
  SUPERSEDED = 'SUPERSEDED',
}

export enum PriceDirectionValue {
  RISE = 'RISE',
  FALL = 'FALL',
}

/** One proposed/applied price change (stored inside MarketUpdate.params). */
export class MarketProposalDto {
  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty({ description: 'Player name at preview time' })
  name!: string;

  @ApiProperty({ description: 'Price before the change' })
  oldPriceUnits!: number;

  @ApiProperty({ description: 'Price after the change' })
  newPriceUnits!: number;

  @ApiProperty({ enum: PriceDirectionValue })
  direction!: PriceDirectionValue;

  @ApiProperty({ description: 'Average base points per match over the period, in centipoints' })
  avgBaseCentipoints!: number;

  @ApiProperty({ description: 'Scored matches counted in the period' })
  matchesPlayed!: number;
}

/** GET .../market/updates/:updateId and the preview result — full detail with proposals. */
export class MarketUpdateDetailDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: MarketUpdateStatusValue })
  status!: MarketUpdateStatusValue;

  @ApiProperty({ type: String, format: 'date-time', description: 'Start of the covered period (inclusive)' })
  periodStart!: Date;

  @ApiProperty({ type: String, format: 'date-time', description: 'End of the covered period (exclusive)' })
  periodEnd!: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true, description: 'When prices were applied; null until published' })
  publishedAt!: Date | null;

  @ApiProperty({ description: 'Number of price changes in this update' })
  changes!: number;

  @ApiProperty({ type: () => [MarketProposalDto], description: 'Every proposed change, sorted by player name' })
  proposals!: MarketProposalDto[];
}

/** GET .../market/updates — list row (summary without the proposals). */
export class MarketUpdateSummaryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: MarketUpdateStatusValue, description: 'Members only ever see PUBLISHED rows; admins see previews too' })
  status!: MarketUpdateStatusValue;

  @ApiProperty({ type: String, format: 'date-time' })
  periodStart!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  periodEnd!: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  publishedAt!: Date | null;

  @ApiProperty({ description: 'Number of price changes in this update' })
  changes!: number;
}

/** POST .../market/updates/:updateId/publish */
export class PublishMarketResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['PUBLISHED'] })
  status!: 'PUBLISHED';

  @ApiProperty({ type: String, format: 'date-time' })
  publishedAt!: Date;

  @ApiProperty({ description: 'Number of player prices that were changed' })
  changes!: number;
}

/** GET .../players/:playerId/price-history — one price change, newest first. */
export class PriceHistoryEntryDto {
  @ApiProperty({ type: String, format: 'date-time' })
  at!: Date;

  @ApiProperty()
  oldPriceUnits!: number;

  @ApiProperty()
  newPriceUnits!: number;

  @ApiProperty({ description: 'Why the price moved, e.g. MARKET_RISE / MARKET_FALL / ADMIN_EDIT' })
  reason!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Market update that caused the change; null for manual admin edits' })
  marketUpdateId!: string | null;
}
