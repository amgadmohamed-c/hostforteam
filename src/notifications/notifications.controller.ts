import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { ListNotificationsQuery } from './dto/notification.dto';
import {
  MarkAllReadResponseDto,
  MarkReadResponseDto,
  NotificationListResponseDto,
  UnreadCountResponseDto,
} from './dto/notification-response.dto';
import { NotificationsService } from './notifications.service';

/** Personal inbox: every route is scoped to the caller, so no league guard is needed. */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOkResponse({ type: NotificationListResponseDto, description: 'Cursor-paginated inbox, newest first' })
  list(@CurrentUser() u: AuthUser, @Query() q: ListNotificationsQuery) {
    return this.notifications.list(u.id, q);
  }
  @Get('unread-count')
  @ApiOkResponse({ type: UnreadCountResponseDto })
  unread(@CurrentUser() u: AuthUser) {
    return this.notifications.unreadCount(u.id);
  }
  @HttpCode(200) @Post('read-all')
  @ApiOkResponse({ type: MarkAllReadResponseDto, description: 'Marks every unread notification as read' })
  readAll(@CurrentUser() u: AuthUser) {
    return this.notifications.markAllRead(u.id);
  }
  @HttpCode(200) @Post(':id/read')
  @ApiOkResponse({ type: MarkReadResponseDto, description: 'Idempotent; another user’s id is a 404' })
  read(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.markRead(u.id, id);
  }
}
