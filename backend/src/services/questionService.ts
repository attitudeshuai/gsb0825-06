import prisma from '../lib/prisma';
import { QuestionType, Difficulty, QuestionDiff } from '../types';
import { badRequestError, notFoundError } from '../utils/errors';
import { getPaginationParams } from '../utils/pagination';

export const VALID_QUESTION_TYPES: QuestionType[] = ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_BLANK', 'SHORT_ANSWER'];
export const VALID_DIFFICULTIES: Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];

const DIFF_FIELDS = ['type', 'content', 'options', 'answer', 'score', 'analysis', 'subject', 'difficulty'] as const;

export function computeQuestionDiff(oldObj: any, newObj: any): QuestionDiff[] {
  const diffs: QuestionDiff[] = [];
  for (const field of DIFF_FIELDS) {
    const oldVal = oldObj[field];
    const newVal = newObj[field];
    const oldStr = JSON.stringify(oldVal);
    const newStr = JSON.stringify(newVal);
    if (oldStr !== newStr) {
      diffs.push({ field, oldValue: oldVal, newValue: newVal });
    }
  }
  return diffs;
}

export async function listQuestions(query: any) {
  const { page, pageSize, skip, take } = getPaginationParams(query);
  const type = query.type as string;
  const subject = query.subject as string;
  const difficulty = query.difficulty as string;
  const keyword = query.keyword as string;

  const where: any = {};
  if (type) {
    if (!VALID_QUESTION_TYPES.includes(type as QuestionType)) {
      throw badRequestError('无效的题目类型');
    }
    where.type = type;
  }
  if (subject) where.subject = subject;
  if (difficulty) {
    if (!VALID_DIFFICULTIES.includes(difficulty as Difficulty)) {
      throw badRequestError('无效的难度级别');
    }
    where.difficulty = difficulty;
  }
  if (keyword) {
    where.content = { contains: keyword };
  }

  const [total, list] = await Promise.all([
    prisma.question.count({ where }),
    prisma.question.findMany({
      where,
      include: { user: { select: { id: true, name: true } } },
      skip,
      take,
      orderBy: { id: 'desc' },
    }),
  ]);

  return { list, total, page, pageSize };
}

export async function getQuestionById(id: number) {
  const question = await prisma.question.findUnique({
    where: { id },
    include: { user: { select: { id: true, name: true } } },
  });

  if (!question) {
    throw notFoundError('题目不存在');
  }

  return question;
}

export interface CreateQuestionInput {
  type?: string;
  content?: string;
  options?: string[] | null;
  answer?: string;
  score?: number;
  analysis?: string | null;
  subject?: string;
  difficulty?: string;
}

export async function createQuestion(userId: number, input: CreateQuestionInput) {
  const { type, content, options, answer, score, analysis, subject, difficulty } = input;

  if (!type || !content || !answer || !subject) {
    throw badRequestError('缺少必填字段');
  }

  if (!VALID_QUESTION_TYPES.includes(type as QuestionType)) {
    throw badRequestError('无效的题目类型');
  }

  if (difficulty && !VALID_DIFFICULTIES.includes(difficulty as Difficulty)) {
    throw badRequestError('无效的难度级别');
  }

  if ((type === 'SINGLE_CHOICE' || type === 'MULTIPLE_CHOICE') && (!options || options.length === 0)) {
    throw badRequestError('选择题必须提供选项');
  }

  return prisma.question.create({
    data: {
      type,
      content,
      options: options as any,
      answer,
      score: score || 2,
      analysis: analysis || null,
      subject,
      difficulty: difficulty || 'MEDIUM',
      createdBy: userId,
    },
  });
}

export interface UpdateQuestionInput extends CreateQuestionInput {
  remark?: string;
}

export async function updateQuestion(userId: number, id: number, input: UpdateQuestionInput) {
  const { type, content, options, answer, score, analysis, subject, difficulty, remark } = input;

  const existing = await prisma.question.findUnique({ where: { id } });
  if (!existing) {
    throw notFoundError('题目不存在');
  }

  if (type && !VALID_QUESTION_TYPES.includes(type as QuestionType)) {
    throw badRequestError('无效的题目类型');
  }

  if (difficulty && !VALID_DIFFICULTIES.includes(difficulty as Difficulty)) {
    throw badRequestError('无效的难度级别');
  }

  const data: any = {};
  if (type !== undefined) data.type = type;
  if (content !== undefined) data.content = content;
  if (options !== undefined) data.options = options;
  if (answer !== undefined) data.answer = answer;
  if (score !== undefined) data.score = score;
  if (analysis !== undefined) data.analysis = analysis;
  if (subject !== undefined) data.subject = subject;
  if (difficulty !== undefined) data.difficulty = difficulty;

  const hasChanges = Object.keys(data).length > 0;
  if (!hasChanges) {
    return existing;
  }

  return prisma.$transaction(async (tx) => {
    const lastHistory = await tx.questionHistory.findFirst({
      where: { questionId: id },
      orderBy: { version: 'desc' },
    });
    const nextVersion = lastHistory ? lastHistory.version + 1 : 1;

    await tx.questionHistory.create({
      data: {
        questionId: id,
        type: existing.type,
        content: existing.content,
        options: existing.options as any,
        answer: existing.answer,
        score: existing.score,
        analysis: existing.analysis,
        subject: existing.subject,
        difficulty: existing.difficulty,
        version: nextVersion,
        remark: remark || null,
        modifiedBy: userId,
      },
    });

    return tx.question.update({ where: { id }, data });
  });
}

export async function deleteQuestion(id: number): Promise<void> {
  const existing = await prisma.question.findUnique({ where: { id } });
  if (!existing) {
    throw notFoundError('题目不存在');
  }

  await prisma.question.delete({ where: { id } });
}

export async function listQuestionHistory(id: number) {
  const question = await prisma.question.findUnique({ where: { id } });
  if (!question) {
    throw notFoundError('题目不存在');
  }

  return prisma.questionHistory.findMany({
    where: { questionId: id },
    include: {
      modifier: {
        select: { id: true, name: true },
      },
    },
    orderBy: { version: 'desc' },
  });
}

export async function getQuestionHistoryDetail(id: number, historyId: number) {
  const question = await prisma.question.findUnique({ where: { id } });
  if (!question) {
    throw notFoundError('题目不存在');
  }

  const history = await prisma.questionHistory.findUnique({
    where: { id: historyId },
    include: {
      modifier: {
        select: { id: true, name: true },
      },
    },
  });

  if (!history || history.questionId !== id) {
    throw notFoundError('历史版本不存在');
  }

  const nextHistory = await prisma.questionHistory.findFirst({
    where: {
      questionId: id,
      version: { gt: history.version },
    },
    orderBy: { version: 'asc' },
  });

  const newVersionContent = nextHistory || question;
  const diff = computeQuestionDiff(history, newVersionContent);

  return {
    ...history,
    diff,
  };
}

export async function revertQuestion(userId: number, id: number, historyId: number, remark?: string) {
  const question = await prisma.question.findUnique({ where: { id } });
  if (!question) {
    throw notFoundError('题目不存在');
  }

  const history = await prisma.questionHistory.findUnique({
    where: { id: historyId },
  });

  if (!history || history.questionId !== id) {
    throw notFoundError('历史版本不存在');
  }

  return prisma.$transaction(async (tx) => {
    const lastHistory = await tx.questionHistory.findFirst({
      where: { questionId: id },
      orderBy: { version: 'desc' },
    });
    const nextVersion = lastHistory ? lastHistory.version + 1 : 1;

    await tx.questionHistory.create({
      data: {
        questionId: id,
        type: question.type,
        content: question.content,
        options: question.options as any,
        answer: question.answer,
        score: question.score,
        analysis: question.analysis,
        subject: question.subject,
        difficulty: question.difficulty,
        version: nextVersion,
        remark: remark || `回退到版本 ${history.version}`,
        modifiedBy: userId,
      },
    });

    return tx.question.update({
      where: { id },
      data: {
        type: history.type,
        content: history.content,
        options: history.options as any,
        answer: history.answer,
        score: history.score,
        analysis: history.analysis,
        subject: history.subject,
        difficulty: history.difficulty,
      },
    });
  });
}
