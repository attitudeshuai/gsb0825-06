import prisma from '../lib/prisma';
import { ExamRankItem, ExamRankingOverview, StudentExamRankResult } from '../types';
import { notFoundError } from '../utils/errors';
import { getPaginationParams, buildPaginatedResult } from '../utils/pagination';
import {
  buildScoreRanges,
  calculateScoreDistribution,
  calculateQuestionStats,
  calculateDimensionStats,
  roundToTwo,
} from './paperService';

const examWithPaperInclude = {
  paper: { select: { id: true, title: true, totalScore: true, duration: true } },
};

const examWithPaperItemsInclude = {
  paper: {
    include: {
      items: {
        include: { question: true },
        orderBy: { sortOrder: 'asc' as const },
      },
    },
  },
};

const recordUserSelect = {
  user: { select: { id: true, username: true, name: true } },
};

/**
 * 排名与概览统计：按分数降序、同分按提交时间升序排定名次（同分同名次），
 * 并计算平均分/最高/最低/及格率。逻辑自原 exams 路由原样迁移，结果保持一致。
 */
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

export async function getExamRecords(examId: number) {
  const exam = await prisma.exam.findUnique({ where: { id: examId } });
  if (!exam) {
    throw notFoundError('考试');
  }

  return prisma.examRecord.findMany({
    where: { examId },
    include: recordUserSelect,
    orderBy: { id: 'asc' },
  });
}

/** 学生查看自己的考试结果（含排名信息，仅已提交/已批改时附带） */
export async function getStudentExamResult(examId: number, userId: number) {
  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { examId, userId } },
  });

  if (!record) {
    throw notFoundError('考试记录');
  }

  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: examWithPaperItemsInclude,
  });

  const result: any = { ...record };
  if (exam && exam.paper) {
    result.paperTitle = exam.paper.title;
    result.totalQuestions = exam.paper.items.length;
    result.totalPossibleScore = exam.paper.totalScore;
    result.paper = {
      id: exam.paper.id,
      title: exam.paper.title,
      totalScore: exam.paper.totalScore,
      duration: exam.paper.duration,
      items: exam.paper.items.map((item: any) => ({
        id: item.id,
        questionId: item.questionId,
        score: item.score,
        sortOrder: item.sortOrder,
        question: item.question,
      })),
    };
  }

  if (record.status === 'SUBMITTED' || record.status === 'GRADED') {
    const allRecords = await prisma.examRecord.findMany({
      where: {
        examId,
        status: { in: ['SUBMITTED', 'GRADED'] },
      },
      include: recordUserSelect,
    });

    const totalScore = exam?.paper?.totalScore || 100;
    const { rankList, overview } = computeRankingStats(allRecords, totalScore);

    const myRankItem = rankList.find((r) => r.userId === userId);
    const ranking: StudentExamRankResult = {
      rank: myRankItem?.rank || 0,
      totalStudents: overview.totalStudents,
      avgScore: overview.avgScore,
      highestScore: overview.highestScore,
    };

    result.ranking = ranking;
  }

  return result;
}

/** 考试排名（管理员/教师），内存分页 */
export async function getExamRanking(examId: number, query: any) {
  const { page, pageSize, skip, take } = getPaginationParams(query);

  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: examWithPaperInclude,
  });

  if (!exam) {
    throw notFoundError('考试');
  }

  const totalScore = exam.paper?.totalScore || 100;

  const allRecords = await prisma.examRecord.findMany({
    where: { examId },
    include: recordUserSelect,
  });

  const submittedRecords = allRecords.filter(
    (r: any) => r.status === 'SUBMITTED' || r.status === 'GRADED'
  );

  const { rankList, overview } = computeRankingStats(submittedRecords, totalScore);

  const total = rankList.length;
  const paginatedList = rankList.slice(skip, skip + take);

  const notSubmittedCount = allRecords.length - submittedRecords.length;

  return {
    overview: {
      examId: exam.id,
      examTitle: exam.title,
      ...overview,
      totalStudents: allRecords.length,
      notSubmittedCount,
    },
    ...buildPaginatedResult(paginatedList, total, page, pageSize),
  };
}

/** 考试统计（管理员/教师）：概览 + 分数段分布 + 题目/题型/难度/科目维度统计 */
export async function getExamStatistics(examId: number) {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: examWithPaperItemsInclude,
  });

  if (!exam) {
    throw notFoundError('考试');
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
