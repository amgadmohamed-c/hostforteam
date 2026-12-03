import { IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { LeagueRole } from '@prisma/client';

export class CreateLeagueDto {
  @IsString() @MinLength(3) @MaxLength(60) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
}
export class UpdateLeagueDto {
  @IsOptional() @IsString() @MinLength(3) @MaxLength(60) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
}
export class JoinLeagueDto {
  @IsString() @IsNotEmpty() @MaxLength(32) inviteCode!: string;
}
export class SetRoleDto {
  @IsEnum(LeagueRole) role!: LeagueRole;
}
export class TransferOwnershipDto {
  @IsUUID() userId!: string;
}
