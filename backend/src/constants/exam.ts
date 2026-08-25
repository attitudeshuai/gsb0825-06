import { ExamStatus } from '../types';

/**
 * 考试状态的合法取值，用于创建/更新时的校验。
 */
export const validExamStatuses: ExamStatus[] = ['DRAFT', 'PUBLISHED', 'ENDED'];

/**
 * 考试记录状态的中文展示名，供排名导出、监控导出等场景复用。
 */
export const EXAM_RECORD_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: '未开始',
  IN_PROGRESS: '进行中',
  SUBMITTED: '已提交',
  GRADED: '已批改',
};
