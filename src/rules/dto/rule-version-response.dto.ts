import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum CardTypeValue {
  TRIPLE_CAPTAIN = 'TRIPLE_CAPTAIN',
  WILDCARD = 'WILDCARD',
  FREE_HIT = 'FREE_HIT',
  BENCH_BOOST = 'BENCH_BOOST',
}

// ------------------------------------------------------------------ RuleConfig

class PositionRangeDto {
  @ApiProperty({ minimum: 0, maximum: 5 })
  min!: number;

  @ApiProperty({ minimum: 0, maximum: 5 })
  max!: number;
}

class PositionRangeSetDto {
  @ApiProperty({ type: () => PositionRangeDto })
  GK!: PositionRangeDto;

  @ApiProperty({ type: () => PositionRangeDto })
  DEF!: PositionRangeDto;

  @ApiProperty({ type: () => PositionRangeDto })
  MID!: PositionRangeDto;

  @ApiProperty({ type: () => PositionRangeDto })
  ST!: PositionRangeDto;
}

class PositionPointsSetDto {
  @ApiProperty({ description: 'Points for goalkeepers' })
  GK!: number;

  @ApiProperty({ description: 'Points for defenders' })
  DEF!: number;

  @ApiProperty({ description: 'Points for midfielders' })
  MID!: number;

  @ApiProperty({ description: 'Points for strikers' })
  ST!: number;
}

class BudgetConfigDto {
  @ApiProperty({ description: 'Starting budget in budget units' })
  initialBudgetUnits!: number;
}

class PositionConstraintsConfigDto {
  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({ type: () => PositionRangeSetDto, description: 'Per-position min/max counts; applies to the 5 starters only (the substitute is unconstrained)' })
  starters!: PositionRangeSetDto;
}

class FormationConfigDto {
  @ApiProperty({ description: 'Literal number of starters (5)' })
  startersCount!: number;

  @ApiProperty({ minimum: 0, maximum: 1 })
  maxSubstitutes!: number;

  @ApiProperty({ type: () => PositionConstraintsConfigDto })
  positionConstraints!: PositionConstraintsConfigDto;
}

class TransfersConfigDto {
  @ApiProperty({ minimum: 0, maximum: 10 })
  freeTransfersPerGameweek!: number;

  @ApiProperty({ description: 'Points deducted per transfer beyond the free allowance' })
  extraTransferPenaltyPoints!: number;

  @ApiProperty({ enum: ['CURRENT_MARKET_PRICE'], description: 'Sell price always uses the current market price' })
  sellPricePolicy!: string;
}

class CaptainConfigDto {
  @ApiProperty({ description: 'Multiplier (basis points) applied to the captain’s points; 200 = x2' })
  captainMultiplierBp!: number;

  @ApiProperty({ description: 'Multiplier when the manager captains their own real-player identity' })
  selfCaptainMultiplierBp!: number;

  @ApiProperty({ description: 'Multiplier for the Triple Captain card' })
  tripleCaptainMultiplierBp!: number;

  @ApiProperty({ enum: ['STACK', 'NO_EFFECT'], description: 'STACK: self x triple; NO_EFFECT: card does nothing for a self-captain' })
  tripleCaptainWithSelfCaptain!: string;
}

class ScoringConfigDto {
  @ApiProperty({ description: 'Points for appearing (centipoints)' })
  appearance!: number;

  @ApiProperty({ description: 'Points for a substitute appearance' })
  substituteAppearance!: number;

  @ApiProperty({ type: () => PositionPointsSetDto, description: 'Points per goal, by scorer position' })
  goal!: PositionPointsSetDto;

  @ApiProperty()
  assist!: number;

  @ApiProperty({ type: () => PositionPointsSetDto, description: 'Points per clean sheet, by defender/midfielder position' })
  cleanSheet!: PositionPointsSetDto;

  @ApiProperty({ description: 'Points per save' })
  save!: number;

  @ApiProperty({ description: 'Points per penalty saved' })
  penaltySaved!: number;

  @ApiProperty({ type: () => PositionPointsSetDto, description: 'Points deducted per goal conceded, by position (values are <= 0)' })
  goalConceded!: PositionPointsSetDto;

  @ApiProperty({ description: 'Points for defensive contribution' })
  defensiveContribution!: number;

  @ApiProperty({ description: 'Points deducted per yellow card (<= 0)' })
  yellowCard!: number;

  @ApiProperty({ description: 'Points deducted per red card (<= 0)' })
  redCard!: number;

  @ApiProperty({ description: 'Points deducted per own goal (<= 0)' })
  ownGoal!: number;
}

class CardAvailabilityDto {
  @ApiProperty()
  TRIPLE_CAPTAIN!: boolean;

  @ApiProperty()
  WILDCARD!: boolean;

  @ApiProperty()
  FREE_HIT!: boolean;

  @ApiProperty()
  BENCH_BOOST!: boolean;
}

class CardsConfigDto {
  @ApiProperty({ type: () => CardAvailabilityDto, description: 'Which card types are enabled' })
  enabled!: CardAvailabilityDto;

  @ApiProperty({ minimum: 1, maximum: 4 })
  maxActivePerGameweek!: number;

  @ApiProperty({
    type: 'array',
    description: 'Pairs of card types that cannot be active in the same gameweek; each entry is a 2-tuple of distinct types',
    items: {
      type: 'array',
      items: { type: 'string', enum: Object.values(CardTypeValue) },
      minItems: 2,
      maxItems: 2,
    },
  })
  incompatiblePairs!: [CardTypeValue, CardTypeValue][];
}

class MarketConfigDto {
  @ApiProperty({ description: 'Days between price updates' })
  updateIntervalDays!: number;

  @ApiProperty({ description: 'Price move step in basis points' })
  priceAdjustmentBp!: number;

  @ApiProperty({ description: 'Cap on a single price adjustment, in basis points' })
  maxSingleAdjustmentBp!: number;

  @ApiProperty()
  minPriceUnits!: number;

  @ApiProperty()
  maxPriceUnits!: number;

  @ApiProperty({ description: 'Avg base points per match in the period >= this => price rise (centipoints)' })
  upperThresholdCentipoints!: number;

  @ApiProperty({ description: 'Avg base points per match in the period <= this => price fall (centipoints)' })
  lowerThresholdCentipoints!: number;
}

class DeadlinesConfigDto {
  @ApiProperty({ description: 'Minutes before the gameweek’s first match when transfers lock' })
  transferLockMinutesBeforeFirstMatch!: number;

  @ApiProperty({ description: 'Minutes before the first match when captain changes lock' })
  captainLockMinutesBeforeFirstMatch!: number;

  @ApiProperty({ description: 'Minutes before the first match when card activation locks' })
  cardActivationLockMinutesBeforeFirstMatch!: number;
}

/** Fully resolved rule configuration, as produced by the domain resolver. */
export class RuleConfigResponseDto {
  @ApiProperty({ type: () => BudgetConfigDto })
  budget!: BudgetConfigDto;

  @ApiProperty({ type: () => FormationConfigDto })
  formation!: FormationConfigDto;

  @ApiProperty({ type: () => TransfersConfigDto })
  transfers!: TransfersConfigDto;

  @ApiProperty({ type: () => CaptainConfigDto })
  captain!: CaptainConfigDto;

  @ApiProperty({ type: () => ScoringConfigDto })
  scoring!: ScoringConfigDto;

  @ApiProperty({ type: () => CardsConfigDto })
  cards!: CardsConfigDto;

  @ApiProperty({ type: () => MarketConfigDto })
  market!: MarketConfigDto;

  @ApiProperty({ type: () => DeadlinesConfigDto })
  deadlines!: DeadlinesConfigDto;
}

// -------------------------------------------------------------- version views

/** A league rule version (or the global-defaults fallback when none is published). */
export class RuleVersionResponseDto {
  @ApiPropertyOptional({ type: String, format: 'uuid', description: 'Absent when the league has no published version yet (global defaults apply)' })
  id?: string;

  @ApiProperty({ description: 'Published version number; 0 when the league falls back to global defaults' })
  version!: number;

  @ApiProperty({ description: 'False when the league has no published version and global defaults are returned' })
  published!: boolean;

  @ApiProperty({ description: 'Version of the global rule configuration this was resolved from' })
  globalVersion!: number;

  @ApiPropertyOptional({ nullable: true, description: 'Override row version this snapshot was built from; null when only global defaults were used' })
  overrideVersion?: number | null;

  @ApiProperty({ description: 'Canonical hash of the resolved config; used for reproducibility/tamper checks' })
  snapshotHash!: string;

  @ApiPropertyOptional({ type: String, format: 'date-time', description: 'Publication time; absent in the global-defaults fallback' })
  createdAt?: Date;

  @ApiProperty({ type: () => RuleConfigResponseDto })
  resolved!: RuleConfigResponseDto;

  @ApiProperty({
    type: 'object',
    description: 'Applied overrides: a partial copy of the RuleConfig shape (only overridden fields present). {} when none.',
  })
  overrides!: Record<string, unknown>;
}

/** Row shape of the version history listing (no resolved snapshot). */
export class RuleVersionSummaryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty()
  version!: number;

  @ApiProperty()
  globalVersion!: number;

  @ApiPropertyOptional({ nullable: true })
  overrideVersion!: number | null;

  @ApiProperty()
  snapshotHash!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'uuid', description: 'User who published the version' })
  createdById!: string;
}

/** Result of a dry-run validation of overrides; nothing is persisted. */
export class RulePreviewResponseDto {
  @ApiProperty({ description: 'Version of the global config the overrides were resolved against' })
  globalVersion!: number;

  @ApiProperty({ type: () => RuleConfigResponseDto })
  resolved!: RuleConfigResponseDto;

  @ApiProperty()
  snapshotHash!: string;
}

/** GET /rules/defaults — the built-in global defaults (public). */
export class GlobalRuleDefaultsResponseDto {
  @ApiProperty({ type: () => RuleConfigResponseDto })
  config!: RuleConfigResponseDto;

  @ApiProperty()
  snapshotHash!: string;
}
