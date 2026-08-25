import Router from '@koa/router';
import prisma from '../lib/prisma';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success, badRequest } from '../utils/response';
import { parseId, findOrNotFound, listPaginated } from '../utils/http';
import {
  sendReservationSuccessNotification,
  sendReservationCancelNotification,
} from '../services/examReminderService';

const router = new Router({ prefix: '/api/exam-reservations' });

router.post('/:examId', authMiddleware, async (ctx) => {
  const examId = parseId(ctx, 'examId');
  const userId = ctx.state.user.id;

  const exam = await findOrNotFound(ctx, () => prisma.exam.findUnique({ where: { id: examId } }), '考试');
  if (!exam) return;

  if (exam.status !== 'PUBLISHED') {
    badRequest(ctx, '考试未发布，无法预约');
    return;
  }

  const now = new Date();
  if (now >= exam.startTime) {
    badRequest(ctx, '考试已开始，无法预约');
    return;
  }

  const existing = await prisma.examReservation.findUnique({
    where: { examId_userId: { examId, userId } },
  });
  if (existing) {
    badRequest(ctx, '您已预约该考试');
    return;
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

  success(ctx, reservation);
});

router.delete('/:examId', authMiddleware, async (ctx) => {
  const examId = parseId(ctx, 'examId');
  const userId = ctx.state.user.id;

  const exam = await findOrNotFound(ctx, () => prisma.exam.findUnique({ where: { id: examId } }), '考试');
  if (!exam) return;

  const existing = await prisma.examReservation.findUnique({
    where: { examId_userId: { examId, userId } },
  });
  if (!existing) {
    badRequest(ctx, '您未预约该考试');
    return;
  }

  const now = new Date();
  if (now >= exam.startTime) {
    badRequest(ctx, '考试已开始，无法取消预约');
    return;
  }

  await prisma.examReservation.delete({
    where: { id: existing.id },
  });

  sendReservationCancelNotification(userId, exam).catch((err) => {
    console.error('Failed to send reservation cancel notification:', err);
  });

  success(ctx, { message: '取消预约成功' });
});

router.get('/mine', authMiddleware, async (ctx) => {
  const userId = ctx.state.user.id;
  const status = ctx.query.status as string;

  const where: any = { userId };
  if (status) {
    where.exam = { status };
  }

  const result = await listPaginated(
    ctx,
    {
      count: () => prisma.examReservation.count({ where }),
      findMany: ({ skip, take }) =>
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
    },
    (list) =>
      list.map((reservation: any) => {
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
      }),
  );

  success(ctx, result);
});

router.get('/exam/:examId', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  const examId = parseId(ctx, 'examId');

  const exam = await findOrNotFound(ctx, () => prisma.exam.findUnique({ where: { id: examId } }), '考试');
  if (!exam) return;

  const result = await listPaginated(ctx, {
    count: () => prisma.examReservation.count({ where: { examId } }),
    findMany: ({ skip, take }) =>
      prisma.examReservation.findMany({
        where: { examId },
        include: {
          user: { select: { id: true, username: true, name: true } },
        },
        skip,
        take,
        orderBy: { createdAt: 'asc' },
      }),
  });

  success(ctx, result);
});

router.get('/exam/:examId/count', authMiddleware, async (ctx) => {
  const examId = parseId(ctx, 'examId');

  const exam = await findOrNotFound(ctx, () => prisma.exam.findUnique({ where: { id: examId } }), '考试');
  if (!exam) return;

  const count = await prisma.examReservation.count({ where: { examId } });

  const userId = ctx.state.user.id;
  const userReservation = await prisma.examReservation.findUnique({
    where: { examId_userId: { examId, userId } },
  });

  success(ctx, {
    count,
    isReserved: !!userReservation,
  });
});

export default router;
