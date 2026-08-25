import Router from '@koa/router';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success, notFound } from '../utils/response';
import { handleRoute } from '../utils/errors';
import { getIdParam } from '../utils/request';
import { getPaginationParams } from '../utils/pagination';
import { sendCsv } from '../utils/exportFile';
import {
  getExamMonitorOverview,
  getExamAbnormalSummary,
  getStudentMonitorLogs,
  getExamMonitorDetail,
} from '../services/examMonitorService';
import { buildMonitorReportExport } from '../services/examExportService';

const router = new Router({ prefix: '/api/exams' });

router.get('/:id/monitor/student/:userId', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  const detail = await getExamMonitorDetail(getIdParam(ctx), getIdParam(ctx, 'userId'));
  if (!detail) {
    notFound(ctx, '监控记录');
    return;
  }
  success(ctx, detail);
}, '获取监控详情失败', true));

router.get('/:id/monitor/logs/:userId', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  const { page, pageSize } = getPaginationParams(ctx.query);
  const type = ctx.query.type as string | undefined;

  const result = await getStudentMonitorLogs(getIdParam(ctx), getIdParam(ctx, 'userId'), {
    type,
    page,
    pageSize,
  });
  success(ctx, result);
}, '获取监控日志失败', true));

router.get('/:id/monitor', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  success(ctx, await getExamMonitorOverview(getIdParam(ctx)));
}, '获取监控数据失败', true));

router.get('/:id/monitor/abnormal-summary', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  success(ctx, await getExamAbnormalSummary(getIdParam(ctx)));
}, '获取异常汇总失败', true));

router.get('/:id/monitor/export', authMiddleware, roleMiddleware('ADMIN', 'TEACHER'), handleRoute(async (ctx) => {
  const { fileName, headers, rows } = await buildMonitorReportExport(getIdParam(ctx));
  sendCsv(ctx, fileName, headers, rows);
}, '导出监控报告失败', true));

export default router;
