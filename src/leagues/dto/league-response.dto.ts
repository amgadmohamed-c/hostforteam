import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum LeagueStatusValue {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
  ARCHIVED = 'ARCHIVED',
}

export enum LeagueRoleValue {
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
  MEMBER = 'MEMBER',
}

/** The base projection returned by LeaguesService.leagueView. */
export class LeagueResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ minLength: 1, maxLength: 120 })
  name!: string;

  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiProperty({ enum: LeagueStatusValue })
  status!: LeagueStatusValue;

  @ApiProperty({ type: String, format: 'uuid' })
  ownerId!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true, description: 'Set when the league was activated' })
  activatedAt!: Date | null;
}

/** League plus the caller's membership. inviteCode is a join credential: returned on create and to admins/owner on GET. */
export class LeagueWithRoleResponseDto extends LeagueResponseDto {
  @ApiProperty({ enum: LeagueRoleValue, description: "The caller's role in this league" })
  myRole!: LeagueRoleValue;

  @ApiPropertyOptional({ description: 'Invite code. Always present on create; on GET /leagues/:leagueId only for ADMIN/OWNER' })
  inviteCode?: string;
}

export class LeagueMemberResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  userId!: string;

  @ApiProperty({ enum: LeagueRoleValue })
  role!: LeagueRoleValue;

  @ApiProperty({ type: String, format: 'date-time' })
  joinedAt!: Date;

  @ApiPropertyOptional({ nullable: true, description: 'Display name of the member; null if they have no profile' })
  displayName!: string | null;
}

export class SetRoleResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  userId!: string;

  @ApiProperty({ enum: LeagueRoleValue })
  role!: LeagueRoleValue;
}

export class InviteCodeResponseDto {
  @ApiProperty({ description: 'Freshly generated invite code (the previous one no longer works)' })
  inviteCode!: string;
}
