import prisma from '../lib/prisma';
import { badRequestError, notFoundError } from '../utils/errors';
import { getPaginationParams } from '../utils/pagination';
import {
  sendReservationSuccessNotification,
  sendReservationCancelNotification,
} from './examReminderService';

async function getExamOrThrow(examId: number) {
  const exam = await prisma.exam.findUnique({ where: { id: examId } });
  if (!exam) {
    throw notFoundError('考试不存在');
  }
  return exam;
}

export async function reserveExam(userId: number, examId: number) {
  const exam = await getExamOrThrow(examId);

  if (exam.status !== 'PUBLISHED') {
    throw badRequestError('考试未发布，无法预约');
  }

  const now = new Date();
  if (now >= exam.startTime) {
    throw badRequestError('考试已开始，无法预约');
  }

  const existing = await prisma.examReservation.findUnique({
    where: { examId_userId: { examId, userId } },
  });
  if (existing) {
    throw badRequestError('您已预约该考试');
  }

  const reservation = await prisma.examReservation.create({
    data: {
      examId,
      userId,
    },
  });

  sendReservationSuccessNotification(userId, exam).catch((err) => {
    console.error('Failed to send reservation success notification:', err);
  });

  return reservation;
}

export async function cancelReservation(userId: number, examId: number) {
  const exam = await getExamOrThrow(examId);

  const existing = await prisma.examReservation.findUnique({
    where: { examId_userId: { examId, userId } },
  });
  if (!existing) {
    throw badRequestError('您未预约该考试');
  }

  const now = new Date();
  if (now >= exam.startTime) {
    throw badRequestError('考试已开始，无法取消预约');
  }

  await prisma.examReservation.delete({
    where: { id: existing.id },
  });

  sendReservationCancelNotification(userId, exam).catch((err) => {
    console.error('Failed to send reservation cancel notification:', err);
  });

  return { message: '取消预约成功' };
}

export async function listMyReservations(userId: number, query: any) {
  const { page, pageSize, skip, take } = getPaginationParams(query);
  const status = query.status as string;

  const where: any = { userId };
  if (status) {
    where.exam = { status };
  }

  const [total, list] = await Promise.all([
    prisma.examReservation.count({ where }),
    prisma.examReservation.findMany({
      where,
      include: {
        exam: {
          include: {
            paper: { select: { id: true, title: true, totalScore: true, duration: true } },
            user: { select: { id: true, name: true } },
          },
        },
      },
      skip,
      take,
      orderBy: { exam: { startTime: 'asc' } },
    }),
  ]);

  const listWithStatus = list.map((reservation: any) => {
    const exam = reservation.exam;
    const now = new Date();
    let examStatus = exam.status;
    if (exam.status === 'PUBLISHED' && now > exam.endTime) {
      examStatus = 'ENDED';
    }
    return {
      ...reservation,
      exam: {
        ...exam,
        status: examStatus,
      },
    };
  });

  return { list: listWithStatus, total, page, pageSize };
}

export async function listExamReservations(examId: number, query: any) {
  await getExamOrThrow(examId);

  const { page, pageSize, skip, take } = getPaginationParams(query);

  const [total, list] = await Promise.all([
    prisma.examReservation.count({ where: { examId } }),
    prisma.examReservation.findMany({
      where: { examId },
      include: {
        user: { select: { id: true, username: true, name: true } },
      },
      skip,
      take,
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  return { list, total, page, pageSize };
}

export async function getExamReservationCount(examId: number, userId: number) {
  await getExamOrThrow(examId);

  const count = await prisma.examReservation.count({ where: { examId } });

  const userReservation = await prisma.examReservation.findUnique({
    where: { examId_userId: { examId, userId } },
  });

  return {
    count,
    isReserved: !!userReservation,
  };
}
