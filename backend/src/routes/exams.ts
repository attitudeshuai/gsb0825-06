import Router from '@koa/router';
import prisma from '../lib/prisma';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success, badRequest, notFound } from '../utils/response';
import { getPaginationParams, buildPaginatedResult } from '../utils/pagination';
import { parseIdParam, getRequestIp, getUserAgent } from '../utils/routeHelpers';
import {
  listExams,
  getExamDetail,
  createExam,
  updateExam,
  deleteExam,
  startExam,
  submitExam,
  exitExam,
  heartbeatExam,
  getExamRecords,
  getExamResult,
} from '../services/examService';
import { getExamRanking, getExamStatistics } from '../services/examStatsService';
import { exportExamRanking, exportMonitorReport, ExportFormat } from '../services/examExportService';
import {
  recordTabSwitch,
  getExamMonitorList,
  getExamAbnormalSummary,
  getStudentMonitorLogs,
  getExamMonitorDetail,
} from '../services/examMonitorService';
import { autoSubmitExam } from '../services/autoSubmitService';
import { ExamStatus } from '../types';

const router = new Router({ prefix: '/api/exams' });

const NOT_FOUND_MESSAGES = ['考试不存在', '考试记录不存在', '监控记录不存在'];

function handleServiceError(ctx: any, err: any, fallbackMessage: string): void {
  if (err.statusCode === 404 || NOT_FOUND_MESSAGES.includes(err.message)) {
    const resourceName = err.message === '考试不存在' ? '考试'
      : err.message === '考试记录不存在' ? '考试记录'
      : err.message === '监控记录不存在' ? '监控记录'
      : '资源';
    notFound(ctx, resourceName);
  } else {
    badRequest(ctx, err.message || fallbackMessage);
  }
}

router.get('/', authMiddleware, async (ctx) => {
  const { page, pageSize, skip, take } = getPaginationParams(ctx.query);
  const status = ctx.query.status as string;
  const user = ctx.state.user;

  const result = await listExams({ page, pageSize, skip, take, status }, user);
  success(ctx, buildPaginatedResult(result.list, result.total, result.page, result.pageSize));
});

router.get('/:id', authMiddleware, async (ctx) => {
  const id = parseIdParam(ctx);
  const user = ctx.state.user;

  const exam = await getExamDetail(id, user);
  if (!exam) {
    notFound(ctx, '考试');
    return;
  }

  success(ctx, exam);
});

router.post('/', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const body = ctx.request.body as {
    title?: string;
    paperId?: number;
    startTime?: string;
    endTime?: string;
    status?: ExamStatus;
    autoSubmit?: boolean;
    monitorEnabled?: boolean;
    maxTabSwitchCount?: number;
    maxIpChangeCount?: number;
  };
  const userId = ctx.state.user.id;

  try {
    const exam = await createExam(body, userId);
    success(ctx, exam);
  } catch (err: any) {
    badRequest(ctx, err.message);
  }
});

router.put('/:id', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const id = parseIdParam(ctx);
  const body = ctx.request.body as {
    title?: string;
    paperId?: number;
    startTime?: string;
    endTime?: string;
    status?: ExamStatus;
    autoSubmit?: boolean;
    monitorEnabled?: boolean;
    maxTabSwitchCount?: number;
    maxIpChangeCount?: number;
  };

  try {
    const exam = await updateExam(id, body);
    if (!exam) {
      notFound(ctx, '考试');
      return;
    }
    success(ctx, exam);
  } catch (err: any) {
    badRequest(ctx, err.message);
  }
});

router.delete('/:id', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const id = parseIdParam(ctx);

  const deleted = await deleteExam(id);
  if (!deleted) {
    notFound(ctx, '考试');
    return;
  }

  success(ctx);
});

router.post('/:id/start', authMiddleware, async (ctx) => {
  const examId = parseIdParam(ctx);
  const userId = ctx.state.user.id;
  const ipAddress = getRequestIp(ctx);
  const userAgent = getUserAgent(ctx);

  try {
    const record = await startExam(examId, userId, ipAddress, userAgent);
    success(ctx, record);
  } catch (err: any) {
    handleServiceError(ctx, err, '开始考试失败');
  }
});

router.post('/:id/submit', authMiddleware, async (ctx) => {
  const examId = parseIdParam(ctx);
  const userId = ctx.state.user.id;
  const { answers } = ctx.request.body as { answers?: Record<number, string> };
  const ipAddress = getRequestIp(ctx);
  const userAgent = getUserAgent(ctx);

  try {
    const record = await submitExam(examId, userId, answers, ipAddress, userAgent);
    success(ctx, record);
  } catch (err: any) {
    handleServiceError(ctx, err, '提交考试失败');
  }
});

router.get('/:id/result', authMiddleware, async (ctx) => {
  const examId = parseIdParam(ctx);
  const userId = ctx.state.user.id;

  const result = await getExamResult(examId, userId);
  if (!result) {
    notFound(ctx, '考试记录');
    return;
  }

  success(ctx, result);
});

router.get('/:id/records', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseIdParam(ctx);

  const records = await getExamRecords(examId);
  if (!records) {
    notFound(ctx, '考试');
    return;
  }

  success(ctx, records);
});

router.get('/:id/ranking', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseIdParam(ctx);
  const { page, pageSize, skip, take } = getPaginationParams(ctx.query);

  const result = await getExamRanking(examId, page, pageSize, skip, take);
  if (!result) {
    notFound(ctx, '考试');
    return;
  }

  success(ctx, {
    overview: result.overview,
    ...buildPaginatedResult(result.list, result.total, result.page, result.pageSize),
  });
});

router.get('/:id/ranking/export', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseIdParam(ctx);
  const format = ((ctx.query.format as string) || 'xlsx') as ExportFormat;

  try {
    const result = await exportExamRanking(examId, format);
    ctx.set('Content-Type', result.contentType);
    ctx.set('Content-Disposition', `attachment; filename="${encodeURIComponent(result.fileName)}"`);
    ctx.body = result.content;
  } catch (err: any) {
    if (err.message === '考试不存在') {
      notFound(ctx, '考试');
    } else {
      badRequest(ctx, err.message || '导出排名失败');
    }
  }
});

router.post('/:id/exit', authMiddleware, async (ctx) => {
  const examId = parseIdParam(ctx);
  const userId = ctx.state.user.id;
  const ipAddress = getRequestIp(ctx);
  const userAgent = getUserAgent(ctx);

  try {
    const result = await exitExam(examId, userId, ipAddress, userAgent);
    success(ctx, result);
  } catch (err: any) {
    handleServiceError(ctx, err, '退出考试失败');
  }
});

router.post('/:id/heartbeat', authMiddleware, async (ctx) => {
  const examId = parseIdParam(ctx);
  const userId = ctx.state.user.id;
  const ipAddress = getRequestIp(ctx);

  try {
    const result = await heartbeatExam(examId, userId, ipAddress);
    success(ctx, result);
  } catch (err: any) {
    badRequest(ctx, err.message || '心跳失败');
  }
});

router.post('/:id/tab-switch', authMiddleware, async (ctx) => {
  const examId = parseIdParam(ctx);
  const userId = ctx.state.user.id;
  const ipAddress = getRequestIp(ctx);
  const userAgent = getUserAgent(ctx);

  try {
    const result = await recordTabSwitch(examId, userId, ipAddress, userAgent);
    success(ctx, result);
  } catch (err: any) {
    badRequest(ctx, err.message || '切屏记录失败');
  }
});

router.get('/:id/monitor/student/:userId', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseIdParam(ctx);
  const studentUserId = Number(ctx.params.userId);

  try {
    const detail = await getExamMonitorDetail(examId, studentUserId);
    if (!detail) {
      notFound(ctx, '监控记录');
      return;
    }
    success(ctx, detail);
  } catch (err: any) {
    badRequest(ctx, err.message || '获取监控详情失败');
  }
});

router.get('/:id/monitor/logs/:userId', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseIdParam(ctx);
  const studentUserId = Number(ctx.params.userId);
  const { page, pageSize } = getPaginationParams(ctx.query);
  const type = ctx.query.type as string | undefined;

  try {
    const result = await getStudentMonitorLogs(examId, studentUserId, {
      type,
      page,
      pageSize,
    });
    success(ctx, result);
  } catch (err: any) {
    badRequest(ctx, err.message || '获取监控日志失败');
  }
});

router.get('/:id/monitor', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseIdParam(ctx);

  try {
    const result = await getExamMonitorList(examId);

    const reservationCount = await prisma.examReservation.count({ where: { examId } });

    success(ctx, {
      ...result,
      stats: {
        ...result.stats,
        reservationCount,
      },
    });
  } catch (err: any) {
    if (err.message === '考试不存在') {
      notFound(ctx, '考试');
    } else {
      badRequest(ctx, err.message || '获取监控数据失败');
    }
  }
});

router.get('/:id/monitor/abnormal-summary', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseIdParam(ctx);

  try {
    const result = await getExamAbnormalSummary(examId);
    success(ctx, result);
  } catch (err: any) {
    if (err.message === '考试不存在') {
      notFound(ctx, '考试');
    } else {
      badRequest(ctx, err.message || '获取异常汇总失败');
    }
  }
});

router.get('/:id/statistics', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseIdParam(ctx);

  const statistics = await getExamStatistics(examId);
  if (!statistics) {
    notFound(ctx, '考试');
    return;
  }

  success(ctx, statistics);
});

router.get('/:id/monitor/export', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseIdParam(ctx);

  try {
    const result = await exportMonitorReport(examId);
    ctx.set('Content-Type', result.contentType);
    ctx.set('Content-Disposition', `attachment; filename="${encodeURIComponent(result.fileName)}"`);
    ctx.body = result.content;
  } catch (err: any) {
    if (err.message === '考试不存在') {
      notFound(ctx, '考试');
    } else {
      badRequest(ctx, err.message || '导出监控报告失败');
    }
  }
});

router.post('/:id/auto-submit', authMiddleware, async (ctx) => {
  const examId = parseIdParam(ctx);
  const userId = ctx.state.user.id;

  try {
    const result = await autoSubmitExam(examId, userId);
    success(ctx, result);
  } catch (err: any) {
    badRequest(ctx, err.message || '自动交卷失败');
  }
});

router.post('/auto-submit/trigger', authMiddleware, roleMiddleware('ADMIN'), async (ctx) => {
  const { processAutoSubmit } = await import('../services/autoSubmitService');
  const result = await processAutoSubmit();
  success(ctx, result);
});

export default router;
