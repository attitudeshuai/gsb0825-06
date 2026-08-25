import { Context } from 'koa';
import { badRequest, notFound } from './response';

/** 读取路径参数并转为数字，如 getIdParam(ctx) / getIdParam(ctx, 'examId') */
export function getIdParam(ctx: Context, name: string = 'id'): number {
  return Number(ctx.params[name]);
}

/** 提取客户端 IP 与 User-Agent，用于监控日志记录 */
export function getClientInfo(ctx: Context): { ipAddress: string | null; userAgent: string | null } {
  return {
    ipAddress: ctx.ip || ctx.request.ip,
    userAgent: ctx.headers['user-agent'] || null,
  };
}

/**
 * 必填字段校验（falsy 视为缺失）。
 * 校验失败时响应 400 并返回 false，调用方直接 return。
 */
export function requireFields(
  ctx: Context,
  body: Record<string, any>,
  fields: string[],
  message: string = '缺少必填字段',
): boolean {
  const missing = fields.some((field) => !body[field]);
  if (missing) {
    badRequest(ctx, message);
    return false;
  }
  return true;
}

/**
 * 枚举值校验，空值跳过。
 * 校验失败时响应 400 并返回 false，调用方直接 return。
 */
export function validateEnum<T>(
  ctx: Context,
  value: unknown,
  allowed: readonly T[],
  message: string,
): boolean {
  if (value && !(allowed as readonly unknown[]).includes(value)) {
    badRequest(ctx, message);
    return false;
  }
  return true;
}

/**
 * 按条件查找记录，不存在时响应 404 并返回 null，调用方直接 return。
 * 用法：const paper = await findOr404(ctx, prisma.paper, { where: { id } }, '试卷');
 *       if (!paper) return;
 */
export async function findOr404<T = any>(
  ctx: Context,
  model: { findUnique: (args: any) => Promise<any> },
  options: any,
  resourceName: string,
): Promise<T | null> {
  const record = await model.findUnique(options);
  if (!record) {
    notFound(ctx, resourceName);
    return null;
  }
  return record;
}
