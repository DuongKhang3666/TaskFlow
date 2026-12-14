import { Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ErrorCode,
  type NotificationDto,
  type NotificationIdParam,
  notificationIdParamSchema,
  type NotificationsQuery,
  notificationsQuerySchema,
  type Paginated,
  type ReadAllResponse,
  type UnreadCountDto,
} from '@taskflow/shared';
import { ApiOk, ApiErrors, R, ApiSecured } from '../common/swagger/api-docs';
import { CurrentUser } from '../common/decorators/current-user';
import { ZodParam, ZodQuery } from '../common/decorators/zod-body';
import type { AuthUser } from '../common/http/request-context';
import { NotificationsService } from './notifications.service';

/** The signed-in user's own notifications (spec 8.8). Other users' ids answer 404. */
@ApiTags('notifications')
@ApiSecured()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOk(R.notifications)
  @ApiOperation({ summary: 'My notifications, newest first (cursor pagination, unreadOnly)' })
  list(
    @CurrentUser() user: AuthUser,
    @ZodQuery(notificationsQuerySchema) query: NotificationsQuery,
  ): Promise<Paginated<NotificationDto>> {
    return this.notifications.list(user.id, query);
  }

  @Get('unread-count')
  @ApiOk(R.unreadCount)
  @ApiOperation({ summary: 'Number of my unread notifications' })
  unreadCount(@CurrentUser() user: AuthUser): Promise<UnreadCountDto> {
    return this.notifications.unreadCount(user.id);
  }

  @Patch(':notificationId/read')
  @ApiOk(R.notification)
  @ApiErrors(ErrorCode.NOT_FOUND)
  @ApiOperation({ summary: 'Mark one of my notifications as read (idempotent)' })
  markRead(
    @CurrentUser() user: AuthUser,
    @ZodParam(notificationIdParamSchema) { notificationId }: NotificationIdParam,
  ): Promise<NotificationDto> {
    return this.notifications.markRead(user.id, notificationId);
  }

  @Post('read-all')
  @HttpCode(200)
  @ApiOk(R.readAll)
  @ApiOperation({ summary: 'Mark all my notifications as read' })
  markAllRead(@CurrentUser() user: AuthUser): Promise<ReadAllResponse> {
    return this.notifications.markAllRead(user.id);
  }
}
