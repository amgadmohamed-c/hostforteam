import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum ReservationStatusValue {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  CANCELLED = 'CANCELLED',
  CLOSED = 'CLOSED',
}

export enum RsvpStatusValue {
  IN = 'IN',
  NOT_SURE = 'NOT_SURE',
  OUT = 'OUT',
}

/** The base projection returned by ReservationsService.view. */
export class ReservationResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  location!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startsAt!: Date;

  @ApiProperty({ description: 'IANA time zone for display; instants are stored in UTC' })
  timezone!: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'After this moment RSVPs are rejected' })
  rsvpDeadline!: Date;

  @ApiPropertyOptional({ nullable: true })
  instructions!: string | null;

  @ApiProperty({ enum: ReservationStatusValue, description: 'Members never see DRAFT rows (404 for them)' })
  status!: ReservationStatusValue;
}

/** POST .../reservations/:id/publish | cancel | close — state transition result. */
export class ReservationTransitionResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: [ReservationStatusValue.PUBLISHED, ReservationStatusValue.CANCELLED, ReservationStatusValue.CLOSED] })
  status!: ReservationStatusValue;
}

/** PUT .../reservations/:id/rsvp */
export class RsvpResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  reservationId!: string;

  @ApiProperty({ type: String, format: 'uuid', description: 'The player identity the caller RSVPs as (must be linked)' })
  playerId!: string;

  @ApiProperty({ enum: RsvpStatusValue })
  status!: RsvpStatusValue;
}

export class RsvpCountsDto {
  @ApiProperty({ description: 'Players answering IN' })
  IN!: number;

  @ApiProperty({ description: 'Players answering NOT_SURE' })
  NOT_SURE!: number;

  @ApiProperty({ description: 'Players answering OUT' })
  OUT!: number;
}

export class RsvpResponseItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiPropertyOptional({ nullable: true, description: 'Player name; null if the player row no longer resolves' })
  name!: string | null;

  @ApiProperty({ enum: RsvpStatusValue })
  status!: RsvpStatusValue;

  @ApiProperty({ type: String, format: 'date-time', description: 'Last time this response was changed' })
  updatedAt!: Date;
}

/** GET .../reservations/:id/responses */
export class ReservationResponsesResponseDto {
  @ApiProperty({ type: () => RsvpCountsDto })
  counts!: RsvpCountsDto;

  @ApiPropertyOptional({ enum: RsvpStatusValue, nullable: true, description: "The caller's own answer via their linked player; null if they have none" })
  mine!: RsvpStatusValue | null;

  @ApiPropertyOptional({
    type: () => [RsvpResponseItemDto],
    description: 'Per-player responses. Present for ADMIN/OWNER callers only; members receive only counts and mine.',
  })
  responses?: RsvpResponseItemDto[];
}
