import prisma from '../lib/prisma';
import { QuestionDiscussionItem, QuestionDiscussionLikeStatus, UserRole } from '../types';
import { badRequestError, notFoundError, forbiddenError } from '../utils/errors';
import { paginate } from '../utils/pagination';

const discussionUserSelect = {
  user: { select: { id: true, name: true, role: true } },
};

export async function buildDiscussionItem(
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

export async function buildDiscussionList(
  discussions: any[],
  userId: number | null
): Promise<QuestionDiscussionItem[]> {
  const items: QuestionDiscussionItem[] = [];
  for (const discussion of discussions) {
    items.push(await buildDiscussionItem(discussion, userId));
  }
  return items;
}

export async function listDiscussions(questionId: number, userId: number | null, query: any) {
  const question = await prisma.question.findUnique({
    where: { id: questionId },
  });

  if (!question) {
    throw notFoundError('题目');
  }

  const result = await paginate(prisma.questionDiscussion, query, {
    where: { questionId, parentId: null },
    include: discussionUserSelect,
    orderBy: { createdAt: 'asc' },
  });

  const list = await buildDiscussionList(result.list, userId);
  return { ...result, list };
}

export async function listReplies(discussionId: number, userId: number | null, query: any) {
  const parentDiscussion = await prisma.questionDiscussion.findUnique({
    where: { id: discussionId },
  });

  if (!parentDiscussion) {
    throw notFoundError('讨论');
  }

  const result = await paginate(prisma.questionDiscussion, query, {
    where: { parentId: discussionId },
    include: discussionUserSelect,
    orderBy: { createdAt: 'asc' },
  });

  const list = await buildDiscussionList(result.list, userId);
  return { ...result, list };
}

function validateDiscussionContent(content?: string): string {
  if (!content || content.trim().length === 0) {
    throw badRequestError('讨论内容不能为空');
  }

  if (content.trim().length > 2000) {
    throw badRequestError('讨论内容不能超过2000字');
  }

  return content.trim();
}

export async function createDiscussion(
  questionId: number,
  userId: number,
  body: { content?: string; parentId?: number },
) {
  const content = validateDiscussionContent(body.content);
  const parentId = body.parentId;

  const question = await prisma.question.findUnique({
    where: { id: questionId },
  });

  if (!question) {
    throw notFoundError('题目');
  }

  if (parentId) {
    const parentDiscussion = await prisma.questionDiscussion.findUnique({
      where: { id: parentId },
    });

    if (!parentDiscussion) {
      throw notFoundError('父讨论');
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
      content,
      questionId,
      userId,
      parentId: parentId || null,
    },
    include: discussionUserSelect,
  });

  return buildDiscussionItem(discussion, userId);
}

export async function updateDiscussion(
  id: number,
  userId: number,
  userRole: UserRole,
  body: { content?: string },
) {
  const existing = await prisma.questionDiscussion.findUnique({
    where: { id },
  });

  if (!existing) {
    throw notFoundError('讨论');
  }

  if (existing.userId !== userId && userRole !== 'ADMIN') {
    throw forbiddenError('没有权限修改该讨论');
  }

  const content = validateDiscussionContent(body.content);

  const discussion = await prisma.questionDiscussion.update({
    where: { id },
    data: { content },
    include: discussionUserSelect,
  });

  return buildDiscussionItem(discussion, userId);
}

export async function deleteDiscussion(id: number, userId: number, userRole: UserRole) {
  const existing = await prisma.questionDiscussion.findUnique({
    where: { id },
  });

  if (!existing) {
    throw notFoundError('讨论');
  }

  if (existing.userId !== userId && userRole !== 'ADMIN') {
    throw forbiddenError('没有权限删除该讨论');
  }

  await prisma.questionDiscussion.delete({
    where: { id },
  });
}

export async function likeDiscussion(discussionId: number, userId: number): Promise<QuestionDiscussionLikeStatus> {
  const discussion = await prisma.questionDiscussion.findUnique({
    where: { id: discussionId },
  });

  if (!discussion) {
    throw notFoundError('讨论');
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

  const likeCount = await prisma.questionDiscussionLike.count({
    where: { discussionId },
  });

  return { isLiked: true, likeCount };
}

export async function unlikeDiscussion(discussionId: number, userId: number): Promise<QuestionDiscussionLikeStatus> {
  const discussion = await prisma.questionDiscussion.findUnique({
    where: { id: discussionId },
  });

  if (!discussion) {
    throw notFoundError('讨论');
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

  const likeCount = await prisma.questionDiscussionLike.count({
    where: { discussionId },
  });

  return { isLiked: false, likeCount };
}
