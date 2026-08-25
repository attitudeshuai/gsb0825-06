import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma';
import { config } from '../config';
import { UserRole, LoginResponse, UserResponse } from '../types';
import { badRequestError, notFoundError } from '../utils/errors';
import { getPaginationParams } from '../utils/pagination';
import { generateToken } from '../utils/jwt';

export const VALID_USER_ROLES: UserRole[] = ['ADMIN', 'TEACHER', 'STUDENT'];

const USER_PUBLIC_SELECT = {
  id: true,
  username: true,
  role: true,
  name: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function login(username: string, password: string): Promise<LoginResponse> {
  const user = await prisma.user.findUnique({ where: { username } });
  if (!user) {
    throw badRequestError('用户不存在');
  }

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) {
    throw badRequestError('密码错误');
  }

  const token = generateToken({ id: user.id, username: user.username, role: user.role as UserRole });

  const userResponse: UserResponse = {
    id: user.id,
    username: user.username,
    role: user.role,
    name: user.name,
  };

  return {
    token,
    user: userResponse,
  };
}

export async function getUserProfile(userId: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: USER_PUBLIC_SELECT,
  });

  if (!user) {
    throw notFoundError('用户不存在');
  }

  return user;
}

export async function getAuthProfile(userId: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, role: true, name: true, createdAt: true },
  });

  if (!user) {
    throw notFoundError('用户不存在');
  }

  return user;
}

export async function listUsers(query: any) {
  const { page, pageSize, skip, take } = getPaginationParams(query);
  const role = query.role as string;
  const keyword = query.keyword as string;

  const where: any = {};
  if (role) where.role = role;
  if (keyword) {
    where.OR = [
      { username: { contains: keyword } },
      { name: { contains: keyword } },
    ];
  }

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: USER_PUBLIC_SELECT,
      skip,
      take,
      orderBy: { id: 'asc' },
    }),
  ]);

  return { list: users, total, page, pageSize };
}

export async function createUser(input: {
  username?: string;
  password?: string;
  role?: string;
  name?: string;
}) {
  const { username, password, role, name } = input;

  if (!username || !password || !role || !name) {
    throw badRequestError('缺少必填字段');
  }

  if (!VALID_USER_ROLES.includes(role as UserRole)) {
    throw badRequestError('无效的用户角色');
  }

  const existing = await prisma.user.findUnique({ where: { username } });
  if (existing) {
    throw badRequestError('用户名已存在');
  }

  const hashedPassword = await bcrypt.hash(password, config.bcryptSaltRounds);
  return prisma.user.create({
    data: { username, password: hashedPassword, role, name },
    select: { id: true, username: true, role: true, name: true, createdAt: true },
  });
}

export async function updateUser(id: number, input: {
  role?: string;
  name?: string;
  password?: string;
}) {
  const { role, name, password } = input;

  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) {
    throw notFoundError('用户不存在');
  }

  const data: any = {};
  if (role) {
    if (!VALID_USER_ROLES.includes(role as UserRole)) {
      throw badRequestError('无效的用户角色');
    }
    data.role = role;
  }
  if (name) data.name = name;
  if (password) data.password = await bcrypt.hash(password, config.bcryptSaltRounds);

  return prisma.user.update({
    where: { id },
    data,
    select: { id: true, username: true, role: true, name: true, updatedAt: true },
  });
}

export async function deleteUser(id: number): Promise<void> {
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) {
    throw notFoundError('用户不存在');
  }

  await prisma.user.delete({ where: { id } });
}
