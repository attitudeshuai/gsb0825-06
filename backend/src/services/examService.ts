import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { calculateRemainingTime, submitExamRecord } from './autoSubmitService';
import {
  recordMonitorLog,
  checkIpChange,
  checkAndUpdateSuspiciousStatus,
} from './examMonitorService';
import { getStudentRankingInExam } from './examStatsService';
import { ExamStatus } from '../types';

const validExamStatuses: ExamStatus[] = ['DRAFT', 'PUBLISHED', 'ENDED'];

export interface ListExamsParams {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
  status?: string;
}

export async function listExams(params: ListExamsParams, user: { id: number; role: string }) {
  const { page, pageSize, skip, take, status } = params;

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

  return { list: listWithRemaining, total, page, pageSize };
}

export async function getExamDetail(id: number, user: { id: number; role: string }) {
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
    return null;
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
  return {
    ...examRest,
    remainingTime,
    reservationCount,
    isReserved,
  };
}

export interface CreateExamData {
  title?: string;
  paperId?: number;
  startTime?: string;
  endTime?: string;
  status?: ExamStatus;
  autoSubmit?: boolean;
  monitorEnabled?: boolean;
  maxTabSwitchCount?: number;
  maxIpChangeCount?: number;
}

export async function createExam(data: CreateExamData, userId: number) {
  const { title, paperId, startTime, endTime, status, autoSubmit, monitorEnabled, maxTabSwitchCount, maxIpChangeCount } = data;

  if (!title || !paperId || !startTime || !endTime) {
    throw new Error('缺少必填字段');
  }

  if (status && !validExamStatuses.includes(status)) {
    throw new Error('无效的考试状态');
  }

  const paper = await prisma.paper.findUnique({ where: { id: paperId } });
  if (!paper) {
    throw new Error('试卷不存在');
  }

  const start = new Date(startTime);
  const end = new Date(endTime);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    throw new Error('无效的日期格式');
  }

  if (start >= end) {
    throw new Error('开始时间必须早于结束时间');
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

  return exam;
}

export interface UpdateExamData {
  title?: string;
  paperId?: number;
  startTime?: string;
  endTime?: string;
  status?: ExamStatus;
  autoSubmit?: boolean;
  monitorEnabled?: boolean;
  maxTabSwitchCount?: number;
  maxIpChangeCount?: number;
}

export async function updateExam(id: number, data: UpdateExamData) {
  const { title, paperId, startTime, endTime, status, autoSubmit, monitorEnabled, maxTabSwitchCount, maxIpChangeCount } = data;

  const existing = await prisma.exam.findUnique({ where: { id } });
  if (!existing) {
    return null;
  }

  if (status && !validExamStatuses.includes(status)) {
    throw new Error('无效的考试状态');
  }

  if (paperId) {
    const paper = await prisma.paper.findUnique({ where: { id: paperId } });
    if (!paper) {
      throw new Error('试卷不存在');
    }
  }

  const updateData: any = {};
  if (title) updateData.title = title;
  if (paperId) updateData.paperId = paperId;
  if (startTime) {
    const start = new Date(startTime);
    if (isNaN(start.getTime())) {
      throw new Error('无效的开始时间格式');
    }
    updateData.startTime = start;
  }
  if (endTime) {
    const end = new Date(endTime);
    if (isNaN(end.getTime())) {
      throw new Error('无效的结束时间格式');
    }
    updateData.endTime = end;
  }
  if (status) updateData.status = status;
  if (autoSubmit !== undefined) updateData.autoSubmit = autoSubmit;
  if (monitorEnabled !== undefined) updateData.monitorEnabled = monitorEnabled;
  if (maxTabSwitchCount !== undefined) updateData.maxTabSwitchCount = maxTabSwitchCount;
  if (maxIpChangeCount !== undefined) updateData.maxIpChangeCount = maxIpChangeCount;

  const exam = await prisma.exam.update({ where: { id }, data: updateData });
  return exam;
}

export async function deleteExam(id: number): Promise<boolean> {
  const existing = await prisma.exam.findUnique({ where: { id } });
  if (!existing) {
    return false;
  }
  await prisma.exam.delete({ where: { id } });
  return true;
}

export async function startExam(
  examId: number,
  userId: number,
  ipAddress?: string | null,
  userAgent?: string | null
) {
  const exam = await prisma.exam.findUnique({ where: { id: examId } });
  if (!exam) {
    const err: any = new Error('考试不存在');
    err.statusCode = 404;
    throw err;
  }

  if (exam.status !== 'PUBLISHED') {
    throw new Error('考试未开放');
  }

  const now = new Date();
  if (now < exam.startTime) {
    throw new Error('考试尚未开始');
  }
  if (now > exam.endTime) {
    throw new Error('考试已结束');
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
    throw new Error('您已提交过该考试');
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
      ipAddress: ipAddress || null,
      userAgent: userAgent || null,
    },
  });

  await recordMonitorLog({
    examId,
    userId,
    examRecordId: record.id,
    type: 'ENTER_EXAM',
    description: isFirstEnter ? '首次进入考试' : '重新进入考试',
    ipAddress: ipAddress || null,
    userAgent: userAgent || null,
    extraData: { sessionId: session.id, enterCount: record.enterCount },
  });

  await checkIpChange(examId, userId, ipAddress || null);
  await checkAndUpdateSuspiciousStatus(examId, userId);

  return record;
}

export async function submitExam(
  examId: number,
  userId: number,
  answers: Record<number, string> | undefined,
  ipAddress?: string | null,
  userAgent?: string | null
) {
  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
    include: { sessions: { orderBy: { enterTime: 'desc' }, take: 1 } },
  });

  if (!record) {
    const err: any = new Error('考试记录不存在');
    err.statusCode = 404;
    throw err;
  }

  if (record.status === 'SUBMITTED' || record.status === 'GRADED') {
    throw new Error('您已提交过该考试');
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

  if (!exam) {
    const err: any = new Error('考试不存在');
    err.statusCode = 404;
    throw err;
  }

  const updatedRecord = await submitExamRecord({ exam, record: { ...record, answers }, isAuto: false });

  await recordMonitorLog({
    examId,
    userId,
    examRecordId: record.id,
    type: 'SUBMIT_EXAM',
    description: '学生提交考试',
    ipAddress: ipAddress || null,
    userAgent: userAgent || null,
    extraData: { totalScore: updatedRecord.totalScore, totalActiveTime: updatedRecord.totalActiveTime },
  });

  await checkAndUpdateSuspiciousStatus(examId, userId);

  return updatedRecord;
}

export async function exitExam(
  examId: number,
  userId: number,
  ipAddress?: string | null,
  userAgent?: string | null
) {
  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
    include: { sessions: { orderBy: { enterTime: 'desc' }, take: 1 } },
  });

  if (!record) {
    const err: any = new Error('考试记录不存在');
    err.statusCode = 404;
    throw err;
  }

  if (record.status !== 'IN_PROGRESS') {
    throw new Error('考试未进行中');
  }

  const now = new Date();
  let totalActiveTime = record.totalActiveTime || 0;

  const lastSession = record.sessions && record.sessions.length > 0 ? record.sessions[0] : null;
  if (lastSession && !lastSession.exitTime) {
    const sessionDuration = Math.floor((now.getTime() - lastSession.enterTime.getTime()) / 1000);
    totalActiveTime += sessionDuration;

    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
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
    ipAddress: ipAddress || null,
    userAgent: userAgent || null,
    extraData: { totalActiveTime, sessionId: lastSession?.id },
  });

  await checkAndUpdateSuspiciousStatus(examId, userId);

  return { message: '退出成功', totalActiveTime };
}

export async function heartbeatExam(examId: number, userId: number, ipAddress?: string | null) {
  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
  });

  if (!record || record.status !== 'IN_PROGRESS') {
    throw new Error('考试未进行中');
  }

  await checkIpChange(examId, userId, ipAddress || null);

  return { status: 'ok', timestamp: new Date().toISOString() };
}

export async function getExamRecords(examId: number) {
  const exam = await prisma.exam.findUnique({ where: { id: examId } });
  if (!exam) {
    return null;
  }

  const records = await prisma.examRecord.findMany({
    where: { examId },
    include: {
      user: { select: { id: true, username: true, name: true } },
    },
    orderBy: { id: 'asc' },
  });

  return records;
}

export async function getExamResult(examId: number, userId: number) {
  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
  });

  if (!record) {
    return null;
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
    const totalScore = exam?.paper?.totalScore || 100;
    result.ranking = await getStudentRankingInExam(examId, userId, totalScore);
  }

  return result;
}
