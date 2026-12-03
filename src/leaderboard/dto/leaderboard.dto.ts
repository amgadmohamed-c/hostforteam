import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Length, Min } from 'class-validator';

export class LeaderboardQuery {
  /** standings after this gameweek number (default: all finalized gameweeks) */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) upToGameweek?: number;
}

export class SetAwardDto {
  @IsUUID() playerId!: string;
  @IsString() @Length(2, 300) reason!: string;
}
