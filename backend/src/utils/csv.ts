import { Context } from 'koa';

export const CSV_BOM = '﻿';

export function escapeCsvCell(cell: unknown): string {
  return `"${String(cell ?? '').replace(/"/g, '""')}"`;
}

export function buildCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\n');
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_');
}

export function fileDateString(): string {
  return new Date().toLocaleDateString('zh-CN').replace(/\//g, '-');
}

export function formatDateTime(
  value: Date | string | null | undefined,
  fallback: string = '',
): string {
  if (!value) return fallback;
  return new Date(value).toLocaleString('zh-CN');
}

export interface DownloadFile {
  fileName: string;
  contentType: string;
  body: string | Buffer;
}

export function sendDownload(ctx: Context, file: DownloadFile): void {
  ctx.set('Content-Type', file.contentType);
  ctx.set('Content-Disposition', `attachment; filename="${encodeURIComponent(file.fileName)}"`);
  ctx.body = file.body;
}

export function csvDownload(fileName: string, csvContent: string): DownloadFile {
  return {
    fileName,
    contentType: 'text/csv; charset=utf-8',
    body: CSV_BOM + csvContent,
  };
}
