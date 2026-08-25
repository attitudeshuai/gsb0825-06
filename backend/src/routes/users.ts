import Router from '@koa/router';
import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success, badRequest } from '../utils/response';
import { getPaginationParams, buildPaginatedResult } from '../utils/pagination';
import {
  parseIdParam,
  findOrNotFound,
  requireFields,
  validateEnumValue,
} from '../utils/routeHelpers';
import { config } from '../config';
import { UserRole } from '../types';
import { getLearningOverview } from '../services/learningStatsService';
import {
  getStudentAbilityAnalysis,
  getAbilityRadarData,
  getWeakKnowledgePoints,
  getRecommendedQuestions as getRecommendedQuestionsService,
} from '../services/studentAbilityService';

const router = new Router({ prefix: '/api/users' });

const validRoles: UserRole[] = ['ADMIN', 'TEACHER', 'STUDENT'];

router.get('/me', authMiddleware, async (ctx) => {
  const userId = ctx.state.user.id;
  const user = await findOrNotFound(
    ctx,
    () =>
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, username: true, role: true, name: true, createdAt: true, updatedAt: true },
      }),
    '用户'
  );

  if (!user) return;

  success(ctx, user);
});

router.get('/me/learning-overview', authMiddleware, async (ctx) => {
  const userId = ctx.state.user.id;
  const days = ctx.query.days ? Number(ctx.query.days) : undefined;

  const overview = await getLearningOverview(userId, days);
  success(ctx, overview);
});

router.get('/me/ability-analysis', authMiddleware, async (ctx) => {
  const userId = ctx.state.user.id;
  const recommendCount = ctx.query.recommendCount
    ? Number(ctx.query.recommendCount)
    : undefined;

  const analysis = await getStudentAbilityAnalysis(userId, recommendCount);
  success(ctx, analysis);
});

router.get('/me/ability-radar', authMiddleware, async (ctx) => {
  const userId = ctx.state.user.id;

  const radarData = await getAbilityRadarData(userId);
  success(ctx, radarData);
});

router.get('/me/weak-knowledge-points', authMiddleware, async (ctx) => {
  const userId = ctx.state.user.id;
  const maxCount = ctx.query.maxCount ? Number(ctx.query.maxCount) : undefined;

  const weakPoints = await getWeakKnowledgePoints(userId, maxCount);
  success(ctx, weakPoints);
});

router.get('/me/recommended-questions', authMiddleware, async (ctx) => {
  const userId = ctx.state.user.id;
  const count = ctx.query.count ? Number(ctx.query.count) : undefined;

  const weakPoints = await getWeakKnowledgePoints(userId);
  const questions = await getRecommendedQuestionsService(userId, weakPoints, count);
  success(ctx, questions);
});

router.get('/', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const { page, pageSize, skip, take } = getPaginationParams(ctx.query);
  const role = ctx.query.role as string;
  const keyword = ctx.query.keyword as string;

  const where: any = {};
  if (role) where.role = role;
  if (keyword) {
    where.OR = [
      { username: { contains: keyword } },
      { name: { contains: keyword } },
    ];
  }

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: { id: true, username: true, role: true, name: true, createdAt: true, updatedAt: true },
      skip,
      take,
      orderBy: { id: 'asc' },
    }),
  ]);

  success(ctx, buildPaginatedResult(users, total, page, pageSize));
});

router.post('/', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const body = ctx.request.body as {
    username?: string;
    password?: string;
    role?: string;
    name?: string;
  };

  if (!requireFields(ctx, body, ['username', 'password', 'role', 'name'])) return;

  if (!validateEnumValue(ctx, body.role, validRoles, '用户角色')) return;

  const existing = await prisma.user.findUnique({ where: { username: body.username } });
  if (existing) {
    badRequest(ctx, '用户名已存在');
    return;
  }

  const hashedPassword = await bcrypt.hash(body.password, config.bcryptSaltRounds);
  const user = await prisma.user.create({
    data: { username: body.username, password: hashedPassword, role: body.role, name: body.name },
    select: { id: true, username: true, role: true, name: true, createdAt: true },
  });

  success(ctx, user);
});

router.put('/:id', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const id = parseIdParam(ctx);
  const { role, name, password } = ctx.request.body as {
    role?: string;
    name?: string;
    password?: string;
  };

  const existing = await findOrNotFound(
    ctx,
    () => prisma.user.findUnique({ where: { id } }),
    '用户'
  );
  if (!existing) return;

  const data: any = {};
  if (role) {
    if (!validateEnumValue(ctx, role, validRoles, '用户角色')) return;
    data.role = role;
  }
  if (name) data.name = name;
  if (password) data.password = await bcrypt.hash(password, config.bcryptSaltRounds);

  const user = await prisma.user.update({
    where: { id },
    data,
    select: { id: true, username: true, role: true, name: true, updatedAt: true },
  });

  success(ctx, user);
});

router.delete('/:id', authMiddleware, roleMiddleware('ADMIN'), async (ctx) => {
  const id = parseIdParam(ctx);

  const existing = await findOrNotFound(
    ctx,
    () => prisma.user.findUnique({ where: { id } }),
    '用户'
  );
  if (!existing) return;

  await prisma.user.delete({ where: { id } });
  success(ctx);
});

export default router;
