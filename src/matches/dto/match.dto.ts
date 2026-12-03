import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDate, IsInt, IsOptional, IsUUID, Max, Min, ValidateNested,
} from 'class-validator';

export class CreateMatchDto {
  @IsUUID() gameweekId!: string;
  @Type(() => Date) @IsDate() scheduledAt!: Date;
  @IsOptional() @IsUUID() reservationId?: string;
}
export class SideDto {
  @IsArray() @ArrayMaxSize(10) @IsUUID(undefined, { each: true }) starters!: string[];
  @IsOptional() @IsUUID() substitute?: string;
}
export class SetLineupDto {
  @ValidateNested() @Type(() => SideDto) sideA!: SideDto;
  @ValidateNested() @Type(() => SideDto) sideB!: SideDto;
}
export class CompleteMatchDto {
  @IsInt() @Min(0) @Max(99) scoreA!: number;
  @IsInt() @Min(0) @Max(99) scoreB!: number;
}
export class StatLineDto {
  @IsInt() @Min(0) @Max(600) minutesPlayed!: number;
  @IsBoolean() started!: boolean;
  @IsInt() @Min(0) @Max(50) goals!: number;
  @IsInt() @Min(0) @Max(50) assists!: number;
  @IsBoolean() cleanSheet!: boolean;
  @IsInt() @Min(0) @Max(100) saves!: number;
  @IsInt() @Min(0) @Max(50) penaltiesSaved!: number;
  @IsInt() @Min(0) @Max(99) goalsConceded!: number;
  @IsInt() @Min(0) @Max(100) defensiveContributions!: number;
  @IsInt() @Min(0) @Max(2) yellowCards!: number;
  @IsInt() @Min(0) @Max(1) redCards!: number;
  @IsInt() @Min(0) @Max(10) ownGoals!: number;
}
export class SubmitStatsDto {
  @IsUUID() playerId!: string;
  @ValidateNested() @Type(() => StatLineDto) stats!: StatLineDto;
}
export class ConfirmStatsDto {
  @IsUUID() submissionId!: string;
}
