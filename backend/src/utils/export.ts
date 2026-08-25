import { Context } from 'koa';

/**
 * 通用导出能力：收敛此前散落在各路由里的 CSV/Excel 拼装、转义、下载响应头等重复逻辑。
 * 输出结果（BOM、引号转义、Content-Type、文件名编码）与重构前保持一致。
 */

export type ExportCell = string | number;
export type ExportRow = ExportCell[];

/**
 * 将文件名中的非法字符替换为下划线，避免 Content-Disposition 出现问题字符。
 */
export function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_');
}

/**
 * 生成本地化的导出日期串（zh-CN，斜杠替换为连字符），用于拼接文件名。
 */
export function exportDateString(date: Date = new Date()): string {
  return date.toLocaleDateString('zh-CN').replace(/\//g, '-');
}

/**
 * 将二维数组序列化为 CSV 文本：每个单元格用双引号包裹，内部双引号转义为两个。
 */
export function buildCsvContent(rows: ExportRow[]): string {
  return rows
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

/**
 * 以 CSV 文件形式响应下载，自动补充 UTF-8 BOM 以兼容 Excel 打开中文。
 */
export function sendCsv(ctx: Context, rows: ExportRow[], fileName: string): void {
  const bom = '\uFEFF';
  ctx.set('Content-Type', 'text/csv; charset=utf-8');
  ctx.set('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
  ctx.body = bom + buildCsvContent(rows);
}

export interface XlsxSheetOptions {
  /** 工作表名称 */
  sheetName: string;
  /** 列宽配置（对应 XLSX 的 !cols） */
  columnWidths?: number[];
}

/**
 * 以 xlsx 文件形式响应下载。rows 为完整的二维数据（含表头/汇总行）。
 */
export async function sendXlsx(
  ctx: Context,
  rows: ExportRow[],
  fileName: string,
  options: XlsxSheetOptions,
): Promise<void> {
  const XLSX = await import('xlsx');

  const ws = XLSX.utils.aoa_to_sheet(rows);
  if (options.columnWidths) {
    ws['!cols'] = options.columnWidths.map((wch) => ({ wch }));
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, options.sheetName);

  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  ctx.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  ctx.set('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
  ctx.body = buffer;
}
