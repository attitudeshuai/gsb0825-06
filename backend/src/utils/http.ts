import { Context } from 'koa';
import { getPaginationParams, buildPaginatedResult } from './pagination';
import { notFound } from './response';

/**
 * 从路由参数中解析数字 id，收敛各路由重复的 Number(ctx.params.x) 写法。
 */
export function parseId(ctx: Context, key: string = 'id'): number {
  return Number(ctx.params[key]);
}

/**
 * 加载实体并在不存在时写入 404。存在则返回实体，不存在则返回 null 并已响应。
 * 收敛 `const x = await find(); if (!x) { notFound(ctx, '资源'); return; }` 样板。
 *
 * 用法：
 *   const exam = await findOrNotFound(ctx, () => prisma.exam.findUnique(...), '考试');
 *   if (!exam) return;
 */
export async function findOrNotFound<T>(
  ctx: Context,
  finder: () => Promise<T | null>,
  resource: string,
): Promise<T | null> {
  const entity = await finder();
  if (!entity) {
    notFound(ctx, resource);
    return null;
  }
  return entity;
}

/**
 * 收敛「解析分页参数 -> 并发 count + findMany -> 组装分页结果」这套到处复制的样板。
 *
 * 调用方通过闭包提供 count/findMany（其中已带好各自的 where/include/orderBy），
 * 由本函数统一注入 skip/take 并返回标准分页结构，返回格式与 buildPaginatedResult 完全一致。
 *
 * 可选的 map 用于在分页后对列表做加工（支持异步），与原先在路由里对
 * findMany 结果做 .map(...) 的行为一致。
 */
export async function listPaginated<T, R = T>(
  ctx: Context,
  model: {
    count: () => Promise<number>;
    findMany: (args: { skip: number; take: number }) => Promise<T[]>;
  },
  map?: (list: T[]) => R[] | Promise<R[]>,
) {
  const { page, pageSize, skip, take } = getPaginationParams(ctx.query);
  const [total, rawList] = await Promise.all([
    model.count(),
    model.findMany({ skip, take }),
  ]);
  const list = map ? await map(rawList) : (rawList as unknown as R[]);
  return buildPaginatedResult(list, total, page, pageSize);
}
