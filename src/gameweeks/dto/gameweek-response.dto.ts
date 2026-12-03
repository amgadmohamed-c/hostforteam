import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum GameweekStatusValue {
  UPCOMING = 'UPCOMING',
  OPEN = 'OPEN',
  LOCKED = 'LOCKED',
  SCORING = 'SCORING',
  FINALIZED = 'FINALIZED',
}

/** The base projection returned by GameweeksService.gameweekView. */
export class GameweekResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'Sequential gameweek number within the league (1-based)' })
  number!: number;

  @ApiProperty({ enum: GameweekStatusValue })
  status!: GameweekStatusValue;

  @ApiProperty({ type: String, format: 'date-time' })
  startsAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  endsAt!: Date;

  @ApiProperty({ type: String, format: 'date-time', description: 'After this moment transfers, captain changes and card activations are rejected' })
  transferDeadline!: Date;

  @ApiProperty({ description: 'True once the gameweek has been locked (market closed for scoring)' })
  marketLocked!: boolean;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true, description: 'When the gameweek was locked; null before locking' })
  lockedAt!: Date | null;

  @ApiProperty({ type: String, format: 'uuid', description: 'Frozen rule version this gameweek scores with' })
  ruleVersionId!: string;
}
