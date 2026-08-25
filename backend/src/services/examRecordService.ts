import prisma from '../lib/prisma';
import { calculateExamScore, getWrongQuestions } from './paperService';

export interface SubmitExamRecordParams {
  /** 含 paper.items.question 的考试对象；允许为 null（按 0 分处理，保持历史行为） */
  exam: any;
  /** 含 sessions（按 enterTime desc 取 1 条）的考试记录 */
  record: any;
  /**
   * 答卷，按调用方来源显式传入：手动交卷取请求体（缺省按 0 分并存储 {}），
   * 自动交卷取 record.answers。
   */
  answers?: Record<number, string>;
  /** 是否自动交卷，写入 isAutoSubmitted */
  isAuto?: boolean;
}

/**
 * 交卷统一核心：算分 → 关 session → 更新记录 → 写入错题，同事务提交。
 * 手动交卷（/exams/:id/submit）与自动交卷（autoSubmitService）共用，保证评分结果一致。
 */
export async function submitExamRecord({
  exam,
  record,
  answers,
  isAuto = false,
}: SubmitExamRecordParams): Promise<any> {
  const now = new Date();
  const paperItems = exam?.paper?.items || [];

  let totalScore = 0;
  let wrongItems: any[] = [];
  if (paperItems.length > 0) {
    totalScore = calculateExamScore(paperItems, answers);
    wrongItems = getWrongQuestions(paperItems, answers);
  }

  let totalActiveTime = record.totalActiveTime || 0;
  const lastSession = record.sessions && record.sessions.length > 0 ? record.sessions[0] : null;
  if (lastSession && !lastSession.exitTime) {
    const sessionDuration = Math.floor((now.getTime() - lastSession.enterTime.getTime()) / 1000);
    totalActiveTime += sessionDuration;
  }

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
        isAutoSubmitted: isAuto,
      },
    });

    if (wrongItems.length > 0) {
      const wrongQuestionData = wrongItems.map((item) => ({
        userId: record.userId,
        questionId: item.questionId,
        examId: exam.id,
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

  return updatedRecord;
}
