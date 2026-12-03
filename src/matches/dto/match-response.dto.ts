import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { StatLineDto } from './match.dto';

export enum MatchStatusValue {
  SCHEDULED = 'SCHEDULED',
  LINEUP_FINALIZED = 'LINEUP_FINALIZED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  SCORED = 'SCORED',
  CANCELLED = 'CANCELLED',
}

export enum LineupRoleValue {
  STARTER = 'STARTER',
  SUBSTITUTE = 'SUBSTITUTE',
}

export enum StatStatusValue {
  SUBMITTED = 'SUBMITTED',
  CONFIRMED = 'CONFIRMED',
  DISPUTED = 'DISPUTED',
}

/** The base projection returned by MatchesService.matchView. */
export class MatchResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  gameweekId!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Reservation this match was scheduled from, if any' })
  reservationId!: string | null;

  @ApiProperty({ enum: MatchStatusValue })
  status!: MatchStatusValue;

  @ApiProperty({ type: String, format: 'date-time' })
  scheduledAt!: Date;

  @ApiPropertyOptional({ nullable: true, description: 'Home score; null until the match is completed' })
  scoreA!: number | null;

  @ApiPropertyOptional({ nullable: true, description: 'Away score; null until the match is completed' })
  scoreB!: number | null;
}

export class LineupPlayerDto {
  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty({ description: 'Player name at the time the lineup was written' })
  name!: string;

  @ApiProperty({ enum: LineupRoleValue })
  role!: LineupRoleValue;
}

export class LineupsBySideDto {
  @ApiProperty({ type: () => [LineupPlayerDto], description: 'Side A lineup' })
  A!: LineupPlayerDto[];

  @ApiProperty({ type: () => [LineupPlayerDto], description: 'Side B lineup' })
  B!: LineupPlayerDto[];
}

/** GET /leagues/:leagueId/matches/:matchId — matchView plus lineups. */
export class MatchDetailResponseDto extends MatchResponseDto {
  @ApiPropertyOptional({
    type: () => LineupsBySideDto,
    nullable: true,
    description: 'Lineups keyed by side (A/B). Null while the match is SCHEDULED for non-admin callers (draft lineups are secret until finalized)',
  })
  lineups!: LineupsBySideDto | null;
}

export class SetLineupResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  matchId!: string;

  @ApiProperty({ description: 'Total number of players placed across both sides (starters + substitutes)' })
  players!: number;
}

// ---------------------------------------------------------------- statistics

export class StatsSubmissionResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  submissionId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class SubmissionItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid', description: 'Admin who submitted this stat line' })
  submittedById!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: () => StatLineDto, description: 'The submitted raw stat line' })
  payload!: StatLineDto;
}

export class ConfirmedStatSummaryDto {
  @ApiProperty({ description: 'Revision number; incremented on each correction' })
  revision!: number;

  @ApiProperty({ enum: StatStatusValue })
  status!: StatStatusValue;
}

export class StatsOverviewPlayerDto {
  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty({ type: () => [SubmissionItemDto], description: 'Every submission for this player, oldest first (append-only)' })
  submissions!: SubmissionItemDto[];

  @ApiProperty({ description: 'True when admins submitted disagreeing stat lines' })
  conflicting!: boolean;

  @ApiPropertyOptional({ type: () => ConfirmedStatSummaryDto, nullable: true, description: 'The confirmed stat line, if any' })
  confirmed!: ConfirmedStatSummaryDto | null;
}

/** GET /leagues/:leagueId/matches/:matchId/statistics/submissions — admin reconciliation view. */
export class StatsOverviewResponseDto {
  @ApiProperty({ type: () => [StatsOverviewPlayerDto] })
  players!: StatsOverviewPlayerDto[];
}

export class ConfirmStatsResponseDto {
  @ApiProperty({ type: String, format: 'uuid', description: 'MatchStatistic row id (created or updated)' })
  statisticId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty({ description: 'New revision; incremented when correcting an earlier confirmation' })
  revision!: number;

  @ApiProperty({ description: 'True when confirming moved a SCORED match back to COMPLETED (needs rescoring)' })
  needsRescore!: boolean;
}

/** Row shape of the confirmed stat lines (GET .../statistics). */
export class ConfirmedStatLineResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  matchId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty()
  minutesPlayed!: number;

  @ApiProperty()
  started!: boolean;

  @ApiProperty()
  goals!: number;

  @ApiProperty()
  assists!: number;

  @ApiProperty()
  cleanSheet!: boolean;

  @ApiProperty()
  saves!: number;

  @ApiProperty()
  penaltiesSaved!: number;

  @ApiProperty()
  goalsConceded!: number;

  @ApiProperty()
  defensiveContributions!: number;

  @ApiProperty()
  yellowCards!: number;

  @ApiProperty()
  redCards!: number;

  @ApiProperty()
  ownGoals!: number;

  @ApiPropertyOptional({ type: 'object', nullable: true, description: 'Additional configurable events' })
  extra!: Record<string, unknown> | null;

  @ApiProperty({ enum: StatStatusValue })
  status!: StatStatusValue;

  @ApiProperty({ description: 'Confirmation revision (1 on first confirmation, +1 per correction)' })
  revision!: number;

  @ApiProperty({ type: String, format: 'uuid', description: 'User who confirmed this stat line' })
  confirmedById!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}
