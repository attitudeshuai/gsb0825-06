import Router from '@koa/router';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success } from '../utils/response';
import { buildPaginatedResult } from '../utils/pagination';
import { getIdParam, getCurrentUserId, respondServiceError } from '../utils/http';
import * as userService from '../services/userService';
import { getLearningOverview } from '../services/learningStatsService';
import {
  getStudentAbilityAnalysis,
  getAbilityRadarData,
  getWeakKnowledgePoints,
  getRecommendedQuestions as getRecommendedQuestionsService,
} from '../services/studentAbilityService';

const router = new Router({ prefix: '/api/users' });

router.get('/me', authMiddleware, async (ctx) => {
  try {
    const user = await userService.getUserProfile(getCurrentUserId(ctx));
    success(ctx, user);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/me/learning-overview', authMiddleware, async (ctx) => {
  const userId = getCurrentUserId(ctx);
  const days = ctx.query.days ? Number(ctx.query.days) : undefined;

  const overview = await getLearningOverview(userId, days);
  success(ctx, overview);
});

router.get('/me/ability-analysis', authMiddleware, async (ctx) => {
  const userId = getCurrentUserId(ctx);
  const recommendCount = ctx.query.recommendCount
    ? Number(ctx.query.recommendCount)
    : undefined;

  const analysis = await getStudentAbilityAnalysis(userId, recommendCount);
  success(ctx, analysis);
});

router.get('/me/ability-radar', authMiddleware, async (ctx) => {
  const userId = getCurrentUserId(ctx);

  const radarData = await getAbilityRadarData(userId);
  success(ctx, radarData);
});

router.get('/me/weak-knowledge-points', authMiddleware, async (ctx) => {
  const userId = getCurrentUserId(ctx);
  const maxCount = ctx.query.maxCount ? Number(ctx.query.maxCount) : undefined;

  const weakPoints = await getWeakKnowledgePoints(userId, maxCount);
  success(ctx, weakPoints);
});

router.get('/me/recommended-questions', authMiddleware, async (ctx) => {
  const userId = getCurrentUserId(ctx);
  const count = ctx.query.count ? Number(ctx.query.count) : undefined;

  const weakPoints = await getWeakKnowledgePoints(userId);
  const questions = await getRecommendedQuestionsService(userId, weakPoints, count);
  success(ctx, questions);
});

router.get('/', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const { list, total, page, pageSize } = await userService.listUsers(ctx.query);
    success(ctx, buildPaginatedResult(list, total, page, pageSize));
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const user = await userService.createUser(ctx.request.body as any);
    success(ctx, user);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.put('/:id', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const user = await userService.updateUser(getIdParam(ctx), ctx.request.body as any);
    success(ctx, user);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.delete('/:id', authMiddleware, roleMiddleware('ADMIN'), async (ctx) => {
  try {
    await userService.deleteUser(getIdParam(ctx));
    success(ctx);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

export default router;
