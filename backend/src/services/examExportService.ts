import prisma from '../lib/prisma';
import { computeRankingStats } from './examStatsService';
import { getExamMonitorList } from './examMonitorService';
import {
  buildCsvContent,
  buildXlsxBuffer,
  withBom,
  EXAM_STATUS_MAP,
  formatDateForExport,
  formatDateForFileName,
  sanitizeFileName,
} from '../utils/export';

export type ExportFormat = 'csv' | 'xlsx';

export interface ExportResult {
  contentType: string;
  fileName: string;
  content: string | Buffer;
}

export async function exportExamRanking(
  examId: number,
  format: ExportFormat = 'xlsx'
): Promise<ExportResult> {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: { paper: { select: { id: true, title: true, totalScore: true, duration: true } } },
  });

  if (!exam) {
    throw new Error('考试不存在');
  }

  const totalScore = exam.paper?.totalScore || 100;

  const allRecords = await prisma.examRecord.findMany({
    where: { examId },
    include: { user: { select: { id: true, username: true, name: true } } },
  });

  const submittedRecords = allRecords.filter(
    (r: any) => r.status === 'SUBMITTED' || r.status === 'GRADED'
  );

  const { rankList, overview } = computeRankingStats(submittedRecords, totalScore);

  const headers = ['排名', '学生姓名', '学号/用户名', '分数', '满分', '提交时间', '状态'];

  const rows = rankList.map((item) => [
    String(item.rank),
    item.name,
    item.username,
    String(item.totalScore),
    String(totalScore),
    item.submitTime ? formatDateForExport(item.submitTime) : '-',
    EXAM_STATUS_MAP[item.status] || item.status,
  ]);

  const examTitle = sanitizeFileName(exam.title);
  const dateStr = formatDateForFileName();

  if (format === 'csv') {
    const csvContent = withBom(buildCsvContent(headers, rows));
    const fileName = `考试排名_${examTitle}_${dateStr}.csv`;

    return {
      contentType: 'text/csv; charset=utf-8',
      fileName,
      content: csvContent,
    };
  }

  const summaryRows = [
    ['考试名称', exam.title],
    ['总分', String(totalScore)],
    ['参考人数', String(allRecords.length)],
    ['已提交人数', String(submittedRecords.length)],
    ['平均分', String(overview.avgScore)],
    ['最高分', String(overview.highestScore)],
    ['最低分', String(overview.lowestScore)],
    ['及格率', `${(overview.passRate * 100).toFixed(2)}%`],
    ['及格分数', String(overview.passScore)],
    [],
  ];

  const buffer = await buildXlsxBuffer([
    {
      name: '排名',
      data: [...summaryRows, headers, ...rows],
      cols: [
        { wch: 8 },
        { wch: 12 },
        { wch: 15 },
        { wch: 10 },
        { wch: 10 },
        { wch: 22 },
        { wch: 10 },
      ],
    },
  ]);

  const fileName = `考试排名_${examTitle}_${dateStr}.xlsx`;

  return {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    fileName,
    content: buffer,
  };
}

export async function exportMonitorReport(examId: number): Promise<ExportResult> {
  const { exam, list } = await getExamMonitorList(examId);

  const headers = [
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

  const rows = list.map((item: any) => {
    return [
      item.name,
      item.username,
      EXAM_STATUS_MAP[item.status] || item.status,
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
    ];
  });

  const csvContent = withBom(buildCsvContent(headers, rows));

  const examTitle = sanitizeFileName(exam.title);
  const dateStr = formatDateForFileName();
  const fileName = `考试监控报告_${examTitle}_${dateStr}.csv`;

  return {
    contentType: 'text/csv; charset=utf-8',
    fileName,
    content: csvContent,
  };
}
