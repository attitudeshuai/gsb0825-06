import {
  roundToTwo,
  buildScoreRanges,
  calculateScoreDistribution,
  calculateQuestionStats,
  calculateDimensionStats,
} from './paperService';
import { ExamStatistics } from '../types';

/**
 * 根据考试及其记录计算完整的统计报表（总览指标 + 分布 + 分题/分维度统计）。
 *
 * 计算逻辑自 routes/exams.ts 的 /:id/statistics 处理器原样迁出：
 * 已提交记录用于成绩相关指标，reservationCount 由调用方注入，
 * 返回结构与重构前的响应体完全一致。
 */
export function computeExamStatistics(
  exam: any,
  records: any[],
  reservationCount: number,
): ExamStatistics {
  const submittedRecords = records.filter(
    (r: any) => r.status === 'SUBMITTED' || r.status === 'GRADED',
  );

  const scores = submittedRecords
    .map((r: any) => r.totalScore ?? 0)
    .sort((a: number, b: number) => a - b);

  const totalStudents = records.length;
  const submittedCount = submittedRecords.length;
  const submittedRate = totalStudents > 0 ? submittedCount / totalStudents : 0;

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
    submittedRecords as any[],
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
  } as ExamStatistics;
}
