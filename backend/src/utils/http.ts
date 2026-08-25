import { Context } from 'koa';
import { badRequest, notFound, error } from './response';
import { ServiceError } from './errors';

export function getIdParam(ctx: Context, name: string = 'id'): number {
  return Number(ctx.params[name]);
}

export function getCurrentUserId(ctx: Context): number {
  return ctx.state.user.id;
}

export function requireFields(ctx: Context, body: any, fields: string[]): boolean {
  const source = body || {};
  for (const field of fields) {
    const value = source[field];
    if (value === undefined || value === null || value === '') {
      badRequest(ctx, '缺少必填字段');
      return false;
    }
  }
  return true;
}

export function assertAllowed<T extends string>(
  ctx: Context,
  value: unknown,
  allowed: readonly T[],
  message: string,
): value is T {
  if (value === undefined || value === null || value === '') {
    return true;
  }
  if (!allowed.includes(value as T)) {
    badRequest(ctx, message);
    return false;
  }
  return true;
}

export async function findOr404<T>(
  ctx: Context,
  resourceName: string,
  finder: () => Promise<T | null>,
): Promise<T | null> {
  const entity = await finder();
  if (!entity) {
    notFound(ctx, resourceName);
    return null;
  }
  return entity;
}

export async function fetchPaginated<T>(
  count: () => Promise<number>,
  findMany: () => Promise<T[]>,
): Promise<{ list: T[]; total: number }> {
  const [total, list] = await Promise.all([count(), findMany()]);
  return { list, total };
}

export function respondServiceError(ctx: Context, err: unknown): void {
  if (err instanceof ServiceError) {
    error(ctx, err.message, -1, err.statusCode);
    return;
  }
  throw err;
}

export function handleServiceError(ctx: Context, err: unknown, fallbackMessage: string): void {
  if (err instanceof ServiceError) {
    error(ctx, err.message, -1, err.statusCode);
    return;
  }
  const message = err instanceof Error ? err.message : '';
  if (message === '考试不存在') {
    notFound(ctx, '考试');
    return;
  }
  badRequest(ctx, message || fallbackMessage);
}
