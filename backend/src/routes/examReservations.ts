import Router from '@koa/router';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success } from '../utils/response';
import { buildPaginatedResult } from '../utils/pagination';
import { getCurrentUserId, respondServiceError } from '../utils/http';
import * as examReservationService from '../services/examReservationService';

const router = new Router({ prefix: '/api/exam-reservations' });

router.post('/:examId', authMiddleware, async (ctx) => {
  try {
    const reservation = await examReservationService.reserveExam(
      getCurrentUserId(ctx),
      Number(ctx.params.examId),
    );
    success(ctx, reservation);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.delete('/:examId', authMiddleware, async (ctx) => {
  try {
    const result = await examReservationService.cancelReservation(
      getCurrentUserId(ctx),
      Number(ctx.params.examId),
    );
    success(ctx, result);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/mine', authMiddleware, async (ctx) => {
  try {
    const { list, total, page, pageSize } = await examReservationService.listMyReservations(
      getCurrentUserId(ctx),
      ctx.query,
    );
    success(ctx, buildPaginatedResult(list, total, page, pageSize));
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/exam/:examId', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), async (ctx) => {
  try {
    const { list, total, page, pageSize } = await examReservationService.listExamReservations(
      Number(ctx.params.examId),
      ctx.query,
    );
    success(ctx, buildPaginatedResult(list, total, page, pageSize));
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/exam/:examId/count', authMiddleware, async (ctx) => {
  try {
    const result = await examReservationService.getExamReservationCount(
      Number(ctx.params.examId),
      getCurrentUserId(ctx),
    );
    success(ctx, result);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

export default router;
