import prisma from '../lib/prisma';
import { ExamRankItem, ExamRankingOverview } from '../types';
import { roundToTwo } from './paperService';

export type ExamRankingOverviewStats = Omit<ExamRankingOverview, 'examId' | 'examTitle'>;

export interface ExamRankingComputation {
  rankList: ExamRankItem[];
  overview: ExamRankingOverviewStats;
}

/**
 * 根据已提交的考试记录计算排名列表与总览统计。
 *
 * 排名规则：按分数降序、同分按提交时间升序；同分并列（相同名次），
 * 后续名次按序号跳跃。总览包含平均/最高/最低分、及格率与及格分。
 *
 * 逻辑自 routes/exams.ts 原样迁出，结果与重构前完全一致。
 */
export function computeRankingStats(
  submittedRecords: any[],
  totalScore: number,
): ExamRankingComputation {
  const sorted = [...submittedRecords].sort((a: any, b: any) => {
    const scoreA = a.totalScore ?? 0;
    const scoreB = b.totalScore ?? 0;
    if (scoreB !== scoreA) return scoreB - scoreA;
    const timeA = a.submitTime ? new Date(a.submitTime).getTime() : 0;
    const timeB = b.submitTime ? new Date(b.submitTime).getTime() : 0;
    return timeA - timeB;
  });

  const rankList: ExamRankItem[] = [];
  let prevScore: number | null = null;
  let prevRank = 0;

  for (let i = 0; i < sorted.length; i++) {
    const record = sorted[i];
    const score = record.totalScore ?? 0;
    let rank: number;

    if (prevScore === null || score !== prevScore) {
      rank = i + 1;
      prevRank = rank;
      prevScore = score;
    } else {
      rank = prevRank;
    }

    rankList.push({
      rank,
      userId: record.userId,
      username: record.user?.username || '',
      name: record.user?.name || '',
      totalScore: score,
      submitTime: record.submitTime,
      status: record.status,
    });
  }

  const scores = submittedRecords.map((r: any) => r.totalScore ?? 0).sort((a, b) => a - b);
  const passScore = totalScore * 0.6;
  const passCount = scores.filter((s: number) => s >= passScore).length;

  let avgScore = 0;
  let highestScore = 0;
  let lowestScore = 0;

  if (scores.length > 0) {
    avgScore = scores.reduce((sum: number, s: number) => sum + s, 0) / scores.length;
    highestScore = scores[scores.length - 1];
    lowestScore = scores[0];
  }

  return {
    rankList,
    overview: {
      totalStudents: submittedRecords.length,
      submittedCount: submittedRecords.length,
      avgScore: roundToTwo(avgScore),
      highestScore,
      lowestScore,
      passRate: roundToTwo(submittedRecords.length > 0 ? passCount / submittedRecords.length : 0),
      passScore: roundToTwo(passScore),
    },
  };
}

export interface ExamRankingData {
  exam: {
    id: number;
    title: string;
    paper: { id: number; title: string; totalScore: number; duration: number } | null;
  } | null;
  totalScore: number;
  allRecords: any[];
  submittedRecords: any[];
  ranking: ExamRankingComputation;
}

/**
 * 加载某场考试的排名数据：拉取考试与全部记录、筛出已提交记录并计算排名。
 * 供 ranking 列表接口与 ranking 导出接口共用，避免重复查询与筛选。
 */
export async function loadExamRankingData(examId: number): Promise<ExamRankingData> {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: { paper: { select: { id: true, title: true, totalScore: true, duration: true } } },
  });

  if (!exam) {
    return {
      exam: null,
      totalScore: 100,
      allRecords: [],
      submittedRecords: [],
      ranking: computeRankingStats([], 100),
    };
  }

  const totalScore = exam.paper?.totalScore || 100;

  const allRecords = await prisma.examRecord.findMany({
    where: { examId },
    include: { user: { select: { id: true, username: true, name: true } } },
  });

  const submittedRecords = allRecords.filter(
    (r: any) => r.status === 'SUBMITTED' || r.status === 'GRADED',
  );

  return {
    exam,
    totalScore,
    allRecords,
    submittedRecords,
    ranking: computeRankingStats(submittedRecords, totalScore),
  };
}
