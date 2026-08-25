import { Context } from 'koa';

const CSV_BOM = '\uFEFF';

/** CSV 单元格转义：包裹双引号并将内部双引号翻倍 */
export function escapeCsvCell(cell: unknown): string {
  return `"${String(cell).replace(/"/g, '""')}"`;
}

/** 生成 CSV 文本（不含 BOM） */
export function buildCsvContent(headers: string[], rows: string[][]): string {
  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\n');
}

/** 以附件形式发送 CSV（带 BOM，Excel 打开中文不乱码） */
export function sendCsv(ctx: Context, fileName: string, headers: string[], rows: string[][]): void {
  ctx.set('Content-Type', 'text/csv; charset=utf-8');
  ctx.set('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
  ctx.body = CSV_BOM + buildCsvContent(headers, rows);
}

/** 以附件形式发送 XLSX */
export async function sendXlsx(
  ctx: Context,
  fileName: string,
  sheetName: string,
  aoa: any[][],
  cols?: Array<{ wch: number }>,
): Promise<void> {
  const XLSX = await import('xlsx');

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  if (cols) {
    ws['!cols'] = cols;
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);

  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  ctx.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  ctx.set('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
  ctx.body = buffer;
}

/** 文件名净化：替换 Windows 非法字符 */
export function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_');
}

/** 中文本地化日期时间，如 2024/1/1 08:00:00 */
export function formatCnDateTime(value: Date | string): string {
  return new Date(value).toLocaleString('zh-CN');
}

/** 中文本地化日期，并将 / 替换为 -，如 2024-1-1 */
export function formatCnDate(value: Date | string): string {
  return new Date(value).toLocaleDateString('zh-CN').replace(/\//g, '-');
}
