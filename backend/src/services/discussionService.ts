import prisma from '../lib/prisma';
import { QuestionDiscussionItem, QuestionDiscussionLikeStatus } from '../types';
import { badRequestError, notFoundError, forbiddenError } from '../utils/errors';
import { getPaginationParams } from '../utils/pagination';

async function buildDiscussionItem(
  discussion: any,
  userId: number | null
): Promise<QuestionDiscussionItem> {
  const likeCount = await prisma.questionDiscussionLike.count({
    where: { discussionId: discussion.id },
  });

  const replyCount = await prisma.questionDiscussion.count({
    where: { parentId: discussion.id },
  });

  let isLiked = false;
  if (userId) {
    const like = await prisma.questionDiscussionLike.findUnique({
      where: {
        discussionId_userId: {
          discussionId: discussion.id,
          userId,
        },
      },
    });
    isLiked = !!like;
  }

  return {
    id: discussion.id,
    content: discussion.content,
    createdAt: discussion.createdAt,
    updatedAt: discussion.updatedAt,
    questionId: discussion.questionId,
    userId: discussion.userId,
    parentId: discussion.parentId,
    user: {
      id: discussion.user.id,
      name: discussion.user.name,
      role: discussion.user.role,
    },
    likeCount,
    isLiked,
    replyCount,
  };
}

async function buildDiscussionList(
  discussions: any[],
  userId: number | null
): Promise<QuestionDiscussionItem[]> {
  const items: QuestionDiscussionItem[] = [];
  for (const discussion of discussions) {
    items.push(await buildDiscussionItem(discussion, userId));
  }
  return items;
}

export async function listQuestionDiscussions(questionId: number, query: any, userId: number | null) {
  const { page, pageSize, skip, take } = getPaginationParams(query);

  const question = await prisma.question.findUnique({
    where: { id: questionId },
  });

  if (!question) {
    throw notFoundError('题目不存在');
  }

  const where: any = {
    questionId,
    parentId: null,
  };

  const [total, discussions] = await Promise.all([
    prisma.questionDiscussion.count({ where }),
    prisma.questionDiscussion.findMany({
      where,
      include: {
        user: { select: { id: true, name: true, role: true } },
      },
      skip,
      take,
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  const list = await buildDiscussionList(discussions, userId);

  return { list, total, page, pageSize };
}

export async function listReplies(discussionId: number, query: any, userId: number | null) {
  const { page, pageSize, skip, take } = getPaginationParams(query);

  const parentDiscussion = await prisma.questionDiscussion.findUnique({
    where: { id: discussionId },
  });

  if (!parentDiscussion) {
    throw notFoundError('讨论不存在');
  }

  const where: any = {
    parentId: discussionId,
  };

  const [total, discussions] = await Promise.all([
    prisma.questionDiscussion.count({ where }),
    prisma.questionDiscussion.findMany({
      where,
      include: {
        user: { select: { id: true, name: true, role: true } },
      },
      skip,
      take,
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  const list = await buildDiscussionList(discussions, userId);

  return { list, total, page, pageSize };
}

function validateDiscussionContent(content: string | undefined): void {
  if (!content || content.trim().length === 0) {
    throw badRequestError('讨论内容不能为空');
  }

  if (content.trim().length > 2000) {
    throw badRequestError('讨论内容不能超过2000字');
  }
}

export async function createDiscussion(
  userId: number,
  questionId: number,
  input: { content?: string; parentId?: number },
) {
  const { content, parentId } = input;

  validateDiscussionContent(content);

  const question = await prisma.question.findUnique({
    where: { id: questionId },
  });

  if (!question) {
    throw notFoundError('题目不存在');
  }

  if (parentId) {
    const parentDiscussion = await prisma.questionDiscussion.findUnique({
      where: { id: parentId },
    });

    if (!parentDiscussion) {
      throw notFoundError('父讨论不存在');
    }

    if (parentDiscussion.questionId !== questionId) {
      throw badRequestError('父讨论不属于该题目');
    }

    if (parentDiscussion.parentId !== null) {
      throw badRequestError('不支持多级回复');
    }
  }

  const discussion = await prisma.questionDiscussion.create({
    data: {
      content: content!.trim(),
      questionId,
      userId,
      parentId: parentId || null,
    },
    include: {
      user: { select: { id: true, name: true, role: true } },
    },
  });

  return buildDiscussionItem(discussion, userId);
}

async function findOwnedDiscussion(
  userId: number,
  userRole: string,
  discussionId: number,
  permissionMessage: string,
) {
  const existing = await prisma.questionDiscussion.findUnique({
    where: { id: discussionId },
  });

  if (!existing) {
    throw notFoundError('讨论不存在');
  }

  if (existing.userId !== userId && userRole !== 'ADMIN') {
    throw forbiddenError(permissionMessage);
  }

  return existing;
}

export async function updateDiscussion(
  userId: number,
  userRole: string,
  discussionId: number,
  input: { content?: string },
) {
  const { content } = input;

  await findOwnedDiscussion(userId, userRole, discussionId, '没有权限修改该讨论');

  validateDiscussionContent(content);

  const discussion = await prisma.questionDiscussion.update({
    where: { id: discussionId },
    data: {
      content: content!.trim(),
    },
    include: {
      user: { select: { id: true, name: true, role: true } },
    },
  });

  return buildDiscussionItem(discussion, userId);
}

export async function deleteDiscussion(userId: number, userRole: string, discussionId: number): Promise<void> {
  await findOwnedDiscussion(userId, userRole, discussionId, '没有权限删除该讨论');

  await prisma.questionDiscussion.delete({
    where: { id: discussionId },
  });
}

async function getLikeCount(discussionId: number): Promise<number> {
  return prisma.questionDiscussionLike.count({
    where: { discussionId },
  });
}

export async function likeDiscussion(userId: number, discussionId: number): Promise<QuestionDiscussionLikeStatus> {
  const discussion = await prisma.questionDiscussion.findUnique({
    where: { id: discussionId },
  });

  if (!discussion) {
    throw notFoundError('讨论不存在');
  }

  const existingLike = await prisma.questionDiscussionLike.findUnique({
    where: {
      discussionId_userId: {
        discussionId,
        userId,
      },
    },
  });

  if (!existingLike) {
    await prisma.questionDiscussionLike.create({
      data: {
        discussionId,
        userId,
      },
    });
  }

  return {
    isLiked: true,
    likeCount: await getLikeCount(discussionId),
  };
}

export async function unlikeDiscussion(userId: number, discussionId: number): Promise<QuestionDiscussionLikeStatus> {
  const discussion = await prisma.questionDiscussion.findUnique({
    where: { id: discussionId },
  });

  if (!discussion) {
    throw notFoundError('讨论不存在');
  }

  const existingLike = await prisma.questionDiscussionLike.findUnique({
    where: {
      discussionId_userId: {
        discussionId,
        userId,
      },
    },
  });

  if (existingLike) {
    await prisma.questionDiscussionLike.delete({
      where: {
        discussionId_userId: {
          discussionId,
          userId,
        },
      },
    });
  }

  return {
    isLiked: false,
    likeCount: await getLikeCount(discussionId),
  };
}
