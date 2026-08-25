import Router from '@koa/router';
import { authMiddleware } from '../middleware/auth';
import { success } from '../utils/response';
import { buildPaginatedResult } from '../utils/pagination';
import { getCurrentUserId, respondServiceError } from '../utils/http';
import * as favoriteService from '../services/favoriteService';

const router = new Router({ prefix: '/api/favorites' });

router.get('/tags', authMiddleware, async (ctx) => {
  const tags = await favoriteService.listTags(getCurrentUserId(ctx));
  success(ctx, tags);
});

router.post('/tags', authMiddleware, async (ctx) => {
  try {
    const tag = await favoriteService.createTag(getCurrentUserId(ctx), ctx.request.body as any);
    success(ctx, tag);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.put('/tags/:id', authMiddleware, async (ctx) => {
  try {
    const updatedTag = await favoriteService.updateTag(
      getCurrentUserId(ctx),
      Number(ctx.params.id),
      ctx.request.body as any,
    );
    success(ctx, updatedTag);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.delete('/tags/:id', authMiddleware, async (ctx) => {
  try {
    await favoriteService.deleteTag(getCurrentUserId(ctx), Number(ctx.params.id));
    success(ctx, null, '删除成功');
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/:questionId', authMiddleware, async (ctx) => {
  try {
    const userId = getCurrentUserId(ctx);
    const questionId = Number(ctx.params.questionId);
    const result = await favoriteService.addFavorite(userId, questionId);
    success(ctx, result.data, result.message);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.delete('/:questionId', authMiddleware, async (ctx) => {
  try {
    const result = await favoriteService.removeFavorite(
      getCurrentUserId(ctx),
      Number(ctx.params.questionId),
    );
    success(ctx, result, '取消收藏成功');
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/:questionId/status', authMiddleware, async (ctx) => {
  const status = await favoriteService.getFavoriteStatus(
    getCurrentUserId(ctx),
    Number(ctx.params.questionId),
  );
  success(ctx, status);
});

router.get('/', authMiddleware, async (ctx) => {
  try {
    const { list, total, page, pageSize } = await favoriteService.listFavorites(
      getCurrentUserId(ctx),
      ctx.query,
    );
    success(ctx, buildPaginatedResult(list, total, page, pageSize));
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/:questionId/tags', authMiddleware, async (ctx) => {
  try {
    const result = await favoriteService.attachTagsToFavorite(
      getCurrentUserId(ctx),
      Number(ctx.params.questionId),
      ctx.request.body as any,
    );
    success(ctx, result);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.delete('/:questionId/tags/:tagId', authMiddleware, async (ctx) => {
  try {
    await favoriteService.detachTagFromFavorite(
      getCurrentUserId(ctx),
      Number(ctx.params.questionId),
      Number(ctx.params.tagId),
    );
    success(ctx, null, '标签已移除');
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/subjects/list', authMiddleware, async (ctx) => {
  const result = await favoriteService.listFavoriteSubjects(getCurrentUserId(ctx));
  success(ctx, result);
});

export default router;
