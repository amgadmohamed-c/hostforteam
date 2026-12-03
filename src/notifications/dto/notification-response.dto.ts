import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum NotificationTypeValue {
  GAMEWEEK_RESULTS_PUBLISHED = 'GAMEWEEK_RESULTS_PUBLISHED',
  WEEKLY_AWARD = 'WEEKLY_AWARD',
}

/** One row of the caller's inbox. */
export class NotificationItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: NotificationTypeValue })
  type!: NotificationTypeValue;

  @ApiProperty({
    type: 'object',
    description: 'Event-specific data (leagueId/gameweekId/gameweekNumber, plus playerId/playerName for awards)',
  })
  payload!: Record<string, unknown>;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true, description: 'When the caller read it; null while unread' })
  readAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

/** GET /notifications — cursor-paginated inbox, newest first. */
export class NotificationListResponseDto {
  @ApiProperty({ type: () => [NotificationItemDto] })
  items!: NotificationItemDto[];

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Pass as ?cursor= for the next page; null when there are no more' })
  nextCursor!: string | null;
}

/** GET /notifications/unread-count */
export class UnreadCountResponseDto {
  @ApiProperty({ description: 'Number of unread notifications' })
  unread!: number;
}

/** POST /notifications/:id/read */
export class MarkReadResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ example: true, description: 'Always true; marking an already-read notification is a no-op' })
  read!: true;
}

/** POST /notifications/read-all */
export class MarkAllReadResponseDto {
  @ApiProperty({ description: 'How many notifications were newly marked as read' })
  marked!: number;
}
