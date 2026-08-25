import Router from '@koa/router';
import { authMiddleware } from '../middleware/auth';
import { success } from '../utils/response';
import { buildPaginatedResult } from '../utils/pagination';
import { getIdParam, getCurrentUserId, respondServiceError } from '../utils/http';
import * as notificationService from '../services/notificationService';

const router = new Router({ prefix: '/api/notifications' });

router.get('/', authMiddleware, async (ctx) => {
  try {
    const { list, total, page, pageSize } = await notificationService.listNotifications(
      getCurrentUserId(ctx),
      ctx.query,
    );
    success(ctx, buildPaginatedResult(list, total, page, pageSize));
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/unread-count', authMiddleware, async (ctx) => {
  const result = await notificationService.getUnreadNotificationCount(getCurrentUserId(ctx));
  success(ctx, result);
});

router.get('/:id', authMiddleware, async (ctx) => {
  try {
    const notification = await notificationService.getNotification(
      getCurrentUserId(ctx),
      getIdParam(ctx),
    );
    success(ctx, notification);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.put('/:id/read', authMiddleware, async (ctx) => {
  try {
    const updated = await notificationService.markNotificationRead(
      getCurrentUserId(ctx),
      getIdParam(ctx),
    );
    success(ctx, updated);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.put('/read-all', authMiddleware, async (ctx) => {
  const result = await notificationService.markAllNotificationsRead(getCurrentUserId(ctx));
  success(ctx, result);
});

router.delete('/:id', authMiddleware, async (ctx) => {
  try {
    await notificationService.deleteNotification(getCurrentUserId(ctx), getIdParam(ctx));
    success(ctx);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.delete('/', authMiddleware, async (ctx) => {
  const result = await notificationService.deleteNotifications(getCurrentUserId(ctx), ctx.query);
  success(ctx, result);
});

export default router;
