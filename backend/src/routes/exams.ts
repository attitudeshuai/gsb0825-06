import Router from '@koa/router';
import prisma from '../lib/prisma';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success, badRequest, notFound } from '../utils/response';
import { getPaginationParams, buildPaginatedResult } from '../utils/pagination';
import { parseId } from '../utils/http';
import { sendCsv, sendXlsx } from '../utils/export';
import { validExamStatuses } from '../constants/exam';
import {
  calculateExamScore,
  getWrongQuestions,
} from '../services/paperService';
import { loadExamRankingData, computeRankingStats } from '../services/examRankingService';
import { computeExamStatistics } from '../services/examStatisticsService';
import {
  buildRankingCsvExport,
  buildRankingXlsxExport,
  buildMonitorCsvExport,
} from '../services/examExportService';
import {
  autoSubmitExam,
  calculateRemainingTime,
} from '../services/autoSubmitService';
import {
  recordTabSwitch,
  checkIpChange,
  getExamMonitorList,
  getExamAbnormalSummary,
  getStudentMonitorLogs,
  recordMonitorLog,
  checkAndUpdateSuspiciousStatus,
  getExamMonitorDetail,
} from '../services/examMonitorService';
import { ExamStatus, StudentExamRankResult } from '../types';

const router = new Router({ prefix: '/api/exams' });

router.get('/', authMiddleware, async (ctx) => {
  const { page, pageSize, skip, take } = getPaginationParams(ctx.query);
  const status = ctx.query.status as string;
  const user = ctx.state.user;

  const where: any = {};
  if (status) where.status = status;
  if (user.role === 'STUDENT') {
    where.status = 'PUBLISHED';
  }

  const [total, list] = await Promise.all([
    prisma.exam.count({ where }),
    prisma.exam.findMany({
      where,
      include: {
        paper: { select: { id: true, title: true, totalScore: true, duration: true } },
        user: { select: { id: true, name: true } },
        _count: {
          select: { examReservations: true },
        },
      },
      skip,
      take,
      orderBy: { id: 'desc' },
    }),
  ]);

  const examIds = list.map((exam: any) => exam.id);
  let userReservations: number[] = [];
  if (user.role === 'STUDENT' && examIds.length > 0) {
    const reservations = await prisma.examReservation.findMany({
      where: {
        userId: user.id,
        examId: { in: examIds },
      },
      select: { examId: true },
    });
    userReservations = reservations.map((r: any) => r.examId);
  }

  const listWithRemaining = list.map((exam: any) => {
    const remaining = calculateRemainingTime(exam.endTime);
    const reservationCount = exam._count?.examReservations || 0;
    const isReserved = userReservations.includes(exam.id);
    const { _count, ...rest } = exam;
    return {
      ...rest,
      remainingTime: remaining,
      reservationCount,
      isReserved,
    };
  });

  success(ctx, buildPaginatedResult(listWithRemaining, total, page, pageSize));
});

router.get('/:id', authMiddleware, async (ctx) => {
  const id = parseId(ctx);
  const user = ctx.state.user;
  const exam = await prisma.exam.findUnique({
    where: { id },
    include: {
      paper: {
        include: {
          items: {
            include: { question: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      },
      user: { select: { id: true, name: true } },
      _count: {
        select: { examReservations: true },
      },
    },
  });

  if (!exam) {
    notFound(ctx, '考试');
    return;
  }

  if (user.role === 'STUDENT') {
    if (exam.paper && exam.paper.items) {
      (exam.paper.items as any) = exam.paper.items.map((item: any) => {
        const { question, ...rest } = item;
        if (question) {
          const { answer, analysis, ...questionRest } = question;
          return { ...rest, question: questionRest };
        }
        return item;
      });
    }
  }

  const remainingTime = calculateRemainingTime(exam.endTime);
  const reservationCount = (exam as any)._count?.examReservations || 0;
  let isReserved = false;
  if (user.role === 'STUDENT') {
    const userReservation = await prisma.examReservation.findUnique({
      where: { examId_userId: { examId: id, userId: user.id } },
    });
    isReserved = !!userReservation;
  }

  const { _count, ...examRest } = exam as any;
  const result: any = {
    ...examRest,
    remainingTime,
    reservationCount,
    isReserved,
  };

  success(ctx, result);
});

router.post('/', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const { title, paperId, startTime, endTime, status, autoSubmit, monitorEnabled, maxTabSwitchCount, maxIpChangeCount } = ctx.request.body as {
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

  if (!title || !paperId || !startTime || !endTime) {
    badRequest(ctx, '缺少必填字段');
    return;
  }

  if (status && !validExamStatuses.includes(status)) {
    badRequest(ctx, '无效的考试状态');
    return;
  }

  const paper = await prisma.paper.findUnique({ where: { id: paperId } });
  if (!paper) {
    badRequest(ctx, '试卷不存在');
    return;
  }

  const start = new Date(startTime);
  const end = new Date(endTime);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    badRequest(ctx, '无效的日期格式');
    return;
  }

  if (start >= end) {
    badRequest(ctx, '开始时间必须早于结束时间');
    return;
  }

  const exam = await prisma.exam.create({
    data: {
      title,
      paperId,
      startTime: start,
      endTime: end,
      status: status || 'DRAFT',
      autoSubmit: autoSubmit !== undefined ? autoSubmit : true,
      monitorEnabled: monitorEnabled !== undefined ? monitorEnabled : true,
      maxTabSwitchCount: maxTabSwitchCount ?? 10,
      maxIpChangeCount: maxIpChangeCount ?? 3,
      createdBy: userId,
    },
  });

  success(ctx, exam);
});

router.put('/:id', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const id = parseId(ctx);
  const { title, paperId, startTime, endTime, status, autoSubmit, monitorEnabled, maxTabSwitchCount, maxIpChangeCount } = ctx.request.body as {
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

  const existing = await prisma.exam.findUnique({ where: { id } });
  if (!existing) {
    notFound(ctx, '考试');
    return;
  }

  if (status && !validExamStatuses.includes(status)) {
    badRequest(ctx, '无效的考试状态');
    return;
  }

  if (paperId) {
    const paper = await prisma.paper.findUnique({ where: { id: paperId } });
    if (!paper) {
      badRequest(ctx, '试卷不存在');
      return;
    }
  }

  const data: any = {};
  if (title) data.title = title;
  if (paperId) data.paperId = paperId;
  if (startTime) {
    const start = new Date(startTime);
    if (isNaN(start.getTime())) {
      badRequest(ctx, '无效的开始时间格式');
      return;
    }
    data.startTime = start;
  }
  if (endTime) {
    const end = new Date(endTime);
    if (isNaN(end.getTime())) {
      badRequest(ctx, '无效的结束时间格式');
      return;
    }
    data.endTime = end;
  }
  if (status) data.status = status;
  if (autoSubmit !== undefined) data.autoSubmit = autoSubmit;
  if (monitorEnabled !== undefined) data.monitorEnabled = monitorEnabled;
  if (maxTabSwitchCount !== undefined) data.maxTabSwitchCount = maxTabSwitchCount;
  if (maxIpChangeCount !== undefined) data.maxIpChangeCount = maxIpChangeCount;

  const exam = await prisma.exam.update({ where: { id }, data });
  success(ctx, exam);
});

router.delete('/:id', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const id = parseId(ctx);

  const existing = await prisma.exam.findUnique({ where: { id } });
  if (!existing) {
    notFound(ctx, '考试');
    return;
  }

  await prisma.exam.delete({ where: { id } });
  success(ctx);
});

router.post('/:id/start', authMiddleware, async (ctx) => {
  const examId = parseId(ctx);
  const userId = ctx.state.user.id;
  const ipAddress = ctx.ip || ctx.request.ip;
  const userAgent = ctx.headers['user-agent'] || null;

  const exam = await prisma.exam.findUnique({ where: { id: examId } });
  if (!exam) {
    notFound(ctx, '考试');
    return;
  }

  if (exam.status !== 'PUBLISHED') {
    badRequest(ctx, '考试未开放');
    return;
  }

  const now = new Date();
  if (now < exam.startTime) {
    badRequest(ctx, '考试尚未开始');
    return;
  }
  if (now > exam.endTime) {
    badRequest(ctx, '考试已结束');
    return;
  }

  let record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
  });

  const isFirstEnter = !record || record.status === 'NOT_STARTED';

  if (!record) {
    record = await prisma.examRecord.create({
      data: {
        examId,
        userId,
        status: 'IN_PROGRESS',
        startTime: now,
        answers: {},
        enterCount: 1,
      },
    });
  } else if (record.status === 'NOT_STARTED') {
    record = await prisma.examRecord.update({
      where: { id: record.id },
      data: { status: 'IN_PROGRESS', startTime: now, enterCount: 1 },
    });
  } else if (record.status === 'SUBMITTED' || record.status === 'GRADED') {
    badRequest(ctx, '您已提交过该考试');
    return;
  } else if (record.status === 'IN_PROGRESS') {
    record = await prisma.examRecord.update({
      where: { id: record.id },
      data: { enterCount: { increment: 1 } },
    });
  }

  const session = await prisma.examSession.create({
    data: {
      examId,
      userId,
      examRecordId: record.id,
      enterTime: now,
      ipAddress,
      userAgent,
    },
  });

  await recordMonitorLog({
    examId,
    userId,
    examRecordId: record.id,
    type: 'ENTER_EXAM',
    description: isFirstEnter ? '首次进入考试' : '重新进入考试',
    ipAddress,
    userAgent,
    extraData: { sessionId: session.id, enterCount: record.enterCount },
  });

  await checkIpChange(examId, userId, ipAddress);
  await checkAndUpdateSuspiciousStatus(examId, userId);

  success(ctx, record);
});

router.post('/:id/submit', authMiddleware, async (ctx) => {
  const examId = parseId(ctx);
  const userId = ctx.state.user.id;
  const { answers } = ctx.request.body as { answers?: Record<number, string> };

  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
    include: { sessions: { orderBy: { enterTime: 'desc' }, take: 1 } },
  });

  if (!record) {
    notFound(ctx, '考试记录');
    return;
  }

  if (record.status === 'SUBMITTED' || record.status === 'GRADED') {
    badRequest(ctx, '您已提交过该考试');
    return;
  }

  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: {
      paper: {
        include: {
          items: {
            include: { question: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      },
    },
  });

  let totalScore = 0;
  let wrongItems: any[] = [];
  if (exam && exam.paper && exam.paper.items) {
    totalScore = calculateExamScore(exam.paper.items as any, answers);
    wrongItems = getWrongQuestions(exam.paper.items as any, answers);
  }

  const now = new Date();
  let totalActiveTime = record.totalActiveTime || 0;

  const lastSession = record.sessions && record.sessions.length > 0 ? record.sessions[0] : null;
  if (lastSession && !lastSession.exitTime) {
    const sessionDuration = Math.floor((now.getTime() - lastSession.enterTime.getTime()) / 1000);
    totalActiveTime += sessionDuration;
  }

  const ipAddress = ctx.ip || ctx.request.ip;
  const userAgent = ctx.headers['user-agent'] || null;

  const updatedRecord = await prisma.$transaction(async (tx) => {
    if (lastSession && !lastSession.exitTime) {
      await tx.examSession.update({
        where: { id: lastSession.id },
        data: { exitTime: now },
      });
    }

    const recordUpdate = await tx.examRecord.update({
      where: { id: record.id },
      data: {
        status: 'SUBMITTED',
        submitTime: now,
        totalScore,
        answers: answers || {},
        totalActiveTime,
      },
    });

    if (wrongItems.length > 0) {
      const wrongQuestionData = wrongItems.map((item) => ({
        userId,
        questionId: item.questionId,
        examId,
        examRecordId: record.id,
        userAnswer: item.userAnswer || null,
        correctAnswer: item.correctAnswer,
        subject: item.subject,
      }));
      await tx.wrongQuestion.createMany({
        data: wrongQuestionData,
      });
    }

    return recordUpdate;
  });

  await recordMonitorLog({
    examId,
    userId,
    examRecordId: record.id,
    type: 'SUBMIT_EXAM',
    description: '学生提交考试',
    ipAddress,
    userAgent,
    extraData: { totalScore, totalActiveTime },
  });

  await checkAndUpdateSuspiciousStatus(examId, userId);

  success(ctx, updatedRecord);
});

router.get('/:id/result', authMiddleware, async (ctx) => {
  const examId = parseId(ctx);
  const userId = ctx.state.user.id;

  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
  });

  if (!record) {
    notFound(ctx, '考试记录');
    return;
  }

  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: {
      paper: {
        include: {
          items: {
            include: { question: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      },
    },
  });

  const result: any = { ...record };
  if (exam && exam.paper) {
    result.paperTitle = exam.paper.title;
    result.totalQuestions = exam.paper.items.length;
    result.totalPossibleScore = exam.paper.totalScore;
    result.paper = {
      id: exam.paper.id,
      title: exam.paper.title,
      totalScore: exam.paper.totalScore,
      duration: exam.paper.duration,
      items: exam.paper.items.map((item: any) => ({
        id: item.id,
        questionId: item.questionId,
        score: item.score,
        sortOrder: item.sortOrder,
        question: item.question,
      })),
    };
  }

  if (record.status === 'SUBMITTED' || record.status === 'GRADED') {
    const allRecords = await prisma.examRecord.findMany({
      where: {
        examId,
        status: { in: ['SUBMITTED', 'GRADED'] },
      },
      include: { user: { select: { id: true, username: true, name: true } } },
    });

    const totalScore = exam?.paper?.totalScore || 100;
    const { rankList, overview } = computeRankingStats(allRecords, totalScore);

    const myRankItem = rankList.find((r) => r.userId === userId);
    const ranking: StudentExamRankResult = {
      rank: myRankItem?.rank || 0,
      totalStudents: overview.totalStudents,
      avgScore: overview.avgScore,
      highestScore: overview.highestScore,
    };

    result.ranking = ranking;
  }

  success(ctx, result);
});

router.get('/:id/records', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseId(ctx);

  const exam = await prisma.exam.findUnique({ where: { id: examId } });
  if (!exam) {
    notFound(ctx, '考试');
    return;
  }

  const records = await prisma.examRecord.findMany({
    where: { examId },
    include: {
      user: { select: { id: true, username: true, name: true } },
    },
    orderBy: { id: 'asc' },
  });

  success(ctx, records);
});

router.get('/:id/ranking', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseId(ctx);
  const { page, pageSize, skip, take } = getPaginationParams(ctx.query);

  const { exam, allRecords, submittedRecords, ranking } = await loadExamRankingData(examId);

  if (!exam) {
    notFound(ctx, '考试');
    return;
  }

  const { rankList, overview } = ranking;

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
});

router.get('/:id/ranking/export', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseId(ctx);
  const format = (ctx.query.format as string) || 'xlsx';

  const { exam, totalScore, allRecords, submittedRecords, ranking } = await loadExamRankingData(examId);

  if (!exam) {
    notFound(ctx, '考试');
    return;
  }

  const exportInput = {
    examTitle: exam.title,
    totalScore,
    rankList: ranking.rankList,
    overview: ranking.overview,
    submittedCount: submittedRecords.length,
    participantCount: allRecords.length,
  };

  if (format === 'csv') {
    const { rows, fileName } = buildRankingCsvExport(exportInput);
    sendCsv(ctx, rows, fileName);
  } else {
    const { rows, fileName, sheetName, columnWidths } = buildRankingXlsxExport(exportInput);
    await sendXlsx(ctx, rows, fileName, { sheetName, columnWidths });
  }
});

router.post('/:id/exit', authMiddleware, async (ctx) => {
  const examId = parseId(ctx);
  const userId = ctx.state.user.id;
  const ipAddress = ctx.ip || ctx.request.ip;
  const userAgent = ctx.headers['user-agent'] || null;

  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
    include: { sessions: { orderBy: { enterTime: 'desc' }, take: 1 } },
  });

  if (!record) {
    notFound(ctx, '考试记录');
    return;
  }

  if (record.status !== 'IN_PROGRESS') {
    badRequest(ctx, '考试未进行中');
    return;
  }

  const now = new Date();
  let totalActiveTime = record.totalActiveTime || 0;

  const lastSession = record.sessions && record.sessions.length > 0 ? record.sessions[0] : null;
  if (lastSession && !lastSession.exitTime) {
    const sessionDuration = Math.floor((now.getTime() - lastSession.enterTime.getTime()) / 1000);
    totalActiveTime += sessionDuration;

    await prisma.$transaction(async (tx) => {
      await tx.examSession.update({
        where: { id: lastSession.id },
        data: { exitTime: now },
      });

      await tx.examRecord.update({
        where: { id: record.id },
        data: { totalActiveTime },
      });
    });
  }

  await recordMonitorLog({
    examId,
    userId,
    examRecordId: record.id,
    type: 'EXIT_EXAM',
    description: '学生退出考试',
    ipAddress,
    userAgent,
    extraData: { totalActiveTime, sessionId: lastSession?.id },
  });

  await checkAndUpdateSuspiciousStatus(examId, userId);

  success(ctx, { message: '退出成功', totalActiveTime });
});

router.post('/:id/heartbeat', authMiddleware, async (ctx) => {
  const examId = parseId(ctx);
  const userId = ctx.state.user.id;
  const ipAddress = ctx.ip || ctx.request.ip;
  const userAgent = ctx.headers['user-agent'] || null;

  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
  });

  if (!record || record.status !== 'IN_PROGRESS') {
    badRequest(ctx, '考试未进行中');
    return;
  }

  await checkIpChange(examId, userId, ipAddress);

  success(ctx, { status: 'ok', timestamp: new Date().toISOString() });
});

router.post('/:id/tab-switch', authMiddleware, async (ctx) => {
  const examId = parseId(ctx);
  const userId = ctx.state.user.id;
  const ipAddress = ctx.ip || ctx.request.ip;
  const userAgent = ctx.headers['user-agent'] || null;
  const { extraData } = ctx.request.body as { extraData?: Record<string, unknown> };

  try {
    const result = await recordTabSwitch(examId, userId, ipAddress, userAgent);
    success(ctx, result);
  } catch (err: any) {
    badRequest(ctx, err.message || '切屏记录失败');
  }
});

router.get('/:id/monitor/student/:userId', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseId(ctx);
  const studentUserId = parseId(ctx, 'userId');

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
  const examId = parseId(ctx);
  const studentUserId = parseId(ctx, 'userId');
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
  const examId = parseId(ctx);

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
  const examId = parseId(ctx);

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
  const examId = parseId(ctx);

  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: {
      paper: {
        include: {
          items: {
            include: { question: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      },
    },
  });

  if (!exam) {
    notFound(ctx, '考试');
    return;
  }

  const records = await prisma.examRecord.findMany({
    where: { examId },
    include: { user: { select: { id: true, name: true, username: true } } },
    orderBy: { totalScore: 'desc' },
  });

  const reservationCount = await prisma.examReservation.count({ where: { examId } });

  const statistics = computeExamStatistics(exam, records, reservationCount);

  success(ctx, statistics);
});

router.get('/:id/monitor/export', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseId(ctx);

  try {
    const { exam, list } = await getExamMonitorList(examId);

    const { rows, fileName } = buildMonitorCsvExport(exam.title, list);
    sendCsv(ctx, rows, fileName);
  } catch (err: any) {
    if (err.message === '考试不存在') {
      notFound(ctx, '考试');
    } else {
      badRequest(ctx, err.message || '导出监控报告失败');
    }
  }
});

router.post('/:id/auto-submit', authMiddleware, async (ctx) => {
  const examId = parseId(ctx);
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
