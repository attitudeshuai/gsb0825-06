import prisma from '../lib/prisma';
import {
  buildScoreRanges,
  calculateScoreDistribution,
  calculateQuestionStats,
  calculateDimensionStats,
  roundToTwo,
} from './paperService';
import { ExamRankItem, ExamRankingOverview, StudentExamRankResult } from '../types';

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

export async function getExamRanking(examId: number, page: number, pageSize: number, skip: number, take: number) {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: { paper: { select: { id: true, title: true, totalScore: true, duration: true } } },
  });

  if (!exam) {
    return null;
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

  const total = rankList.length;
  const paginatedList = rankList.slice(skip, skip + take);

  const notSubmittedCount = allRecords.length - submittedRecords.length;

  return {
    exam,
    overview: {
      examId: exam.id,
      examTitle: exam.title,
      ...overview,
      totalStudents: allRecords.length,
      notSubmittedCount,
    },
    list: paginatedList,
    total,
    page,
    pageSize,
  };
}

export async function getStudentRankingInExam(
  examId: number,
  userId: number,
  totalScore: number
): Promise<StudentExamRankResult> {
  const allRecords = await prisma.examRecord.findMany({
    where: {
      examId,
      status: { in: ['SUBMITTED', 'GRADED'] },
    },
    include: { user: { select: { id: true, username: true, name: true } } },
  });

  const { rankList, overview } = computeRankingStats(allRecords, totalScore);

  const myRankItem = rankList.find((r) => r.userId === userId);

  return {
    rank: myRankItem?.rank || 0,
    totalStudents: overview.totalStudents,
    avgScore: overview.avgScore,
    highestScore: overview.highestScore,
  };
}

export async function getExamStatistics(examId: number) {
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
    return null;
  }

  const records = await prisma.examRecord.findMany({
    where: { examId },
    include: { user: { select: { id: true, name: true, username: true } } },
    orderBy: { totalScore: 'desc' },
  });

  const submittedRecords = records.filter(
    (r: any) => r.status === 'SUBMITTED' || r.status === 'GRADED'
  );

  const scores = submittedRecords
    .map((r: any) => r.totalScore ?? 0)
    .sort((a: number, b: number) => a - b);

  const totalStudents = records.length;
  const submittedCount = submittedRecords.length;
  const submittedRate = totalStudents > 0 ? submittedCount / totalStudents : 0;

  const reservationCount = await prisma.examReservation.count({ where: { examId } });

  let avgScore = 0;
  let highestScore = 0;
  let lowestScore = 0;
  let medianScore = 0;
  let standardDeviation = 0;
  const passScore = exam.paper?.totalScore ? exam.paper.totalScore * 0.6 : 60;
  let passCount = 0;

  if (scores.length > 0) {
    avgScore = scores.reduce((sum: number, s: number) => sum + s, 0) / scores.length;
    highestScore = scores[scores.length - 1];
    lowestScore = scores[0];
    passCount = scores.filter((s: number) => s >= passScore).length;

    const mid = Math.floor(scores.length / 2);
    medianScore = scores.length % 2 !== 0
      ? scores[mid]
      : (scores[mid - 1] + scores[mid]) / 2;

    const variance = scores.reduce((sum: number, s: number) => {
      return sum + Math.pow(s - avgScore, 2);
    }, 0) / scores.length;
    standardDeviation = Math.sqrt(variance);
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
      avgScore: roundToTwo(avgScore),
      highestScore,
      lowestScore,
      medianScore: roundToTwo(medianScore),
      passRate: roundToTwo(submittedCount > 0 ? passCount / submittedCount : 0),
      passScore: roundToTwo(passScore),
      standardDeviation: roundToTwo(standardDeviation),
    },
    scoreDistribution,
    questionStats,
    typeStats,
    difficultyStats,
    subjectStats,
  };
}
