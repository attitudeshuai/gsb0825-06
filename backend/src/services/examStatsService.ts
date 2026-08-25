import prisma from '../lib/prisma';
import { ExamRankItem, ExamRankingOverview, StudentExamRankResult } from '../types';
import { notFoundError } from '../utils/errors';
import { roundToTwo, mean, median, standardDeviation } from '../utils/number';
import {
  buildScoreRanges,
  calculateScoreDistribution,
  calculateQuestionStats,
  calculateDimensionStats,
} from './scoringService';

export const SUBMITTED_RECORD_STATUSES = ['SUBMITTED', 'GRADED'] as const;

export function isSubmittedRecordStatus(status: string): boolean {
  return status === 'SUBMITTED' || status === 'GRADED';
}

export function computeRankingStats(submittedRecords: any[], totalScore: number): {
  rankList: ExamRankItem[];
  overview: Omit<ExamRankingOverview, 'examId' | 'examTitle'>;
} {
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
    avgScore = mean(scores);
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
  exam: any;
  totalScore: number;
  allRecords: any[];
  submittedRecords: any[];
  rankList: ExamRankItem[];
  overview: Omit<ExamRankingOverview, 'examId' | 'examTitle'>;
}

export async function fetchExamRanking(examId: number): Promise<ExamRankingData> {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: { paper: { select: { id: true, title: true, totalScore: true, duration: true } } },
  });

  if (!exam) {
    throw notFoundError('考试不存在');
  }

  const totalScore = exam.paper?.totalScore || 100;

  const allRecords = await prisma.examRecord.findMany({
    where: { examId },
    include: { user: { select: { id: true, username: true, name: true } } },
  });

  const submittedRecords = allRecords.filter((r: any) => isSubmittedRecordStatus(r.status));

  const { rankList, overview } = computeRankingStats(submittedRecords, totalScore);

  return { exam, totalScore, allRecords, submittedRecords, rankList, overview };
}

export async function getStudentRanking(
  examId: number,
  userId: number,
  totalScore: number,
): Promise<StudentExamRankResult> {
  const submittedRecords = await prisma.examRecord.findMany({
    where: {
      examId,
      status: { in: [...SUBMITTED_RECORD_STATUSES] },
    },
    include: { user: { select: { id: true, username: true, name: true } } },
  });

  const { rankList, overview } = computeRankingStats(submittedRecords as any[], totalScore);

  const myRankItem = rankList.find((r) => r.userId === userId);

  return {
    rank: myRankItem?.rank || 0,
    totalStudents: overview.totalStudents,
    avgScore: overview.avgScore,
    highestScore: overview.highestScore,
  };
}

export async function getExamStatistics(examId: number): Promise<any> {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: {
      paper: {
        include: {
          items: {
            include: { question: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      },
    },
  });

  if (!exam) {
    throw notFoundError('考试不存在');
  }

  const records = await prisma.examRecord.findMany({
    where: { examId },
    include: { user: { select: { id: true, name: true, username: true } } },
    orderBy: { totalScore: 'desc' },
  });

  const submittedRecords = records.filter((r: any) => isSubmittedRecordStatus(r.status));

  const scores = submittedRecords
    .map((r: any) => r.totalScore ?? 0)
    .sort((a: number, b: number) => a - b);

  const totalStudents = records.length;
  const submittedCount = submittedRecords.length;
  const submittedRate = totalStudents > 0 ? submittedCount / totalStudents : 0;

  const reservationCount = await prisma.examReservation.count({ where: { examId } });

  const avgScoreValue = mean(scores);
  let highestScore = 0;
  let lowestScore = 0;
  let medianScore = 0;
  let standardDeviationValue = 0;
  const passScore = exam.paper?.totalScore ? exam.paper.totalScore * 0.6 : 60;
  let passCount = 0;

  if (scores.length > 0) {
    highestScore = scores[scores.length - 1];
    lowestScore = scores[0];
    passCount = scores.filter((s: number) => s >= passScore).length;

    medianScore = median(scores);
    standardDeviationValue = standardDeviation(scores, avgScoreValue);
  }

  const totalScore = exam.paper?.totalScore || 100;
  const scoreRanges = buildScoreRanges(totalScore);
  const scoreDistribution = calculateScoreDistribution(scores, scoreRanges);

  const questionStats = calculateQuestionStats(
    exam.paper?.items || [],
    submittedRecords as any[]
  );

  const typeStats = calculateDimensionStats(questionStats, 'type');
  const difficultyStats = calculateDimensionStats(questionStats, 'difficulty');
  const subjectStats = calculateDimensionStats(questionStats, 'subject');

  return {
    exam: {
      id: exam.id,
      title: exam.title,
      startTime: exam.startTime,
      endTime: exam.endTime,
      status: exam.status,
      paper: {
        id: exam.paper?.id,
        title: exam.paper?.title,
        totalScore: exam.paper?.totalScore,
        duration: exam.paper?.duration,
        totalQuestions: exam.paper?.items?.length || 0,
      },
    },
    overview: {
      totalStudents,
      reservationCount,
      submittedCount,
      submittedRate: roundToTwo(submittedRate),
      avgScore: roundToTwo(avgScoreValue),
      highestScore,
      lowestScore,
      medianScore: roundToTwo(medianScore),
      passRate: roundToTwo(submittedCount > 0 ? passCount / submittedCount : 0),
      passScore: roundToTwo(passScore),
      standardDeviation: roundToTwo(standardDeviationValue),
    },
    scoreDistribution,
    questionStats,
    typeStats,
    difficultyStats,
    subjectStats,
  };
}
