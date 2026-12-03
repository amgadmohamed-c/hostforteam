import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum PositionValue {
  GK = 'GK',
  DEF = 'DEF',
  MID = 'MID',
  ST = 'ST',
}

export enum PlayerSourceValue {
  APPLICATION = 'APPLICATION',
  ADMIN_CREATED = 'ADMIN_CREATED',
}

export enum PlayerEligibilityValue {
  ELIGIBLE = 'ELIGIBLE',
  INELIGIBLE = 'INELIGIBLE',
  ARCHIVED = 'ARCHIVED',
}

export enum ApplicationStatusValue {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

/** The projection returned by PlayersService.playerView. */
export class PlayerResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  leagueId!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Fantasy account linked to this real player; null if unclaimed' })
  linkedUserId!: string | null;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: PositionValue })
  primaryPosition!: PositionValue;

  @ApiPropertyOptional({ enum: PositionValue, nullable: true })
  secondaryPosition!: PositionValue | null;

  @ApiProperty({ description: 'Rating in centi-units (1000 = 10.00)' })
  ratingCenti!: number;

  @ApiProperty({ description: 'Current market price in budget units' })
  priceUnits!: number;

  @ApiProperty({ enum: PlayerSourceValue })
  source!: PlayerSourceValue;

  @ApiProperty({ enum: PlayerEligibilityValue })
  eligibility!: PlayerEligibilityValue;

  @ApiProperty({ description: 'True once soft-deleted via the archive endpoint' })
  archived!: boolean;
}

/** GET /leagues/:leagueId/players — paginated result. */
export class PlayerListResponseDto {
  @ApiProperty({ type: () => [PlayerResponseDto] })
  items!: PlayerResponseDto[];

  @ApiProperty({ description: 'Total matching players (for pagination)' })
  total!: number;

  @ApiProperty({ description: 'Current page (1-based)' })
  page!: number;

  @ApiProperty({ description: 'Page size used for this response' })
  limit!: number;
}

/** A player application (ApplicationsService.appView). */
export class ApplicationResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  leagueId!: string;

  @ApiProperty({ type: String, format: 'uuid', description: 'Applicant user' })
  userId!: string;

  @ApiProperty({ enum: ApplicationStatusValue })
  status!: ApplicationStatusValue;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Note left by the admin on rejection' })
  decisionNote!: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true, description: 'When an admin decided' })
  decidedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class ApplicationApplicantDto {
  @ApiProperty({ type: String, format: 'uuid' })
  userId!: string;

  @ApiPropertyOptional({ nullable: true, description: "Applicant's display name; null if they have no profile" })
  displayName!: string | null;
}

/** Admin listing item: application plus the applicant's profile summary. */
export class AdminApplicationItemDto extends ApplicationResponseDto {
  @ApiProperty({ type: () => ApplicationApplicantDto })
  applicant!: ApplicationApplicantDto;
}

/** POST .../applications/:applicationId/approve */
export class ApproveApplicationResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  applicationId!: string;

  @ApiProperty({ type: () => PlayerResponseDto, description: 'The player identity created for the applicant' })
  player!: PlayerResponseDto;
}

/** POST .../applications/:applicationId/reject */
export class RejectApplicationResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  applicationId!: string;

  @ApiProperty({ enum: ['REJECTED'] })
  status!: 'REJECTED';
}

/** POST .../players/:playerId/link-requests */
export class LinkRequestResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty({ enum: ApplicationStatusValue, description: 'New requests are always PENDING' })
  status!: ApplicationStatusValue;
}

export class LinkRequestPlayerDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class LinkRequestRequesterDto {
  @ApiProperty({ type: String, format: 'uuid' })
  userId!: string;

  @ApiPropertyOptional({ nullable: true, description: "Requester's display name; null if they have no profile" })
  displayName!: string | null;
}

/** Admin listing item for link requests. */
export class LinkRequestAdminItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ApplicationStatusValue })
  status!: ApplicationStatusValue;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: () => LinkRequestPlayerDto })
  player!: LinkRequestPlayerDto;

  @ApiProperty({ type: () => LinkRequestRequesterDto })
  requester!: LinkRequestRequesterDto;
}

/** POST .../link-requests/:requestId/approve */
export class ApproveLinkResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['APPROVED'] })
  status!: 'APPROVED';

  @ApiProperty({ type: String, format: 'uuid', description: 'Player now linked to the requester' })
  playerId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  userId!: string;
}

/** POST .../link-requests/:requestId/reject */
export class RejectLinkResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['REJECTED'] })
  status!: 'REJECTED';
}
