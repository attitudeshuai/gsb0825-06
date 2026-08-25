import Router from '@koa/router';
import { authMiddleware } from '../middleware/auth';
import { success } from '../utils/response';
import { buildPaginatedResult } from '../utils/pagination';
import { getIdParam, getCurrentUserId, respondServiceError } from '../utils/http';
import * as paperTemplateService from '../services/paperTemplateService';

const router = new Router({ prefix: '/api/paper-templates' });

router.get('/', authMiddleware, async (ctx) => {
  try {
    const { list, total, page, pageSize } = await paperTemplateService.listTemplates(
      getCurrentUserId(ctx),
      ctx.query,
    );
    success(ctx, buildPaginatedResult(list, total, page, pageSize));
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/:id', authMiddleware, async (ctx) => {
  try {
    const template = await paperTemplateService.getAccessibleTemplate(getIdParam(ctx), ctx.state.user);
    success(ctx, template);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/', authMiddleware, async (ctx) => {
  try {
    const template = await paperTemplateService.createTemplate(getCurrentUserId(ctx), ctx.request.body as any);
    success(ctx, template);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/from-paper/:paperId', authMiddleware, async (ctx) => {
  try {
    const template = await paperTemplateService.createTemplateFromPaper(
      getCurrentUserId(ctx),
      ctx.state.user.role,
      Number(ctx.params.paperId),
      ctx.request.body as any,
    );
    success(ctx, template);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.put('/:id', authMiddleware, async (ctx) => {
  try {
    const template = await paperTemplateService.updateTemplate(
      getCurrentUserId(ctx),
      getIdParam(ctx),
      ctx.request.body as any,
    );
    success(ctx, template);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.delete('/:id', authMiddleware, async (ctx) => {
  try {
    await paperTemplateService.deleteTemplate(getCurrentUserId(ctx), getIdParam(ctx));
    success(ctx);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/:id/apply', authMiddleware, async (ctx) => {
  try {
    const paper = await paperTemplateService.applyTemplate(
      getCurrentUserId(ctx),
      getIdParam(ctx),
      ctx.request.body as any,
    );
    success(ctx, paper);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

export default router;
