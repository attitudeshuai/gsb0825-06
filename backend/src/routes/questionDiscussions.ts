import Router from '@koa/router';
import { authMiddleware } from '../middleware/auth';
import { success } from '../utils/response';
import { buildPaginatedResult } from '../utils/pagination';
import { getIdParam, getCurrentUserId, respondServiceError } from '../utils/http';
import * as discussionService from '../services/discussionService';

const router = new Router({ prefix: '/api/questions' });

function getOptionalUserId(ctx: any): number | null {
  return ctx.state.user ? ctx.state.user.id : null;
}

router.get('/:id/discussions', async (ctx) => {
  try {
    const { list, total, page, pageSize } = await discussionService.listQuestionDiscussions(
      getIdParam(ctx),
      ctx.query,
      getOptionalUserId(ctx),
    );
    success(ctx, buildPaginatedResult(list, total, page, pageSize));
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/discussions/:id/replies', async (ctx) => {
  try {
    const { list, total, page, pageSize } = await discussionService.listReplies(
      getIdParam(ctx),
      ctx.query,
      getOptionalUserId(ctx),
    );
    success(ctx, buildPaginatedResult(list, total, page, pageSize));
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/:id/discussions', authMiddleware, async (ctx) => {
  try {
    const item = await discussionService.createDiscussion(
      getCurrentUserId(ctx),
      getIdParam(ctx),
      ctx.request.body as any,
    );
    success(ctx, item);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.put('/discussions/:id', authMiddleware, async (ctx) => {
  try {
    const item = await discussionService.updateDiscussion(
      getCurrentUserId(ctx),
      ctx.state.user.role,
      getIdParam(ctx),
      ctx.request.body as any,
    );
    success(ctx, item);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.delete('/discussions/:id', authMiddleware, async (ctx) => {
  try {
    await discussionService.deleteDiscussion(
      getCurrentUserId(ctx),
      ctx.state.user.role,
      getIdParam(ctx),
    );
    success(ctx);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/discussions/:id/like', authMiddleware, async (ctx) => {
  try {
    const result = await discussionService.likeDiscussion(getCurrentUserId(ctx), getIdParam(ctx));
    success(ctx, result);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.delete('/discussions/:id/like', authMiddleware, async (ctx) => {
  try {
    const result = await discussionService.unlikeDiscussion(getCurrentUserId(ctx), getIdParam(ctx));
    success(ctx, result);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

export default router;
