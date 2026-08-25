import prisma from '../lib/prisma';
import { QuestionType, Difficulty } from '../types';
import { notFoundError } from '../utils/errors';

export {
  calculateExamScore,
  isAnswerCorrect,
  getWrongQuestions,
  isObjectiveQuestion,
  buildScoreRanges,
  calculateScoreDistribution,
  calculateQuestionStats,
  calculateDimensionStats,
} from './scoringService';
export type { WrongQuestionItem } from './scoringService';
export { roundToTwo } from '../utils/number';

export interface AutoGenerateParams {
  subject: string;
  questionTypes: QuestionType[];
  totalScore: number;
  difficulty?: Difficulty;
  title?: string;
  duration?: number;
  userId: number;
}

export interface AutoGenerateResult {
  questionId: number;
  score: number;
  sortOrder: number;
}

export interface PaperItemInput {
  questionId: number;
  score: number;
  sortOrder?: number;
}

export interface CreatePaperInput {
  title: string;
  description?: string;
  duration: number;
  items: PaperItemInput[];
}

export interface UpdatePaperInput {
  title?: string;
  description?: string;
  duration?: number;
  items?: PaperItemInput[];
}

export async function listPapers(options: {
  keyword?: string;
  skip: number;
  take: number;
}) {
  const { keyword, skip, take } = options;

  const where: any = {};
  if (keyword) {
    where.title = { contains: keyword };
  }

  const [total, list] = await Promise.all([
    prisma.paper.count({ where }),
    prisma.paper.findMany({
      where,
      include: {
        user: { select: { id: true, name: true } },
        _count: { select: { items: true } },
      },
      skip,
      take,
      orderBy: { id: 'desc' },
    }),
  ]);

  return { list, total };
}

export async function getPaperById(id: number) {
  return prisma.paper.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, name: true } },
      items: {
        include: { question: true },
        orderBy: { sortOrder: 'asc' },
      },
    },
  });
}

function buildPaperItemCreateData(items: PaperItemInput[]) {
  return items.map((item, index) => ({
    questionId: item.questionId,
    sortOrder: item.sortOrder || index + 1,
    score: item.score,
  }));
}

function sumItemsScore(items: PaperItemInput[]): number {
  return items.reduce((sum, item) => sum + (item.score || 0), 0);
}

export async function createPaper(userId: number, input: CreatePaperInput) {
  const { title, description, duration, items } = input;
  const totalScore = sumItemsScore(items);

  return prisma.paper.create({
    data: {
      title,
      description,
      totalScore,
      duration,
      createdBy: userId,
      items: {
        create: buildPaperItemCreateData(items),
      },
    },
    include: { items: true },
  });
}

export async function updatePaper(id: number, input: UpdatePaperInput) {
  const existing = await prisma.paper.findUnique({ where: { id } });
  if (!existing) {
    throw notFoundError('试卷不存在');
  }

  const { title, description, duration, items } = input;

  if (items && items.length > 0) {
    await prisma.paperItem.deleteMany({ where: { paperId: id } });

    const totalScore = sumItemsScore(items);

    return prisma.paper.update({
      where: { id },
      data: {
        title: title || existing.title,
        description: description !== undefined ? description : existing.description,
        duration: duration || existing.duration,
        totalScore,
        items: {
          create: buildPaperItemCreateData(items),
        },
      },
      include: { items: true },
    });
  }

  const data: any = {};
  if (title) data.title = title;
  if (description !== undefined) data.description = description;
  if (duration) data.duration = duration;

  return prisma.paper.update({
    where: { id },
    data,
    include: { items: true },
  });
}

export async function deletePaper(id: number): Promise<void> {
  const existing = await prisma.paper.findUnique({ where: { id } });
  if (!existing) {
    throw notFoundError('试卷不存在');
  }

  await prisma.paper.delete({ where: { id } });
}

export async function generatePaperItems(params: AutoGenerateParams): Promise<{
  items: AutoGenerateResult[];
  actualTotal: number;
}> {
  const { subject, questionTypes, totalScore, difficulty } = params;

  const where: any = { subject };
  if (difficulty) where.difficulty = difficulty;
  if (questionTypes.length > 0) where.type = { in: questionTypes };

  const questions = await prisma.question.findMany({ where });
  if (questions.length === 0) {
    return { items: [], actualTotal: 0 };
  }

  const shuffled = questions.sort(() => Math.random() - 0.5);

  let remainingScore = totalScore;
  const selectedItems: AutoGenerateResult[] = [];
  let sortOrder = 1;

  for (const q of shuffled) {
    if (remainingScore <= 0) break;
    const score = Math.min(q.score, remainingScore);
    selectedItems.push({ questionId: q.id, score, sortOrder });
    remainingScore -= score;
    sortOrder++;
  }

  const actualTotal = selectedItems.reduce((sum, item) => sum + item.score, 0);

  return { items: selectedItems, actualTotal };
}

export async function createAutoGeneratedPaper(params: AutoGenerateParams) {
  const { items, actualTotal } = await generatePaperItems(params);

  if (items.length === 0) {
    return null;
  }

  const title = params.title || `${params.subject}自动生成试卷`;
  const description = `自动生成 - 难度: ${params.difficulty || '混合'} - 总分: ${actualTotal}`;
  const duration = params.duration || Math.ceil(items.length * 2);

  const paper = await prisma.paper.create({
    data: {
      title,
      description,
      totalScore: actualTotal,
      duration,
      createdBy: params.userId,
      items: { create: items },
    },
    include: { items: { include: { question: true }, orderBy: { sortOrder: 'asc' } } },
  });

  return paper;
}

export async function updatePaperWithAutoGenerate(paperId: number, params: Omit<AutoGenerateParams, 'userId' | 'title' | 'duration'>) {
  const existing = await prisma.paper.findUnique({ where: { id: paperId } });
  if (!existing) {
    return null;
  }

  const { items, actualTotal } = await generatePaperItems({
    ...params,
    userId: existing.createdBy,
  });

  if (items.length === 0) {
    return null;
  }

  await prisma.paperItem.deleteMany({ where: { paperId } });
  const paper = await prisma.paper.update({
    where: { id: paperId },
    data: {
      totalScore: actualTotal,
      items: { create: items },
    },
    include: { items: { include: { question: true }, orderBy: { sortOrder: 'asc' } } },
  });

  return paper;
}
