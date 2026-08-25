import { EXAM_RECORD_STATUS_LABELS } from '../constants/exam';
import { ExportRow, sanitizeFileName, exportDateString } from '../utils/export';
import { ExamRankItem } from '../types';
import { ExamRankingOverviewStats } from './examRankingService';

/**
 * 考试排名 / 监控报告的导出内容构建。
 *
 * 只负责表头、数据行与文件名等「导出内容」的组装（纯函数），
 * 具体的 CSV/Excel 序列化与下载响应由 utils/export 承担。
 * 表头顺序、汇总信息、列宽、文件名格式均与重构前保持一致。
 */

const RANKING_HEADERS = ['排名', '学生姓名', '学号/用户名', '分数', '满分', '提交时间', '状态'];

const RANKING_COLUMN_WIDTHS = [8, 12, 15, 10, 10, 22, 10];

export interface RankingExportInput {
  examTitle: string;
  totalScore: number;
  rankList: ExamRankItem[];
  overview: ExamRankingOverviewStats;
  submittedCount: number;
  participantCount: number;
}

export interface RankingCsvExport {
  rows: ExportRow[];
  fileName: string;
}

export interface RankingXlsxExport {
  rows: ExportRow[];
  fileName: string;
  sheetName: string;
  columnWidths: number[];
}

function buildRankingRows(rankList: ExamRankItem[], totalScore: number): ExportRow[] {
  return rankList.map((item) => [
    String(item.rank),
    item.name,
    item.username,
    String(item.totalScore),
    String(totalScore),
    item.submitTime ? new Date(item.submitTime).toLocaleString('zh-CN') : '-',
    EXAM_RECORD_STATUS_LABELS[item.status] || item.status,
  ]);
}

/**
 * 构建排名 CSV 导出（表头 + 数据行）。
 */
export function buildRankingCsvExport(input: RankingExportInput): RankingCsvExport {
  const rows = buildRankingRows(input.rankList, input.totalScore);
  const fileName = `考试排名_${sanitizeFileName(input.examTitle)}_${exportDateString()}.csv`;
  return {
    rows: [RANKING_HEADERS, ...rows],
    fileName,
  };
}

/**
 * 构建排名 xlsx 导出（汇总行 + 空行 + 表头 + 数据行）。
 */
export function buildRankingXlsxExport(input: RankingExportInput): RankingXlsxExport {
  const { overview } = input;
  const summaryRows: ExportRow[] = [
    ['考试名称', input.examTitle],
    ['总分', String(input.totalScore)],
    ['参考人数', String(input.participantCount)],
    ['已提交人数', String(input.submittedCount)],
    ['平均分', String(overview.avgScore)],
    ['最高分', String(overview.highestScore)],
    ['最低分', String(overview.lowestScore)],
    ['及格率', `${(overview.passRate * 100).toFixed(2)}%`],
    ['及格分数', String(overview.passScore)],
    [],
  ];

  const rows = buildRankingRows(input.rankList, input.totalScore);
  const fileName = `考试排名_${sanitizeFileName(input.examTitle)}_${exportDateString()}.xlsx`;

  return {
    rows: [...summaryRows, RANKING_HEADERS, ...rows],
    fileName,
    sheetName: '排名',
    columnWidths: RANKING_COLUMN_WIDTHS,
  };
}

const MONITOR_HEADERS = [
  '学生姓名',
  '学号/用户名',
  '考试状态',
  '进入次数',
  '切屏次数',
  'IP变化次数',
  '开始答题时间',
  '提交时间',
  '累计答题用时',
  '考试规定时长(分钟)',
  '是否可疑',
  '可疑原因',
  '是否异常',
  '异常原因',
  '使用的IP地址',
];

export interface MonitorCsvExport {
  rows: ExportRow[];
  fileName: string;
}

/**
 * 构建考试监控报告 CSV 导出（表头 + 数据行）。list 为监控明细列表。
 * 文件名不做非法字符替换，与重构前保持一致。
 */
export function buildMonitorCsvExport(examTitle: string, list: any[]): MonitorCsvExport {
  const rows: ExportRow[] = list.map((item: any) => [
    item.name,
    item.username,
    EXAM_RECORD_STATUS_LABELS[item.status] || item.status,
    String(item.enterCount || 0),
    String(item.tabSwitchCount || 0),
    String(item.ipChangeCount || 0),
    item.startTime ? new Date(item.startTime).toLocaleString('zh-CN') : '',
    item.submitTime ? new Date(item.submitTime).toLocaleString('zh-CN') : '',
    item.totalActiveTimeFormatted,
    String(item.examDuration),
    item.isSuspicious ? '是' : '否',
    item.suspiciousReasons?.join('; ') || '',
    item.isAbnormal ? '是' : '否',
    item.abnormalReasons?.join('; ') || '',
    item.ipAddresses?.join('; ') || '',
  ]);

  const fileName = `考试监控报告_${examTitle}_${exportDateString()}.csv`;

  return {
    rows: [MONITOR_HEADERS, ...rows],
    fileName,
  };
}
