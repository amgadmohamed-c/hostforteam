import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CardTypeValue } from '../../rules/dto/rule-version-response.dto';

export enum CaptainRuleValue {
  NONE = 'NONE',
  CAPTAIN = 'CAPTAIN',
  TRIPLE_CAPTAIN = 'TRIPLE_CAPTAIN',
  SELF_CAPTAIN = 'SELF_CAPTAIN',
  SELF_CAPTAIN_TRIPLE = 'SELF_CAPTAIN_TRIPLE',
}

export enum SquadSlotValue {
  STARTER = 'STARTER',
  SUBSTITUTE = 'SUBSTITUTE',
}

/** One statistical event in a player's base score (engine.ScoreComponent). */
export class ScoreComponentDto {
  @ApiProperty({ example: 'goals', description: 'Event key, e.g. appearance, goals, assists, cleanSheet, saves, yellowCards…' })
  key!: string;

  @ApiProperty({ description: 'How many times the event occurred' })
  quantity!: number;

  @ApiProperty({ description: 'Points per occurrence in centipoints (from the resolved rule version)' })
  unitCentipoints!: number;

  @ApiProperty({ description: 'quantity x unitCentipoints' })
  totalCentipoints!: number;
}

/** POST /leagues/:leagueId/matches/:matchId/score */
export class ScoreMatchResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  matchId!: string;

  @ApiProperty({ description: 'True when the match was already SCORED and the call was an idempotent replay' })
  replayed!: boolean;

  @ApiPropertyOptional({ description: 'New calculation version; absent when replayed = true' })
  calculationVersion?: number;

  @ApiPropertyOptional({ description: 'Number of players scored; absent when replayed = true' })
  players?: number;
}

/** GET /leagues/:leagueId/matches/:matchId/points */
export class MatchPointsResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty({ description: 'Player name' })
  name!: string;

  @ApiProperty({ description: 'Position-aware base points in centipoints (before captain/cards), highest first' })
  baseCentipoints!: number;

  @ApiProperty({ type: () => [ScoreComponentDto], description: 'Per-event breakdown that produced the base score' })
  components!: ScoreComponentDto[];

  @ApiProperty({ description: 'Scoring run that produced these numbers; higher = newer' })
  calculationVersion!: number;
}

/** POST /leagues/:leagueId/gameweeks/:gameweekId/score */
export class ScoreGameweekResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  gameweekId!: string;

  @ApiProperty({ description: 'New calculation version for team totals' })
  calculationVersion!: number;

  @ApiProperty({ description: 'Number of teams whose totals were computed' })
  teams!: number;
}

/** POST /leagues/:leagueId/gameweeks/:gameweekId/finalize */
export class FinalizeGameweekResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  gameweekId!: string;

  @ApiProperty({ enum: ['FINALIZED'] })
  status!: 'FINALIZED';

  @ApiProperty({ type: String, format: 'date-time', description: 'When results were published to league members' })
  resultsPublishedAt!: Date;
}

/** GET /leagues/:leagueId/gameweeks/:gameweekId/points — one ranked team total. */
export class GameweekTeamPointsResponseDto {
  @ApiProperty({ description: '1-based rank ordered by totalCentipoints desc' })
  rank!: number;

  @ApiProperty({ type: String, format: 'uuid' })
  teamId!: string;

  @ApiProperty()
  teamName!: string;

  @ApiProperty({ description: 'Final team score in centipoints' })
  totalCentipoints!: number;

  @ApiProperty({ description: 'Sum of counted player points in centipoints (after captain/card multipliers)' })
  playersCentipoints!: number;

  @ApiProperty({ description: 'Transfer overspend penalty deducted, in centipoints' })
  transferPenaltyCentipoints!: number;
}

/** Per-player line inside the stored gameweek breakdown. */
export class TeamPlayerBreakdownDto {
  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty({ enum: SquadSlotValue })
  slot!: SquadSlotValue;

  @ApiProperty({ description: 'Player base points in centipoints (before multipliers)' })
  baseCentipoints!: number;

  @ApiProperty({ enum: CaptainRuleValue, description: 'Multiplier rule that was applied to this player' })
  captainRule!: CaptainRuleValue;

  @ApiProperty({ description: 'Applied multiplier in basis points; 100 = x1' })
  multiplierBp!: number;

  @ApiProperty({ description: 'Points counted for the team after the multiplier' })
  countedCentipoints!: number;

  @ApiProperty({ description: 'False when the player was excluded (e.g. uncounted substitute)' })
  counted!: boolean;
}

export class GameweekBreakdownDto {
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Captain for this gameweek; null when no usable captain was in the squad' })
  captainPlayerId!: string | null;

  @ApiProperty({ enum: CardTypeValue, isArray: true, description: 'Card types that were active for the team' })
  activeCards!: CardTypeValue[];

  @ApiProperty({ enum: CardTypeValue, isArray: true, description: 'Cards dropped as meaningless (e.g. Triple Captain with no captain)' })
  droppedCards!: CardTypeValue[];

  @ApiProperty({ type: () => [TeamPlayerBreakdownDto] })
  players!: TeamPlayerBreakdownDto[];
}

/** GET /leagues/:leagueId/gameweeks/:gameweekId/points/me */
export class MyGameweekPointsResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  gameweekId!: string;

  @ApiProperty({ description: 'True once the gameweek is finalized; totals may still change before that' })
  finalized!: boolean;

  @ApiProperty()
  totalCentipoints!: number;

  @ApiProperty()
  playersCentipoints!: number;

  @ApiProperty()
  transferPenaltyCentipoints!: number;

  @ApiProperty({ type: () => GameweekBreakdownDto, description: 'Full breakdown: captain, cards and per-player multipliers' })
  breakdown!: GameweekBreakdownDto;
}
