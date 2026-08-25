import prisma from '../lib/prisma';
import { HttpError } from '../utils/errors';
import { submitExamRecord } from './examRecordService';

const AUTO_SUBMIT_INTERVAL = 10 * 1000;
let autoSubmitTimer: NodeJS.Timeout | null = null;

export async function processAutoSubmit(): Promise<{ processed: number; failed: number }> {
  const now = new Date();
  let processed = 0;
  let failed = 0;

  const exams = await prisma.exam.findMany({
    where: {
      status: 'PUBLISHED',
      autoSubmit: true,
      endTime: { lte: now },
    },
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

  for (const exam of exams) {
    try {
      const records = await prisma.examRecord.findMany({
        where: {
          examId: exam.id,
          status: 'IN_PROGRESS',
        },
        include: { sessions: { orderBy: { enterTime: 'desc' }, take: 1 } },
      });

      for (const record of records) {
        try {
          await submitExamRecord({ exam, record, answers: record.answers as Record<number, string> | undefined, isAuto: true });
          processed++;
        } catch (err) {
          console.error(`Failed to auto-submit record ${record.id}:`, err);
          failed++;
        }
      }

      const allSubmitted = await prisma.examRecord.count({
        where: {
          examId: exam.id,
          status: { in: ['SUBMITTED', 'GRADED'] },
        },
      });

      const totalRecords = await prisma.examRecord.count({
        where: { examId: exam.id },
      });

      if (totalRecords > 0 && allSubmitted === totalRecords) {
        await prisma.exam.update({
          where: { id: exam.id },
          data: { status: 'ENDED' },
        });
      }
    } catch (err) {
      console.error(`Failed to process exam ${exam.id} for auto-submit:`, err);
      failed++;
    }
  }

  if (processed > 0) {
    console.log(`[AutoSubmit] Processed ${processed} records, ${failed} failed`);
  }

  return { processed, failed };
}

export function startAutoSubmitService(): void {
  if (autoSubmitTimer) {
    return;
  }

  console.log('[AutoSubmit] Service started (interval: 10s)');
  autoSubmitTimer = setInterval(() => {
    processAutoSubmit().catch((err) => {
      console.error('[AutoSubmit] Error in auto-submit process:', err);
    });
  }, AUTO_SUBMIT_INTERVAL);
}

export function stopAutoSubmitService(): void {
  if (autoSubmitTimer) {
    clearInterval(autoSubmitTimer);
    autoSubmitTimer = null;
    console.log('[AutoSubmit] Service stopped');
  }
}

export async function autoSubmitExam(examId: number, userId: number): Promise<any> {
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
    throw new HttpError(400, '考试不存在');
  }

  if (exam.status !== 'PUBLISHED') {
    throw new HttpError(400, '考试未发布，无法交卷');
  }

  const now = new Date();
  if (now < exam.endTime) {
    throw new HttpError(400, '考试尚未结束，无法自动交卷');
  }

  if (!exam.autoSubmit) {
    throw new HttpError(400, '本场考试未开启自动交卷功能');
  }

  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
    include: { sessions: { orderBy: { enterTime: 'desc' }, take: 1 } },
  });

  if (!record) {
    throw new HttpError(400, '考试记录不存在');
  }

  if (record.status === 'SUBMITTED' || record.status === 'GRADED') {
    throw new HttpError(400, '您已提交过该考试');
  }

  if (record.status !== 'IN_PROGRESS') {
    throw new HttpError(400, '考试未进行中');
  }

  const updatedRecord = await submitExamRecord({ exam, record, answers: record.answers as Record<number, string> | undefined, isAuto: true });
  return updatedRecord;
}

export function calculateRemainingTime(endTime: Date | string): {
  totalSeconds: number;
  hours: number;
  minutes: number;
  seconds: number;
  isExpired: boolean;
  isWarning: boolean;
} {
  const end = new Date(endTime).getTime();
  const now = Date.now();
  let totalSeconds = Math.floor((end - now) / 1000);

  const isExpired = totalSeconds <= 0;
  const isWarning = totalSeconds > 0 && totalSeconds <= 300;

  if (totalSeconds < 0) totalSeconds = 0;

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    totalSeconds,
    hours,
    minutes,
    seconds,
    isExpired,
    isWarning,
  };
}
