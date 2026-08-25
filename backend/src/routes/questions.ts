import Router from '@koa/router';
import multer from '@koa/multer';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { success, badRequest } from '../utils/response';
import { buildPaginatedResult } from '../utils/pagination';
import { getIdParam, getCurrentUserId, respondServiceError } from '../utils/http';
import * as questionService from '../services/questionService';
import { importQuestionsFromFile, generateTemplateBuffer, getImportTemplate } from '../services/questionImportService';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
  fileFilter: (ctx, file, cb) => {
    const allowedTypes = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'text/csv',
    ];
    const allowedExts = ['.xlsx', '.xls', '.csv'];
    const ext = file.originalname.toLowerCase().substring(file.originalname.lastIndexOf('.'));
    if (allowedTypes.includes(file.mimetype) || allowedExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('只支持 .xlsx、.xls、.csv 格式的文件'), false);
    }
  },
});

const router = new Router({ prefix: '/api/questions' });

router.get('/', async (ctx) => {
  try {
    const { list, total, page, pageSize } = await questionService.listQuestions(ctx.query);
    success(ctx, buildPaginatedResult(list, total, page, pageSize));
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/:id', async (ctx) => {
  try {
    const question = await questionService.getQuestionById(getIdParam(ctx));
    success(ctx, question);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/', authMiddleware, async (ctx) => {
  try {
    const question = await questionService.createQuestion(getCurrentUserId(ctx), ctx.request.body as any);
    success(ctx, question);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.put('/:id', authMiddleware, async (ctx) => {
  try {
    const question = await questionService.updateQuestion(
      getCurrentUserId(ctx),
      getIdParam(ctx),
      ctx.request.body as any,
    );
    success(ctx, question);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.delete('/:id', authMiddleware, async (ctx) => {
  try {
    await questionService.deleteQuestion(getIdParam(ctx));
    success(ctx);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/:id/history', authMiddleware, roleMiddleware('TEACHER', 'ADMIN'), async (ctx) => {
  try {
    const historyList = await questionService.listQuestionHistory(getIdParam(ctx));
    success(ctx, historyList);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/:id/history/:historyId', authMiddleware, roleMiddleware('TEACHER', 'ADMIN'), async (ctx) => {
  try {
    const detail = await questionService.getQuestionHistoryDetail(
      getIdParam(ctx),
      Number(ctx.params.historyId),
    );
    success(ctx, detail);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.post('/:id/history/:historyId/revert', authMiddleware, roleMiddleware('TEACHER', 'ADMIN'), async (ctx) => {
  try {
    const { remark } = ctx.request.body as { remark?: string };
    const updatedQuestion = await questionService.revertQuestion(
      getCurrentUserId(ctx),
      getIdParam(ctx),
      Number(ctx.params.historyId),
      remark,
    );
    success(ctx, updatedQuestion);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/import/template', authMiddleware, async (ctx) => {
  const format = ctx.query.format as string;
  if (format === 'json') {
    success(ctx, getImportTemplate());
    return;
  }

  const buffer = generateTemplateBuffer();
  ctx.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  ctx.set('Content-Disposition', 'attachment; filename="question_import_template.xlsx');
  ctx.body = buffer;
});

router.post('/import', authMiddleware, upload.single('file'), async (ctx) => {
  const userId = getCurrentUserId(ctx);
  const file = ctx.file;

  if (!file) {
    badRequest(ctx, '请上传文件');
    return;
  }

  const checkDuplicates = ctx.query.checkDuplicates !== 'false';

  try {
    const result = await importQuestionsFromFile(file.buffer, userId, checkDuplicates);
    success(ctx, result);
  } catch (err: any) {
    badRequest(ctx, `导入失败: ${err.message}`);
  }
});

export default router;
