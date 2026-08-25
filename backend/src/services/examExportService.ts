import { buildCsv, csvDownload, sanitizeFileName, fileDateString, formatDateTime, DownloadFile } from '../utils/csv';
import { fetchExamRanking } from './examStatsService';
import { getExamMonitorList } from './examMonitorService';

export const EXAM_RECORD_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: '未开始',
  IN_PROGRESS: '进行中',
  SUBMITTED: '已提交',
  GRADED: '已批改',
};

function statusLabel(status: string): string {
  return EXAM_RECORD_STATUS_LABELS[status] || status;
}

const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function buildRankingExport(examId: number, format: string): Promise<DownloadFile> {
  const { exam, totalScore, allRecords, submittedRecords, rankList, overview } = await fetchExamRanking(examId);

  const headers = ['排名', '学生姓名', '学号/用户名', '分数', '满分', '提交时间', '状态'];

  const rows = rankList.map((item) => [
    String(item.rank),
    item.name,
    item.username,
    String(item.totalScore),
    String(totalScore),
    formatDateTime(item.submitTime, '-'),
    statusLabel(item.status),
  ]);

  const examTitle = sanitizeFileName(exam.title);
  const dateStr = fileDateString();

  if (format === 'csv') {
    const csvContent = buildCsv(headers, rows);
    return csvDownload(`考试排名_${examTitle}_${dateStr}.csv`, csvContent);
  }

  const XLSX = await import('xlsx');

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

  const wsData = [...summaryRows, headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(wsData);

  ws['!cols'] = [
    { wch: 8 },
    { wch: 12 },
    { wch: 15 },
    { wch: 10 },
    { wch: 10 },
    { wch: 22 },
    { wch: 10 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '排名');

  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  return {
    fileName: `考试排名_${examTitle}_${dateStr}.xlsx`,
    contentType: XLSX_CONTENT_TYPE,
    body: buffer,
  };
}

export async function buildMonitorExport(examId: number): Promise<DownloadFile> {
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
      statusLabel(item.status),
      String(item.enterCount || 0),
      String(item.tabSwitchCount || 0),
      String(item.ipChangeCount || 0),
      formatDateTime(item.startTime, ''),
      formatDateTime(item.submitTime, ''),
      item.totalActiveTimeFormatted,
      String(item.examDuration),
      item.isSuspicious ? '是' : '否',
      item.suspiciousReasons?.join('; ') || '',
      item.isAbnormal ? '是' : '否',
      item.abnormalReasons?.join('; ') || '',
      item.ipAddresses?.join('; ') || '',
    ];
  });

  const csvContent = buildCsv(headers, rows);

  return csvDownload(
    `考试监控报告_${exam.title}_${fileDateString()}.csv`,
    csvContent,
  );
}
