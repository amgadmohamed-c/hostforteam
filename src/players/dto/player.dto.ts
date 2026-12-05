import { Transform, Type } from 'class-transformer';
import { ApplicationStatus, LinkRequestStatus, Position, PlayerEligibility } from '@prisma/client';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

/** Admin dashboards often send form values as strings ("13.70"); coerce them and leave NaN/empty for validation. */
const toNumber = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() !== '' ? Number(value) : value;

export class CreatePlayerDto {
  @IsString() @MinLength(2) @MaxLength(60) name!: string;
  @IsEnum(Position) primaryPosition!: Position;
  @IsOptional() @IsEnum(Position) secondaryPosition?: Position;
  /** hundredths on a 0-10 scale: 650 = 6.50 */
  @IsInt() @Min(0) @Max(1000) ratingCenti!: number;
  /** 1 credit = 100 units; decimals are allowed (e.g. 10.5) */
  @Transform(toNumber) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) priceUnits!: number;
  @IsOptional() @IsUUID() linkedUserId?: string;
}
export class UpdatePlayerDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) name?: string;
  @IsOptional() @IsEnum(Position) primaryPosition?: Position;
  /** send null to clear */
  @IsOptional() @IsEnum(Position) secondaryPosition?: Position | null;
  @IsOptional() @IsInt() @Min(0) @Max(1000) ratingCenti?: number;
  @IsOptional() @Transform(toNumber) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) priceUnits?: number;
  @IsOptional() @IsEnum(PlayerEligibility) eligibility?: PlayerEligibility;
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}
export class ListPlayersQuery {
  @IsOptional() @IsEnum(Position) position?: Position;
  @IsOptional() @IsEnum(PlayerEligibility) eligibility?: PlayerEligibility;
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @Type(() => Boolean) @IsBoolean() includeArchived?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}
export class ApplyDto {
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
export class ApproveApplicationDto {
  /** defaults to the applicant's display name */
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) name?: string;
  @IsEnum(Position) primaryPosition!: Position;
  @IsOptional() @IsEnum(Position) secondaryPosition?: Position;
  @IsInt() @Min(0) @Max(1000) ratingCenti!: number;
  @Transform(toNumber) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) priceUnits!: number;
}
export class DecisionDto {
  @IsOptional() @IsString() @MaxLength(300) decisionNote?: string;
}
export class ListApplicationsQuery {
  @IsOptional() @IsEnum(ApplicationStatus) status?: ApplicationStatus;
}
export class ListLinkRequestsQuery {
  @IsOptional() @IsEnum(LinkRequestStatus) status?: LinkRequestStatus;
}
