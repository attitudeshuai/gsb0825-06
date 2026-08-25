import prisma from '../lib/prisma';
import { ExamStatus } from '../types';
import { HttpError, badRequestError, notFoundError } from '../utils/errors';
import { paginate } from '../utils/pagination';
import { calculateRemainingTime } from './autoSubmitService';
import { submitExamRecord } from './examRecordService';
import {
  recordMonitorLog,
  checkIpChange,
  checkAndUpdateSuspiciousStatus,
} from './examMonitorService';

const validExamStatuses: ExamStatus[] = ['DRAFT', 'PUBLISHED', 'ENDED'];

export interface ExamBody {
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

const examListInclude = {
  paper: { select: { id: true, title: true, totalScore: true, duration: true } },
  user: { select: { id: true, name: true } },
  _count: { select: { examReservations: true } },
};

const examDetailInclude = {
  paper: {
    include: {
      items: {
        include: { question: true },
        orderBy: { sortOrder: 'asc' as const },
      },
    },
  },
  user: { select: { id: true, name: true } },
  _count: { select: { examReservations: true } },
};

export async function listExams(user: any, query: any) {
  const status = query.status as string;

  const where: any = {};
  if (status) where.status = status;
  if (user.role === 'STUDENT') {
    where.status = 'PUBLISHED';
  }

  const result = await paginate(prisma.exam, query, {
    where,
    include: examListInclude,
    orderBy: { id: 'desc' },
  });

  const examIds = result.list.map((exam: any) => exam.id);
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

  const list = result.list.map((exam: any) => {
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

  return { ...result, list };
}

export async function getExamDetail(id: number, user: any) {
  const exam = await prisma.exam.findUnique({
    where: { id },
    include: examDetailInclude,
  });

  if (!exam) {
    throw notFoundError('考试');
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

export async function createExam(body: ExamBody, userId: number) {
  const { title, paperId, startTime, endTime, status, autoSubmit, monitorEnabled, maxTabSwitchCount, maxIpChangeCount } = body;

  if (!title || !paperId || !startTime || !endTime) {
    throw badRequestError('缺少必填字段');
  }

  if (status && !validExamStatuses.includes(status)) {
    throw badRequestError('无效的考试状态');
  }

  const paper = await prisma.paper.findUnique({ where: { id: paperId } });
  if (!paper) {
    throw badRequestError('试卷不存在');
  }

  const start = new Date(startTime);
  const end = new Date(endTime);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    throw badRequestError('无效的日期格式');
  }

  if (start >= end) {
    throw badRequestError('开始时间必须早于结束时间');
  }

  return prisma.exam.create({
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
}

export async function updateExam(id: number, body: ExamBody) {
  const { title, paperId, startTime, endTime, status, autoSubmit, monitorEnabled, maxTabSwitchCount, maxIpChangeCount } = body;

  const existing = await prisma.exam.findUnique({ where: { id } });
  if (!existing) {
    throw notFoundError('考试');
  }

  if (status && !validExamStatuses.includes(status)) {
    throw badRequestError('无效的考试状态');
  }

  if (paperId) {
    const paper = await prisma.paper.findUnique({ where: { id: paperId } });
    if (!paper) {
      throw badRequestError('试卷不存在');
    }
  }

  const data: any = {};
  if (title) data.title = title;
  if (paperId) data.paperId = paperId;
  if (startTime) {
    const start = new Date(startTime);
    if (isNaN(start.getTime())) {
      throw badRequestError('无效的开始时间格式');
    }
    data.startTime = start;
  }
  if (endTime) {
    const end = new Date(endTime);
    if (isNaN(end.getTime())) {
      throw badRequestError('无效的结束时间格式');
    }
    data.endTime = end;
  }
  if (status) data.status = status;
  if (autoSubmit !== undefined) data.autoSubmit = autoSubmit;
  if (monitorEnabled !== undefined) data.monitorEnabled = monitorEnabled;
  if (maxTabSwitchCount !== undefined) data.maxTabSwitchCount = maxTabSwitchCount;
  if (maxIpChangeCount !== undefined) data.maxIpChangeCount = maxIpChangeCount;

  return prisma.exam.update({ where: { id }, data });
}

export async function deleteExam(id: number) {
  const existing = await prisma.exam.findUnique({ where: { id } });
  if (!existing) {
    throw notFoundError('考试');
  }

  await prisma.exam.delete({ where: { id } });
}

export async function startExam(examId: number, userId: number, ipAddress: string | null, userAgent: string | null) {
  const exam = await prisma.exam.findUnique({ where: { id: examId } });
  if (!exam) {
    throw notFoundError('考试');
  }

  if (exam.status !== 'PUBLISHED') {
    throw badRequestError('考试未开放');
  }

  const now = new Date();
  if (now < exam.startTime) {
    throw badRequestError('考试尚未开始');
  }
  if (now > exam.endTime) {
    throw badRequestError('考试已结束');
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
    throw badRequestError('您已提交过该考试');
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

  return record;
}

export async function submitExam(
  examId: number,
  userId: number,
  answers: Record<number, string> | undefined,
  ipAddress: string | null,
  userAgent: string | null,
) {
  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
    include: { sessions: { orderBy: { enterTime: 'desc' }, take: 1 } },
  });

  if (!record) {
    throw notFoundError('考试记录');
  }

  if (record.status === 'SUBMITTED' || record.status === 'GRADED') {
    throw badRequestError('您已提交过该考试');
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

  const updatedRecord = await submitExamRecord({ exam, record, answers, isAuto: false });

  await recordMonitorLog({
    examId,
    userId,
    examRecordId: record.id,
    type: 'SUBMIT_EXAM',
    description: '学生提交考试',
    ipAddress,
    userAgent,
    extraData: { totalScore: updatedRecord.totalScore, totalActiveTime: updatedRecord.totalActiveTime },
  });

  await checkAndUpdateSuspiciousStatus(examId, userId);

  return updatedRecord;
}

export async function exitExam(examId: number, userId: number, ipAddress: string | null, userAgent: string | null) {
  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
    include: { sessions: { orderBy: { enterTime: 'desc' }, take: 1 } },
  });

  if (!record) {
    throw notFoundError('考试记录');
  }

  if (record.status !== 'IN_PROGRESS') {
    throw badRequestError('考试未进行中');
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

  return { message: '退出成功', totalActiveTime };
}

export async function heartbeat(examId: number, userId: number, ipAddress: string | null) {
  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
  });

  if (!record || record.status !== 'IN_PROGRESS') {
    throw badRequestError('考试未进行中');
  }

  await checkIpChange(examId, userId, ipAddress);

  return { status: 'ok', timestamp: new Date().toISOString() };
}
