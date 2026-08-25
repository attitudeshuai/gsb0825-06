import Router from '@koa/router';
import { authMiddleware } from '../middleware/auth';
import { success } from '../utils/response';
import { handleRoute } from '../utils/errors';
import { getIdParam } from '../utils/request';
import {
  listDiscussions,
  listReplies,
  createDiscussion,
  updateDiscussion,
  deleteDiscussion,
  likeDiscussion,
  unlikeDiscussion,
} from '../services/questionDiscussionService';

const router = new Router({ prefix: '/api/questions' });

function currentUserId(ctx: any): number | null {
  return ctx.state.user ? ctx.state.user.id : null;
}

router.get('/:id/discussions', handleRoute(async (ctx) => {
  success(ctx, await listDiscussions(getIdParam(ctx), currentUserId(ctx), ctx.query));
}));

router.get('/discussions/:id/replies', handleRoute(async (ctx) => {
  success(ctx, await listReplies(getIdParam(ctx), currentUserId(ctx), ctx.query));
}));

router.post('/:id/discussions', authMiddleware, handleRoute(async (ctx) => {
  const body = ctx.request.body as { content?: string; parentId?: number };
  success(ctx, await createDiscussion(getIdParam(ctx), ctx.state.user.id, body));
}));

router.put('/discussions/:id', authMiddleware, handleRoute(async (ctx) => {
  const body = ctx.request.body as { content?: string };
  success(ctx, await updateDiscussion(getIdParam(ctx), ctx.state.user.id, ctx.state.user.role, body));
}));

router.delete('/discussions/:id', authMiddleware, handleRoute(async (ctx) => {
  await deleteDiscussion(getIdParam(ctx), ctx.state.user.id, ctx.state.user.role);
  success(ctx);
}));

router.post('/discussions/:id/like', authMiddleware, handleRoute(async (ctx) => {
  success(ctx, await likeDiscussion(getIdParam(ctx), ctx.state.user.id));
}));

router.delete('/discussions/:id/like', authMiddleware, handleRoute(async (ctx) => {
  success(ctx, await unlikeDiscussion(getIdParam(ctx), ctx.state.user.id));
}));

export default router;
