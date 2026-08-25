import { computeRankingStats } from './examStatsService';

function makeRecord(overrides: {
  userId: number;
  totalScore?: number | null;
  submitTime?: string | null;
  status?: string;
  username?: string;
  name?: string;
}) {
  return {
    userId: overrides.userId,
    totalScore: overrides.totalScore,
    submitTime: overrides.submitTime ?? null,
    status: overrides.status ?? 'SUBMITTED',
    user: {
      id: overrides.userId,
      username: overrides.username ?? `user${overrides.userId}`,
      name: overrides.name ?? `学生${overrides.userId}`,
    },
  };
}

describe('examStatsService - computeRankingStats', () => {
  test('按分数降序排名，同分按提交时间早者优先', () => {
    const records = [
      makeRecord({ userId: 1, totalScore: 90, submitTime: '2024-01-01T10:05:00Z' }),
      makeRecord({ userId: 2, totalScore: 90, submitTime: '2024-01-01T10:01:00Z' }),
      makeRecord({ userId: 3, totalScore: 80, submitTime: '2024-01-01T10:02:00Z' }),
      makeRecord({ userId: 4, totalScore: 50, submitTime: '2024-01-01T10:03:00Z' }),
    ];

    const { rankList } = computeRankingStats(records, 100);

    expect(rankList.map((r) => r.userId)).toEqual([2, 1, 3, 4]);
  });

  test('同分同名次，后续名次跳号（1224 规则）', () => {
    const records = [
      makeRecord({ userId: 1, totalScore: 90, submitTime: '2024-01-01T10:05:00Z' }),
      makeRecord({ userId: 2, totalScore: 90, submitTime: '2024-01-01T10:01:00Z' }),
      makeRecord({ userId: 3, totalScore: 80, submitTime: '2024-01-01T10:02:00Z' }),
      makeRecord({ userId: 4, totalScore: 50, submitTime: '2024-01-01T10:03:00Z' }),
    ];

    const { rankList } = computeRankingStats(records, 100);

    expect(rankList.map((r) => r.rank)).toEqual([1, 1, 3, 4]);
  });

  test('totalScore 为 null/undefined 时按 0 分处理', () => {
    const records = [
      makeRecord({ userId: 1, totalScore: null, submitTime: '2024-01-01T10:01:00Z' }),
      makeRecord({ userId: 2, totalScore: 70, submitTime: '2024-01-01T10:02:00Z' }),
    ];

    const { rankList } = computeRankingStats(records, 100);

    expect(rankList.map((r) => [r.userId, r.totalScore])).toEqual([
      [2, 70],
      [1, 0],
    ]);
  });

  test('overview 计算：平均分/最高/最低/及格率/及格分数', () => {
    const records = [
      makeRecord({ userId: 1, totalScore: 90 }),
      makeRecord({ userId: 2, totalScore: 90 }),
      makeRecord({ userId: 3, totalScore: 80 }),
      makeRecord({ userId: 4, totalScore: 50 }),
    ];

    const { overview } = computeRankingStats(records, 100);

    expect(overview).toEqual({
      totalStudents: 4,
      submittedCount: 4,
      avgScore: 77.5,
      highestScore: 90,
      lowestScore: 50,
      passRate: 0.75,
      passScore: 60,
    });
  });

  test('及格线按总分 60% 计算（非百分制）', () => {
    const records = [
      makeRecord({ userId: 1, totalScore: 30 }),
      makeRecord({ userId: 2, totalScore: 29 }),
    ];

    const { overview } = computeRankingStats(records, 50);

    expect(overview.passScore).toBe(30);
    expect(overview.passRate).toBe(0.5);
  });

  test('空记录：排名为空，统计归零', () => {
    const { rankList, overview } = computeRankingStats([], 100);

    expect(rankList).toEqual([]);
    expect(overview).toEqual({
      totalStudents: 0,
      submittedCount: 0,
      avgScore: 0,
      highestScore: 0,
      lowestScore: 0,
      passRate: 0,
      passScore: 60,
    });
  });

  test('rankList 字段组装：用户信息缺失时回退空字符串', () => {
    const records = [
      {
        userId: 7,
        totalScore: 66,
        submitTime: '2024-01-01T10:00:00Z',
        status: 'GRADED',
        user: undefined,
      },
    ];

    const { rankList } = computeRankingStats(records, 100);

    expect(rankList[0]).toEqual({
      rank: 1,
      userId: 7,
      username: '',
      name: '',
      totalScore: 66,
      submitTime: '2024-01-01T10:00:00Z',
      status: 'GRADED',
    });
  });
});
