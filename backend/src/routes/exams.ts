import Router from '@koa/router';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success } from '../utils/response';
import { handleRoute } from '../utils/errors';
import { getIdParam, getClientInfo } from '../utils/request';
import {
  listExams,
  getExamDetail,
  createExam,
  updateExam,
  deleteExam,
  startExam,
  submitExam,
  exitExam,
  heartbeat,
  ExamBody,
} from '../services/examService';
import { recordTabSwitch } from '../services/examMonitorService';
import { autoSubmitExam, processAutoSubmit } from '../services/autoSubmitService';

const router = new Router({ prefix: '/api/exams' });

router.get('/', authMiddleware, handleRoute(async (ctx) => {
  success(ctx, await listExams(ctx.state.user, ctx.query));
}));

router.get('/:id', authMiddleware, handleRoute(async (ctx) => {
  success(ctx, await getExamDetail(getIdParam(ctx), ctx.state.user));
}));

router.post('/', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  success(ctx, await createExam(ctx.request.body as ExamBody, ctx.state.user.id));
}));

router.put('/:id', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  success(ctx, await updateExam(getIdParam(ctx), ctx.request.body as ExamBody));
}));

router.delete('/:id', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  await deleteExam(getIdParam(ctx));
  success(ctx);
}));

router.post('/:id/start', authMiddleware, handleRoute(async (ctx) => {
  const { ipAddress, userAgent } = getClientInfo(ctx);
  success(ctx, await startExam(getIdParam(ctx), ctx.state.user.id, ipAddress, userAgent));
}));

router.post('/:id/submit', authMiddleware, handleRoute(async (ctx) => {
  const { answers } = ctx.request.body as { answers?: Record<number, string> };
  const { ipAddress, userAgent } = getClientInfo(ctx);
  success(ctx, await submitExam(getIdParam(ctx), ctx.state.user.id, answers, ipAddress, userAgent));
}));

router.post('/:id/exit', authMiddleware, handleRoute(async (ctx) => {
  const { ipAddress, userAgent } = getClientInfo(ctx);
  success(ctx, await exitExam(getIdParam(ctx), ctx.state.user.id, ipAddress, userAgent));
}));

router.post('/:id/heartbeat', authMiddleware, handleRoute(async (ctx) => {
  const { ipAddress } = getClientInfo(ctx);
  success(ctx, await heartbeat(getIdParam(ctx), ctx.state.user.id, ipAddress));
}));

router.post('/:id/tab-switch', authMiddleware, handleRoute(async (ctx) => {
  const { ipAddress, userAgent } = getClientInfo(ctx);
  success(ctx, await recordTabSwitch(getIdParam(ctx), ctx.state.user.id, ipAddress, userAgent));
}, '切屏记录失败', true));

router.post('/:id/auto-submit', authMiddleware, handleRoute(async (ctx) => {
  success(ctx, await autoSubmitExam(getIdParam(ctx), ctx.state.user.id));
}, '自动交卷失败', true));

router.post('/auto-submit/trigger', authMiddleware, roleMiddleware('ADMIN'), handleRoute(async (ctx) => {
  success(ctx, await processAutoSubmit());
}));

export default router;
