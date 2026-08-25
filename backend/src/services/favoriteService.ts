import prisma from '../lib/prisma';
import { badRequestError, notFoundError } from '../utils/errors';
import { getPaginationParams } from '../utils/pagination';

async function findUserTagOrThrow(userId: number, tagId: number) {
  const tag = await prisma.questionTag.findUnique({
    where: { id: tagId },
  });

  if (!tag || tag.userId !== userId) {
    throw notFoundError('标签不存在');
  }

  return tag;
}

async function findFavoriteOrThrow(userId: number, questionId: number) {
  const favorite = await prisma.favoriteQuestion.findUnique({
    where: {
      userId_questionId: {
        userId,
        questionId,
      },
    },
  });

  if (!favorite) {
    throw notFoundError('收藏记录不存在');
  }

  return favorite;
}

export async function listTags(userId: number) {
  const tags = await prisma.questionTag.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
  });

  return Promise.all(
    tags.map(async (tag) => {
      const count = await prisma.favoriteQuestionTag.count({
        where: { tagId: tag.id },
      });
      return {
        id: tag.id,
        name: tag.name,
        color: tag.color,
        count,
        createdAt: tag.createdAt,
      };
    })
  );
}

export async function createTag(userId: number, input: { name?: string; color?: string | null }) {
  const { name, color } = input;

  if (!name || !name.trim()) {
    throw badRequestError('标签名称不能为空');
  }

  const existingTag = await prisma.questionTag.findUnique({
    where: {
      userId_name: {
        userId,
        name: name.trim(),
      },
    },
  });

  if (existingTag) {
    throw badRequestError('标签名称已存在');
  }

  return prisma.questionTag.create({
    data: {
      name: name.trim(),
      color: color || null,
      userId,
    },
  });
}

export async function updateTag(userId: number, tagId: number, input: { name?: string; color?: string | null }) {
  const { name, color } = input;

  const tag = await findUserTagOrThrow(userId, tagId);

  if (name && name.trim() && name.trim() !== tag.name) {
    const existingTag = await prisma.questionTag.findUnique({
      where: {
        userId_name: {
          userId,
          name: name.trim(),
        },
      },
    });

    if (existingTag) {
      throw badRequestError('标签名称已存在');
    }
  }

  return prisma.questionTag.update({
    where: { id: tagId },
    data: {
      name: name ? name.trim() : undefined,
      color: color !== undefined ? color : undefined,
    },
  });
}

export async function deleteTag(userId: number, tagId: number): Promise<void> {
  await findUserTagOrThrow(userId, tagId);
  await prisma.questionTag.delete({
    where: { id: tagId },
  });
}

export async function addFavorite(userId: number, questionId: number) {
  const question = await prisma.question.findUnique({
    where: { id: questionId },
  });

  if (!question) {
    throw notFoundError('题目不存在');
  }

  const existingFavorite = await prisma.favoriteQuestion.findUnique({
    where: {
      userId_questionId: {
        userId,
        questionId,
      },
    },
  });

  if (existingFavorite) {
    return { data: { isFavorited: true, favorite: existingFavorite }, message: '已在收藏夹中' };
  }

  const favorite = await prisma.favoriteQuestion.create({
    data: {
      userId,
      questionId,
    },
  });

  return { data: { isFavorited: true, favorite }, message: undefined };
}

export async function removeFavorite(userId: number, questionId: number) {
  const favorite = await findFavoriteOrThrow(userId, questionId);

  await prisma.favoriteQuestion.delete({
    where: { id: favorite.id },
  });

  return { isFavorited: false };
}

export async function getFavoriteStatus(userId: number, questionId: number) {
  const favorite = await prisma.favoriteQuestion.findUnique({
    where: {
      userId_questionId: {
        userId,
        questionId,
      },
    },
    include: {
      tags: {
        include: {
          tag: {
            select: {
              id: true,
              name: true,
              color: true,
            },
          },
        },
      },
    },
  });

  if (!favorite) {
    return { isFavorited: false, tags: [] };
  }

  const tags = favorite.tags.map((t) => t.tag);

  return { isFavorited: true, tags };
}

export async function listFavorites(userId: number, query: any) {
  const { page, pageSize, skip, take } = getPaginationParams(query);
  const tagId = query.tagId ? Number(query.tagId) : undefined;
  const subject = query.subject as string;
  const keyword = query.keyword as string;

  const where: any = { userId };

  if (subject) {
    where.question = { subject };
  }

  if (keyword) {
    where.question = {
      ...where.question,
      content: { contains: keyword },
    };
  }

  if (tagId) {
    where.tags = {
      some: { tagId },
    };
  }

  const [total, favorites] = await Promise.all([
    prisma.favoriteQuestion.count({
      where,
    }),
    prisma.favoriteQuestion.findMany({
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
        tags: {
          include: {
            tag: {
              select: {
                id: true,
                name: true,
                color: true,
              },
            },
          },
        },
      },
      skip,
      take,
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const list = favorites.map((fav) => ({
    id: fav.id,
    createdAt: fav.createdAt,
    question: fav.question,
    tags: fav.tags.map((t) => t.tag),
  }));

  return { list, total, page, pageSize };
}

export async function attachTagsToFavorite(
  userId: number,
  questionId: number,
  input: { tagIds?: number[]; tagNames?: string[] },
) {
  const { tagIds, tagNames } = input;

  const favorite = await findFavoriteOrThrow(userId, questionId);

  let resolvedTagIds: number[] = [];

  if (tagIds && Array.isArray(tagIds)) {
    resolvedTagIds = tagIds.map(Number);
  }

  if (tagNames && Array.isArray(tagNames) && tagNames.length > 0) {
    for (const name of tagNames) {
      if (!name || !name.trim()) continue;

      let tag = await prisma.questionTag.findUnique({
        where: {
          userId_name: {
            userId,
            name: name.trim(),
          },
        },
      });

      if (!tag) {
        tag = await prisma.questionTag.create({
          data: {
            name: name.trim(),
            userId,
          },
        });
      }

      if (!resolvedTagIds.includes(tag.id)) {
        resolvedTagIds.push(tag.id);
      }
    }
  }

  const existingTags = await prisma.favoriteQuestionTag.findMany({
    where: { favoriteId: favorite.id },
    select: { tagId: true },
  });

  const existingTagIds = existingTags.map((t) => t.tagId);
  const newTagIds = resolvedTagIds.filter((id) => !existingTagIds.includes(id));

  if (newTagIds.length > 0) {
    await prisma.favoriteQuestionTag.createMany({
      data: newTagIds.map((tagId) => ({
        favoriteId: favorite.id,
        tagId,
      })),
      skipDuplicates: true,
    });
  }

  const updatedFavorite = await prisma.favoriteQuestion.findUnique({
    where: { id: favorite.id },
    include: {
      tags: {
        include: {
          tag: {
            select: {
              id: true,
              name: true,
              color: true,
            },
          },
        },
      },
    },
  });

  return {
    tags: updatedFavorite?.tags.map((t) => t.tag) || [],
  };
}

export async function detachTagFromFavorite(userId: number, questionId: number, tagId: number): Promise<void> {
  const favorite = await findFavoriteOrThrow(userId, questionId);

  const favoriteTag = await prisma.favoriteQuestionTag.findUnique({
    where: {
      favoriteId_tagId: {
        favoriteId: favorite.id,
        tagId,
      },
    },
  });

  if (!favoriteTag) {
    throw notFoundError('标签关联不存在');
  }

  await prisma.favoriteQuestionTag.delete({
    where: {
      favoriteId_tagId: {
        favoriteId: favorite.id,
        tagId,
      },
    },
  });
}

export async function listFavoriteSubjects(userId: number) {
  const favorites = await prisma.favoriteQuestion.findMany({
    where: { userId },
    include: {
      question: {
        select: { subject: true },
      },
    },
  });

  const subjectMap = new Map<string, number>();
  for (const fav of favorites) {
    const subject = fav.question.subject;
    subjectMap.set(subject, (subjectMap.get(subject) || 0) + 1);
  }

  return Array.from(subjectMap.entries()).map(([subject, count]) => ({
    subject,
    count,
  }));
}
