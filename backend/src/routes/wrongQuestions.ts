import Router from '@koa/router';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success } from '../utils/response';
import { buildPaginatedResult } from '../utils/pagination';
import { getCurrentUserId } from '../utils/http';
import * as wrongQuestionService from '../services/wrongQuestionService';

const router = new Router({ prefix: '/api/wrong-questions' });

router.get('/mine', authMiddleware, async (ctx) => {
  const { list, total, page, pageSize } = await wrongQuestionService.listMyWrongQuestions(
    getCurrentUserId(ctx),
    ctx.query,
  );
  success(ctx, buildPaginatedResult(list, total, page, pageSize));
});

router.get('/mine/subjects', authMiddleware, async (ctx) => {
  const result = await wrongQuestionService.getMyWrongQuestionSubjects(getCurrentUserId(ctx));
  success(ctx, result);
});

router.get('/stats/class', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const { list, total, page, pageSize } = await wrongQuestionService.getClassWrongQuestionStats(ctx.query);
  success(ctx, buildPaginatedResult(list, total, page, pageSize));
});

export default router;
