import { config } from '../config';

export function getPaginationParams(query: any): { page: number; pageSize: number; skip: number; take: number } {
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(config.maxPageSize, Math.max(1, Number(query.pageSize) || config.defaultPageSize));
  const skip = (page - 1) * pageSize;
  const take = pageSize;
  return { page, pageSize, skip, take };
}

export function buildPaginatedResult<T>(
  list: T[],
  total: number,
  page: number,
  pageSize: number,
) {
  return {
    list,
    total,
    page,
    pageSize,
  };
}

export interface PaginateOptions {
  where?: any;
  include?: any;
  select?: any;
  orderBy?: any;
}

/**
 * 分页查询一站式封装：解析分页参数 → count + findMany → 组装分页结果。
 * 用法：const result = await paginate(prisma.question, ctx.query, { where, include, orderBy: { id: 'desc' } });
 * 需要对 list 二次加工时：success(ctx, { ...result, list: mappedList });
 */
export async function paginate(
  model: {
    count: (args?: any) => Promise<number>;
    findMany: (args?: any) => Promise<any>;
  },
  query: any,
  options: PaginateOptions = {},
): Promise<{ list: any[]; total: number; page: number; pageSize: number }> {
  const { page, pageSize, skip, take } = getPaginationParams(query);
  const [total, list] = await Promise.all([
    model.count({ where: options.where }),
    model.findMany({
      where: options.where,
      include: options.include,
      select: options.select,
      orderBy: options.orderBy,
      skip,
      take,
    }),
  ]);
  return buildPaginatedResult(list, total, page, pageSize);
}
