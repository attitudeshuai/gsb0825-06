import { Context } from 'koa';
import { badRequest } from './response';

/**
 * 请求参数校验的通用 helper，用于收敛各路由中重复的
 * 「必填字段判空」「枚举取值校验」样板。
 *
 * 所有函数返回 boolean：true 表示校验通过；false 表示已写入 400 响应，
 * 调用方应据此 return。语义与重构前的内联判断严格一致：
 * - 判空一律采用 !value（数字 0、空串同样视为缺失），保持原有边界；
 * - 可选枚举仅在 value 为 truthy 时才校验（空串/undefined 直接放行）。
 */

/**
 * 必填字段校验：任一字段为 falsy（!value）即返回 400。
 * 等价于原先的 `if (!a || !b || ...) { badRequest(ctx, message); return; }`。
 */
export function requireFields(
  ctx: Context,
  values: unknown[],
  message: string = '缺少必填字段',
): boolean {
  const ok = values.every((v) => !!v);
  if (!ok) {
    badRequest(ctx, message);
  }
  return ok;
}

/**
 * 可选枚举校验：仅当 value 为 truthy 且不在合法集合内时返回 400。
 * 等价于原先的 `if (value && !valid.includes(value)) { badRequest(ctx, message); return; }`。
 */
export function ensureOptionalEnum<T>(
  ctx: Context,
  value: unknown,
  valid: readonly T[],
  message: string,
): boolean {
  if (value && !valid.includes(value as T)) {
    badRequest(ctx, message);
    return false;
  }
  return true;
}

/**
 * 必填枚举校验：value 不在合法集合内时返回 400。
 * 用于 value 已确保存在（如先经 requireFields）的场景，
 * 等价于原先的 `if (!valid.includes(value)) { badRequest(ctx, message); return; }`。
 */
export function ensureEnum<T>(
  ctx: Context,
  value: unknown,
  valid: readonly T[],
  message: string,
): boolean {
  if (!valid.includes(value as T)) {
    badRequest(ctx, message);
    return false;
  }
  return true;
}
