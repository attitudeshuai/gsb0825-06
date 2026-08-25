import prisma from '../lib/prisma';
import { badRequestError, notFoundError } from '../utils/errors';
import { getPaginationParams } from '../utils/pagination';

export async function listNotifications(userId: number, query: any) {
  const { page, pageSize, skip, take } = getPaginationParams(query);
  const isRead = query.isRead as string;
  const type = query.type as string;

  const where: any = { userId };
  if (isRead !== undefined && isRead !== '') {
    where.isRead = isRead === 'true';
  }
  if (type) {
    where.type = type;
  }

  const [total, list] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  return { list, total, page, pageSize };
}

export async function getUnreadNotificationCount(userId: number) {
  const count = await prisma.notification.count({
    where: { userId, isRead: false },
  });
  return { count };
}

async function getOwnedNotification(userId: number, id: number, ownershipMessage: string) {
  const notification = await prisma.notification.findUnique({
    where: { id },
  });

  if (!notification) {
    throw notFoundError('通知不存在');
  }

  if (notification.userId !== userId) {
    throw badRequestError(ownershipMessage);
  }

  return notification;
}

export async function getNotification(userId: number, id: number) {
  return getOwnedNotification(userId, id, '无权查看该通知');
}

export async function markNotificationRead(userId: number, id: number) {
  await getOwnedNotification(userId, id, '无权操作该通知');

  return prisma.notification.update({
    where: { id },
    data: { isRead: true },
  });
}

export async function markAllNotificationsRead(userId: number) {
  const result = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true },
  });

  return { updatedCount: result.count };
}

export async function deleteNotification(userId: number, id: number): Promise<void> {
  await getOwnedNotification(userId, id, '无权删除该通知');
  await prisma.notification.delete({ where: { id } });
}

export async function deleteNotifications(userId: number, query: any) {
  const isRead = query.isRead as string;

  const where: any = { userId };
  if (isRead !== undefined && isRead !== '') {
    where.isRead = isRead === 'true';
  }

  const result = await prisma.notification.deleteMany({ where });

  return { deletedCount: result.count };
}
