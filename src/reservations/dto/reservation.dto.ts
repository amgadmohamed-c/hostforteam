import { Type } from 'class-transformer';
import { RsvpStatus } from '@prisma/client';
import { IsDate, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateReservationDto {
  @IsString() @MinLength(3) @MaxLength(80) title!: string;
  @IsString() @MinLength(2) @MaxLength(120) location!: string;
  @Type(() => Date) @IsDate() startsAt!: Date;
  /** IANA zone used for display only, e.g. Africa/Cairo. Instants are stored in UTC. */
  @IsString() @MaxLength(64) timezone!: string;
  @Type(() => Date) @IsDate() rsvpDeadline!: Date;
  @IsOptional() @IsString() @MaxLength(500) instructions?: string;
}
export class UpdateReservationDto {
  @IsOptional() @IsString() @MinLength(3) @MaxLength(80) title?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) location?: string;
  @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date;
  @IsOptional() @IsString() @MaxLength(64) timezone?: string;
  @IsOptional() @Type(() => Date) @IsDate() rsvpDeadline?: Date;
  @IsOptional() @IsString() @MaxLength(500) instructions?: string;
}
export class RsvpDto {
  @IsEnum(RsvpStatus) status!: RsvpStatus;
}
