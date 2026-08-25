import Router from '@koa/router';
import prisma from '../lib/prisma';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success, badRequest, notFound } from '../utils/response';
import { getPaginationParams, buildPaginatedResult } from '../utils/pagination';
import { getIdParam, respondServiceError, handleServiceError } from '../utils/http';
import { sendDownload } from '../utils/csv';
import * as examService from '../services/examService';
import { fetchExamRanking, getExamStatistics } from '../services/examStatsService';
import { buildRankingExport, buildMonitorExport } from '../services/examExportService';
import {
  recordTabSwitch,
  getExamMonitorList,
  getExamAbnormalSummary,
  getStudentMonitorLogs,
  getExamMonitorDetail,
} from '../services/examMonitorService';
import { autoSubmitExam, processAutoSubmit } from '../services/autoSubmitService';

const router = new Router({ prefix: '/api/exams' });

router.get('/', authMiddleware, async (ctx) => {
  try {
    const { page, pageSize } = getPaginationParams(ctx.query);
    const { list, total } = await examService.listExams(ctx.query, ctx.state.user);
    success(ctx, buildPaginatedResult(list, total, page, pageSize));
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/:id', authMiddleware, async (ctx) => {
  try {
    const result = await examService.getExamDetail(getIdParam(ctx), ctx.state.user);
    success(ctx, result);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const exam = await examService.createExam(ctx.request.body as any, ctx.state.user.id);
    success(ctx, exam);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.put('/:id', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const exam = await examService.updateExam(getIdParam(ctx), ctx.request.body as any);
    success(ctx, exam);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.delete('/:id', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    await examService.deleteExam(getIdParam(ctx));
    success(ctx);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/:id/start', authMiddleware, async (ctx) => {
  try {
    const { ipAddress, userAgent } = examService.getClientInfo(ctx);
    const record = await examService.startExam(getIdParam(ctx), ctx.state.user.id, ipAddress, userAgent);
    success(ctx, record);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/:id/submit', authMiddleware, async (ctx) => {
  try {
    const { ipAddress, userAgent } = examService.getClientInfo(ctx);
    const { answers } = ctx.request.body as { answers?: Record<number, string> };
    const record = await examService.submitExam(getIdParam(ctx), ctx.state.user.id, answers, ipAddress, userAgent);
    success(ctx, record);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/:id/result', authMiddleware, async (ctx) => {
  try {
    const result = await examService.getExamResult(getIdParam(ctx), ctx.state.user.id);
    success(ctx, result);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/:id/records', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const records = await examService.getExamRecords(getIdParam(ctx));
    success(ctx, records);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/:id/ranking', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const examId = getIdParam(ctx);
    const { page, pageSize, skip, take } = getPaginationParams(ctx.query);

    const { exam, allRecords, submittedRecords, rankList, overview } = await fetchExamRanking(examId);

    const total = rankList.length;
    const paginatedList = rankList.slice(skip, skip + take);
    const notSubmittedCount = allRecords.length - submittedRecords.length;

    success(ctx, {
      overview: {
        examId: exam.id,
        examTitle: exam.title,
        ...overview,
        totalStudents: allRecords.length,
        notSubmittedCount,
      },
      ...buildPaginatedResult(paginatedList, total, page, pageSize),
    });
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/:id/ranking/export', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const format = (ctx.query.format as string) || 'xlsx';
    const file = await buildRankingExport(getIdParam(ctx), format);
    sendDownload(ctx, file);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/:id/exit', authMiddleware, async (ctx) => {
  try {
    const { ipAddress, userAgent } = examService.getClientInfo(ctx);
    const result = await examService.exitExam(getIdParam(ctx), ctx.state.user.id, ipAddress, userAgent);
    success(ctx, result);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/:id/heartbeat', authMiddleware, async (ctx) => {
  try {
    const { ipAddress } = examService.getClientInfo(ctx);
    const result = await examService.heartbeat(getIdParam(ctx), ctx.state.user.id, ipAddress);
    success(ctx, result);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/:id/tab-switch', authMiddleware, async (ctx) => {
  const examId = getIdParam(ctx);
  const userId = ctx.state.user.id;
  const { ipAddress, userAgent } = examService.getClientInfo(ctx);

  try {
    const result = await recordTabSwitch(examId, userId, ipAddress, userAgent);
    success(ctx, result);
  } catch (err: any) {
    badRequest(ctx, err.message || '切屏记录失败');
  }
});

router.get('/:id/monitor/student/:userId', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = getIdParam(ctx);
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
  const examId = getIdParam(ctx);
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
  try {
    const examId = getIdParam(ctx);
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
    handleServiceError(ctx, err, '获取监控数据失败');
  }
});

router.get('/:id/monitor/abnormal-summary', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const result = await getExamAbnormalSummary(getIdParam(ctx));
    success(ctx, result);
  } catch (err: any) {
    handleServiceError(ctx, err, '获取异常汇总失败');
  }
});

router.get('/:id/statistics', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const statistics = await getExamStatistics(getIdParam(ctx));
    success(ctx, statistics);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/:id/monitor/export', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const file = await buildMonitorExport(getIdParam(ctx));
    sendDownload(ctx, file);
  } catch (err: any) {
    handleServiceError(ctx, err, '导出监控报告失败');
  }
});

router.post('/:id/auto-submit', authMiddleware, async (ctx) => {
  try {
    const result = await autoSubmitExam(getIdParam(ctx), ctx.state.user.id);
    success(ctx, result);
  } catch (err: any) {
    badRequest(ctx, err.message || '自动交卷失败');
  }
});

router.post('/auto-submit/trigger', authMiddleware, roleMiddleware('ADMIN'), async (ctx) => {
  const result = await processAutoSubmit();
  success(ctx, result);
});

export default router;
