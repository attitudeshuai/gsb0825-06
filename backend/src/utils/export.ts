import { Context } from 'koa';

export const EXAM_STATUS_MAP: Record<string, string> = {
  NOT_STARTED: '未开始',
  IN_PROGRESS: '进行中',
  SUBMITTED: '已提交',
  GRADED: '已批改',
};

export function escapeCsvCell(cell: unknown): string {
  return `"${String(cell ?? '').replace(/"/g, '""')}"`;
}

export function buildCsvContent(headers: string[], rows: unknown[][]): string {
  const allRows = [headers, ...rows];
  return allRows
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\n');
}

export function withBom(content: string): string {
  return '\uFEFF' + content;
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_');
}

export function formatDateForExport(date: Date | string | null | undefined): string {
  if (!date) return '-';
  return new Date(date).toLocaleString('zh-CN');
}

export function formatDateForFileName(): string {
  return new Date().toLocaleDateString('zh-CN').replace(/\//g, '-');
}

export function setCsvResponse(ctx: Context, fileName: string, csvContent: string): void {
  ctx.set('Content-Type', 'text/csv; charset=utf-8');
  ctx.set('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
  ctx.body = withBom(csvContent);
}

export interface XlsxSheetConfig {
  name: string;
  data: unknown[][];
  cols?: Array<{ wch: number }>;
}

export async function buildXlsxBuffer(sheets: XlsxSheetConfig[]): Promise<Buffer> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  for (const sheet of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(sheet.data);
    if (sheet.cols) {
      ws['!cols'] = sheet.cols;
    }
    XLSX.utils.book_append_sheet(wb, ws, sheet.name);
  }

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function setXlsxResponse(ctx: Context, fileName: string, buffer: Buffer): void {
  ctx.set(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  ctx.set('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
  ctx.body = buffer;
}
