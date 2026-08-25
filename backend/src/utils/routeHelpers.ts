import { Context } from 'koa';
import { badRequest, notFound } from './response';

export function parseIdParam(ctx: Context, paramName: string = 'id'): number {
  return Number(ctx.params[paramName]);
}

export async function findOrNotFound<T>(
  ctx: Context,
  findFn: () => Promise<T | null>,
  resourceName: string
): Promise<T | null> {
  const item = await findFn();
  if (!item) {
    notFound(ctx, resourceName);
    return null;
  }
  return item;
}

type RequiredFields<T, K extends keyof T> = T & {
  [P in K]-?: Exclude<T[P], undefined | null>;
};

export function requireFields<T extends object, K extends keyof T>(
  ctx: Context,
  body: T,
  fields: readonly K[],
  message: string = '缺少必填字段'
): body is RequiredFields<T, K> {
  for (const field of fields) {
    if (!body[field]) {
      badRequest(ctx, message);
      return false;
    }
  }
  return true;
}

export function validateEnumValue<T extends string>(
  ctx: Context,
  value: string | undefined | null,
  validValues: readonly T[],
  fieldLabel: string
): value is T {
  if (value === undefined || value === null || value === '') return true;
  if (!validValues.includes(value as T)) {
    badRequest(ctx, `无效的${fieldLabel}`);
    return false;
  }
  return true;
}

export function parseDateParam(
  ctx: Context,
  value: string | undefined,
  fieldLabel: string
): Date | null {
  if (value === undefined) return null;
  const date = new Date(value);
  if (isNaN(date.getTime())) {
    badRequest(ctx, `无效的${fieldLabel}格式`);
    return null;
  }
  return date;
}

export function getRequestIp(ctx: Context): string {
  return ctx.ip || ctx.request.ip;
}

export function getUserAgent(ctx: Context): string | null {
  return (ctx.headers['user-agent'] as string) || null;
}
