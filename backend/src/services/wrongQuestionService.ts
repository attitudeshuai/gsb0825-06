import prisma from '../lib/prisma';
import { getPaginationParams } from '../utils/pagination';

export async function listMyWrongQuestions(userId: number, query: any) {
  const { page, pageSize, skip, take } = getPaginationParams(query);
  const subject = query.subject as string;
  const examId = query.examId ? Number(query.examId) : undefined;
  const startDate = query.startDate as string;
  const endDate = query.endDate as string;

  const where: any = { userId };
  if (subject) where.subject = subject;
  if (examId) where.examId = examId;
  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) where.createdAt.gte = new Date(startDate);
    if (endDate) where.createdAt.lte = new Date(endDate);
  }

  const [total, list] = await Promise.all([
    prisma.wrongQuestion.count({ where }),
    prisma.wrongQuestion.findMany({
      where,
      include: {
        question: {
          select: {
            id: true,
            type: true,
            content: true,
            options: true,
            score: true,
            analysis: true,
            subject: true,
            difficulty: true,
          },
        },
        exam: {
          select: {
            id: true,
            title: true,
          },
        },
      },
      skip,
      take,
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  return { list, total, page, pageSize };
}

export async function getMyWrongQuestionSubjects(userId: number) {
  const subjects = await prisma.wrongQuestion.groupBy({
    by: ['subject'],
    where: { userId },
    _count: { subject: true },
  });

  return subjects.map((item) => ({
    subject: item.subject,
    count: item._count.subject,
  }));
}

export async function getClassWrongQuestionStats(query: any) {
  const { page, pageSize, skip, take } = getPaginationParams(query);
  const subject = query.subject as string;
  const examId = query.examId ? Number(query.examId) : undefined;

  const where: any = {};
  if (subject) where.subject = subject;
  if (examId) where.examId = examId;

  const wrongQuestionStats = await prisma.wrongQuestion.groupBy({
    by: ['questionId'],
    where,
    _count: { questionId: true },
    orderBy: { _count: { questionId: 'desc' } },
    skip,
    take,
  });

  const totalCount = await prisma.wrongQuestion.groupBy({
    by: ['questionId'],
    where,
  }).then((groups) => groups.length);

  const questionIds = wrongQuestionStats.map((item) => item.questionId);
  const questions = await prisma.question.findMany({
    where: { id: { in: questionIds } },
    select: {
      id: true,
      type: true,
      content: true,
      options: true,
      answer: true,
      score: true,
      analysis: true,
      subject: true,
      difficulty: true,
    },
  });

  const questionMap = new Map(questions.map((q) => [q.id, q]));

  const list = wrongQuestionStats.map((stat) => ({
    question: questionMap.get(stat.questionId),
    wrongCount: stat._count.questionId,
  }));

  return { list, total: totalCount, page, pageSize };
}
