import Router from '@koa/router';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success } from '../utils/response';
import { handleRoute } from '../utils/errors';
import { getIdParam } from '../utils/request';
import { sendCsv, sendXlsx } from '../utils/exportFile';
import {
  getStudentExamResult,
  getExamRecords,
  getExamRanking,
  getExamStatistics,
} from '../services/examStatsService';
import { buildExamRankingExport } from '../services/examExportService';

const router = new Router({ prefix: '/api/exams' });

router.get('/:id/result', authMiddleware, handleRoute(async (ctx) => {
  success(ctx, await getStudentExamResult(getIdParam(ctx), ctx.state.user.id));
}));

router.get('/:id/records', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  success(ctx, await getExamRecords(getIdParam(ctx)));
}));

router.get('/:id/ranking', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  success(ctx, await getExamRanking(getIdParam(ctx), ctx.query));
}));

router.get('/:id/ranking/export', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  const format = (ctx.query.format as string) || 'xlsx';
  const file = await buildExamRankingExport(getIdParam(ctx), format);
  if (file.kind === 'csv') {
    sendCsv(ctx, file.fileName, file.headers, file.rows);
  } else {
    await sendXlsx(ctx, file.fileName, file.sheetName, file.aoa, file.cols);
  }
}));

router.get('/:id/statistics', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  success(ctx, await getExamStatistics(getIdParam(ctx)));
}));

export default router;
