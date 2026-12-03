import { Position, SquadSlotType } from '@prisma/client';
import { IsEnum, IsOptional, IsString, IsUUID, Length, MaxLength, MinLength } from 'class-validator';

export class CreateTeamDto {
  @IsString() @MinLength(2) @MaxLength(40) name!: string;
}
export class TransferDto {
  /** client-generated (UUID recommended); retrying with the same key never double-applies */
  @IsString() @Length(8, 100) idempotencyKey!: string;
  @IsOptional() @IsUUID() playerOutId?: string;
  @IsOptional() @IsUUID() playerInId?: string;
  /** buy only; replacements take the outgoing player's slot */
  @IsOptional() @IsEnum(SquadSlotType) slot?: SquadSlotType;
  @IsOptional() @IsEnum(Position) assignedPosition?: Position;
}

export class SetCaptainDto {
  @IsUUID() playerId!: string;
}
