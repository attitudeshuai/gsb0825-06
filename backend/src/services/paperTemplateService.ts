import prisma from '../lib/prisma';
import { badRequestError, notFoundError, forbiddenError } from '../utils/errors';
import { getPaginationParams } from '../utils/pagination';
import { PaperItemInput } from './paperService';

export interface CreateTemplateInput {
  name?: string;
  description?: string;
  duration?: number;
  items?: PaperItemInput[];
}

export interface UpdateTemplateInput {
  name?: string;
  description?: string;
  duration?: number;
  items?: PaperItemInput[];
}

function buildTemplateItemCreateData(items: PaperItemInput[]) {
  return items.map((item, index) => ({
    questionId: item.questionId,
    sortOrder: item.sortOrder || index + 1,
    score: item.score,
  }));
}

export async function listTemplates(userId: number, query: any) {
  const { page, pageSize, skip, take } = getPaginationParams(query);
  const keyword = query.keyword as string;

  const where: any = {
    createdBy: userId,
  };
  if (keyword) {
    where.name = { contains: keyword };
  }

  const [total, list] = await Promise.all([
    prisma.paperTemplate.count({ where }),
    prisma.paperTemplate.findMany({
      where,
      include: {
        _count: { select: { items: true } },
      },
      skip,
      take,
      orderBy: { id: 'desc' },
    }),
  ]);

  return { list, total, page, pageSize };
}

export async function getTemplateById(id: number) {
  return prisma.paperTemplate.findUnique({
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

export async function getAccessibleTemplate(id: number, user: { id: number; role: string }) {
  const template = await getTemplateById(id);
  if (!template) {
    throw notFoundError('模板不存在');
  }
  if (template.createdBy !== user.id && user.role === 'STUDENT') {
    throw forbiddenError('无权访问此模板');
  }
  return template;
}

export async function createTemplate(userId: number, input: CreateTemplateInput) {
  const { name, description, duration, items } = input;

  if (!name || !duration || !items || !items.length) {
    throw badRequestError('缺少必填字段');
  }

  const totalScore = items.reduce((sum: number, item: any) => sum + (item.score || 0), 0);

  return prisma.paperTemplate.create({
    data: {
      name,
      description,
      totalScore,
      duration,
      createdBy: userId,
      items: {
        create: buildTemplateItemCreateData(items),
      },
    },
    include: { items: true },
  });
}

export async function createTemplateFromPaper(
  userId: number,
  userRole: string,
  paperId: number,
  options: { name?: string; description?: string },
) {
  const paper = await prisma.paper.findUnique({
    where: { id: paperId },
    include: {
      items: {
        orderBy: { sortOrder: 'asc' },
      },
    },
  });

  if (!paper) {
    throw notFoundError('试卷不存在');
  }

  if (paper.createdBy !== userId && userRole !== 'ADMIN') {
    throw forbiddenError('无权将此试卷保存为模板');
  }

  if (!options.name) {
    throw badRequestError('请输入模板名称');
  }

  return prisma.paperTemplate.create({
    data: {
      name: options.name,
      description: options.description || paper.description,
      totalScore: paper.totalScore,
      duration: paper.duration,
      createdBy: userId,
      items: {
        create: paper.items.map((item: any) => ({
          questionId: item.questionId,
          sortOrder: item.sortOrder,
          score: item.score,
        })),
      },
    },
    include: { items: true },
  });
}

export async function updateTemplate(userId: number, id: number, input: UpdateTemplateInput) {
  const { name, description, duration, items } = input;

  const existing = await prisma.paperTemplate.findUnique({ where: { id } });
  if (!existing) {
    throw notFoundError('模板不存在');
  }

  if (existing.createdBy !== userId) {
    throw forbiddenError('无权修改此模板');
  }

  const itemsProvided = items !== undefined;

  if (itemsProvided) {
    await prisma.paperTemplateItem.deleteMany({ where: { templateId: id } });

    const totalScore = Array.isArray(items) && items.length > 0
      ? items.reduce((sum: number, item: any) => sum + (item.score || 0), 0)
      : 0;

    const createData = Array.isArray(items) && items.length > 0
      ? buildTemplateItemCreateData(items)
      : [];

    return prisma.paperTemplate.update({
      where: { id },
      data: {
        name: name || existing.name,
        description: description !== undefined ? description : existing.description,
        duration: duration || existing.duration,
        totalScore,
        items: createData.length > 0
          ? { create: createData }
          : undefined,
      },
      include: { items: true },
    });
  }

  const data: any = {};
  if (name) data.name = name;
  if (description !== undefined) data.description = description;
  if (duration) data.duration = duration;

  return prisma.paperTemplate.update({
    where: { id },
    data,
    include: { items: true },
  });
}

export async function deleteTemplate(userId: number, id: number): Promise<void> {
  const existing = await prisma.paperTemplate.findUnique({ where: { id } });
  if (!existing) {
    throw notFoundError('模板不存在');
  }

  if (existing.createdBy !== userId) {
    throw forbiddenError('无权删除此模板');
  }

  await prisma.paperTemplate.delete({ where: { id } });
}

export async function applyTemplate(
  userId: number,
  id: number,
  options: { title?: string; description?: string },
) {
  const template: any = await prisma.paperTemplate.findUnique({
    where: { id },
    include: {
      items: {
        orderBy: { sortOrder: 'asc' },
      },
    },
  });

  if (!template) {
    throw notFoundError('模板不存在');
  }

  if (!options.title) {
    throw badRequestError('请输入试卷标题');
  }

  const questionIds = template.items.map((item: any) => item.questionId);
  const existingQuestions = await prisma.question.findMany({
    where: { id: { in: questionIds } },
    select: { id: true },
  });
  const existingQuestionIds = new Set(existingQuestions.map((q: any) => q.id));
  const missingQuestionIds = questionIds.filter((qid: number) => !existingQuestionIds.has(qid));

  if (missingQuestionIds.length > 0) {
    throw badRequestError(
      `模板中有 ${missingQuestionIds.length} 道题目已被删除（题目ID：${missingQuestionIds.join(', ')}），无法基于此模板创建试卷，请先更新模板`,
    );
  }

  return prisma.paper.create({
    data: {
      title: options.title,
      description: options.description !== undefined ? options.description : template.description,
      totalScore: template.totalScore,
      duration: template.duration,
      createdBy: userId,
      items: {
        create: template.items.map((item: any) => ({
          questionId: item.questionId,
          sortOrder: item.sortOrder,
          score: item.score,
        })),
      },
    },
    include: { items: true },
  });
}
