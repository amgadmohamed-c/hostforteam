import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** One team's season standing (LeaderboardService.standings). */
export class StandingResponseDto {
  @ApiProperty({ description: 'Rank by total centipoints desc; tied teams share a rank (1, 2, 2, 4)' })
  rank!: number;

  @ApiProperty({ type: String, format: 'uuid' })
  teamId!: string;

  @ApiProperty()
  teamName!: string;

  @ApiProperty({ description: 'Sum of current team totals across finalized gameweeks, in centipoints' })
  totalCentipoints!: number;

  @ApiProperty({ description: 'Number of finalized gameweeks counted' })
  gameweeksPlayed!: number;

  @ApiPropertyOptional({ nullable: true, description: 'Best single gameweek total; null when none is played' })
  bestGameweekCentipoints!: number | null;

  @ApiPropertyOptional({ nullable: true, description: 'Rank change vs the previous finalized gameweek: positive = climbed. Null when there is nothing to compare.' })
  movement!: number | null;
}

/** GET /leagues/:leagueId/leaderboard */
export class StandingsResponseDto {
  @ApiPropertyOptional({ nullable: true, description: 'Highest finalized gameweek included; null when no gameweek is finalized yet' })
  afterGameweek!: number | null;

  @ApiProperty({ type: () => [StandingResponseDto], description: 'Every team in the league, ranked (zero points if unplayed)' })
  standings!: StandingResponseDto[];
}

/** GET /leagues/:leagueId/awards — one weekly award row. */
export class AwardResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  gameweekId!: string;

  @ApiProperty()
  gameweekNumber!: number;

  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty()
  playerName!: string;

  @ApiProperty({ description: 'Admin-written justification for the award' })
  reason!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

/** PUT /leagues/:leagueId/gameweeks/:gameweekId/award */
export class SetAwardResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  gameweekId!: string;

  @ApiProperty()
  gameweekNumber!: number;

  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty()
  playerName!: string;

  @ApiProperty()
  reason!: string;

  @ApiProperty({ description: 'True when this replaced an existing award for the gameweek' })
  replaced!: boolean;
}
