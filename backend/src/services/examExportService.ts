import prisma from '../lib/prisma';
import { notFoundError } from '../utils/errors';
import { sanitizeFileName, formatCnDate, formatCnDateTime } from '../utils/exportFile';
import { computeRankingStats } from './examStatsService';
import { getExamMonitorList } from './examMonitorService';

/** 考试记录状态的中文文案，导出报表统一使用 */
export const EXAM_RECORD_STATUS_TEXT: Record<string, string> = {
  NOT_STARTED: '未开始',
  IN_PROGRESS: '进行中',
  SUBMITTED: '已提交',
  GRADED: '已批改',
};

export type ExportFile =
  | { kind: 'csv'; fileName: string; headers: string[]; rows: string[][] }
  | { kind: 'xlsx'; fileName: string; sheetName: string; aoa: any[][]; cols: Array<{ wch: number }> };

const rankingHeaders = ['排名', '学生姓名', '学号/用户名', '分数', '满分', '提交时间', '状态'];

const rankingCols = [
  { wch: 8 },
  { wch: 12 },
  { wch: 15 },
  { wch: 10 },
  { wch: 10 },
  { wch: 22 },
  { wch: 10 },
];

/** 构建考试排名导出文件（csv 或 xlsx），内容由路由层负责发送 */
export async function buildExamRankingExport(examId: number, format: string): Promise<ExportFile> {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: { paper: { select: { id: true, title: true, totalScore: true, duration: true } } },
  });

  if (!exam) {
    throw notFoundError('考试');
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

  const headers = rankingHeaders;

  const rows = rankList.map((item) => [
    String(item.rank),
    item.name,
    item.username,
    String(item.totalScore),
    String(totalScore),
    item.submitTime ? formatCnDateTime(item.submitTime) : '-',
    EXAM_RECORD_STATUS_TEXT[item.status] || item.status,
  ]);

  const examTitle = sanitizeFileName(exam.title);
  const dateStr = formatCnDate(new Date());

  if (format === 'csv') {
    return {
      kind: 'csv',
      fileName: `考试排名_${examTitle}_${dateStr}.csv`,
      headers,
      rows,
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

  return {
    kind: 'xlsx',
    fileName: `考试排名_${examTitle}_${dateStr}.xlsx`,
    sheetName: '排名',
    aoa: [...summaryRows, headers, ...rows],
    cols: rankingCols,
  };
}

const monitorHeaders = [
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

/** 构建考试监控报告 CSV 导出内容，由路由层负责发送 */
export async function buildMonitorReportExport(examId: number): Promise<{ fileName: string; headers: string[]; rows: string[][] }> {
  const { exam, list } = await getExamMonitorList(examId);

  const rows = list.map((item: any) => {
    return [
      item.name,
      item.username,
      EXAM_RECORD_STATUS_TEXT[item.status] || item.status,
      String(item.enterCount || 0),
      String(item.tabSwitchCount || 0),
      String(item.ipChangeCount || 0),
      item.startTime ? formatCnDateTime(item.startTime) : '',
      item.submitTime ? formatCnDateTime(item.submitTime) : '',
      item.totalActiveTimeFormatted,
      String(item.examDuration),
      item.isSuspicious ? '是' : '否',
      item.suspiciousReasons?.join('; ') || '',
      item.isAbnormal ? '是' : '否',
      item.abnormalReasons?.join('; ') || '',
      item.ipAddresses?.join('; ') || '',
    ];
  });

  const fileName = `考试监控报告_${exam.title}_${formatCnDate(new Date())}.csv`;

  return { fileName, headers: monitorHeaders, rows };
}
