import { Context } from 'koa';
import { error } from './response';

/**
 * 业务错误：携带 HTTP 状态码，由 handleRoute 统一转换为响应。
 * service 层只抛 HttpError，不感知 Koa 上下文。
 */
export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function badRequestError(message: string): HttpError {
  return new HttpError(400, message);
}

export function notFoundError(resource: string = '资源'): HttpError {
  return new HttpError(404, `${resource}不存在`);
}

export function forbiddenError(message: string = '权限不足'): HttpError {
  return new HttpError(403, message);
}

/**
 * 将 service 抛出的错误转换为统一响应。
 * HttpError 按携带的状态码响应；其余异常继续上抛，由全局错误中间件处理为 500。
 */
export function handleServiceError(ctx: Context, err: unknown, fallbackMessage: string = '操作失败'): void {
  if (err instanceof HttpError) {
    error(ctx, err.message || fallbackMessage, -1, err.statusCode);
    return;
  }
  throw err;
}

/**
 * 路由处理器包装：捕获 HttpError 并转为响应。
 * 默认情况下其余异常上抛给全局错误中间件（500）；
 * unexpectedAsBadRequest 为 true 时按 400 响应，用于兼容旧路由 catch-all 转 badRequest 的行为。
 * fallbackMessage 仅在错误消息为空时兜底使用。
 */
export function handleRoute(
  handler: (ctx: Context) => Promise<void>,
  fallbackMessage?: string,
  unexpectedAsBadRequest: boolean = false,
): (ctx: Context) => Promise<void> {
  return async (ctx: Context) => {
    try {
      await handler(ctx);
    } catch (err) {
      if (unexpectedAsBadRequest && !(err instanceof HttpError) && err instanceof Error) {
        error(ctx, err.message || fallbackMessage || '操作失败', -1, 400);
        return;
      }
      handleServiceError(ctx, err, fallbackMessage);
    }
  };
}
