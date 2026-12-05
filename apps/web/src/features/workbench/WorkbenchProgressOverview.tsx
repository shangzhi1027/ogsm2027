import type { PersonalWorkbench, WorkbenchTaskProgress } from '@ogsmt/domain';
import { RingGauge } from '../../components/ui';

export const WORKBENCH_CATEGORIES = {
  owned: '我主导的任务',
  collaboration: '我支持的任务',
  acceptance: '我验收的任务',
  goals: '我出数的指标',
  strategies: '我负责的策略',
  gaps: '我负责的保障',
} as const;

export type WorkbenchCategory = keyof typeof WORKBENCH_CATEGORIES;
type TaskCategory = Extract<WorkbenchCategory, 'owned' | 'collaboration' | 'acceptance'>;
export type WorkbenchTaskQuickFilter = 'draft' | 'todo' | 'doing' | 'pending' | 'passed' | 'failed' | 'late';
export type WorkbenchResponsibilityCategory = 'goals' | 'strategies' | 'gaps';

export const WORKBENCH_RESPONSIBILITY_ALERTS: Record<WorkbenchResponsibilityCategory, string> = {
  goals: '指标进度落后',
  strategies: '策略未达标',
  gaps: '保障待处理',
};

export interface WorkbenchProgressOverviewProps {
  workbench: PersonalWorkbench;
  category: WorkbenchCategory;
  activeQuickFilter?: WorkbenchTaskQuickFilter;
  attentionCounts: Record<WorkbenchResponsibilityCategory, number>;
  onSelect: (category: WorkbenchCategory, filter?: WorkbenchTaskQuickFilter) => void;
}

const progressPercent = (value: number, total: number): string => {
  if (total <= 0 || value <= 0) return '0%';
  return `${Math.min(100, (value / total) * 100).toFixed(1)}%`;
};

const taskCategories: TaskCategory[] = ['owned', 'collaboration', 'acceptance'];

function TaskProgressCard({
  id,
  stats,
  category,
  activeQuickFilter,
  onSelect,
}: {
  id: TaskCategory;
  stats: WorkbenchTaskProgress;
  category: WorkbenchCategory;
  activeQuickFilter?: WorkbenchTaskQuickFilter;
  onSelect: (category: WorkbenchCategory, filter?: WorkbenchTaskQuickFilter) => void;
}) {
  const titleId = `workbench-overview-${id}-title`;
  const metricId = `workbench-overview-${id}-metric`;
  const isAcceptance = id === 'acceptance';
  const metricFilter = isAcceptance ? 'pending' : 'passed';
  const metricLabel = isAcceptance ? '待我验收' : '验收通过';
  // 只统计已定稿战役里的任务；解码中的任务单独说明，不进分母
  const executing = stats.total - stats.draft;
  const metricValue = isAcceptance ? stats.delivered : stats.passed;
  const categoryLabel = WORKBENCH_CATEGORIES[id];
  const isCategorySelected = category === id;
  const isQuickFilterSelected = (filter: WorkbenchTaskQuickFilter) => isCategorySelected && activeQuickFilter === filter;
  const summary = [
    stats.doing && `进行中 ${stats.doing}`,
    stats.todo && `未开始 ${stats.todo}`,
    !isAcceptance && stats.delivered && `待验收 ${stats.delivered}`,
    isAcceptance && stats.passed && `已通过 ${stats.passed}`,
    stats.failed && `未通过 ${stats.failed}`,
  ].filter(Boolean) as string[];

  return (
    <article
      className="wb-overview-card exec-stat wb-progress-card"
      data-selected={isCategorySelected}
    >
      <button
        type="button"
        className="wb-overview-card-hitarea"
        aria-pressed={isCategorySelected}
        aria-controls="workbench-detail"
        aria-labelledby={titleId}
        aria-describedby={metricId}
        onClick={() => onSelect(id)}
      />
      <div className="wb-overview-card-content">
        <span className="wb-progress-head">
          <span id={titleId} className="wb-progress-title">{categoryLabel}</span>
          {executing > 0 && (
            <button
              type="button"
              className={`wb-progress-quick${stats.late > 0 ? ' wb-progress-overdue' : ''}`}
              aria-label={`${categoryLabel}，逾期，${stats.late} 项`}
              aria-pressed={isQuickFilterSelected('late')}
              aria-controls="workbench-detail"
              onClick={() => onSelect(id, 'late')}
            >
              <span>逾期</span>
              <strong>{stats.late}</strong>
            </button>
          )}
        </span>

        {executing > 0 ? (
          <>
            <div className="wb-progress-body">
              <div className="wb-progress-body-main">
                <span className="wb-progress-metric" id={metricId} data-metric={metricFilter}>
                  <span>{metricLabel}</span>
                  <span className="wb-progress-value">{metricValue} / {executing}</span>
                </span>
                <span className="exec-taskbar" aria-hidden="true">
                  <span className="ok" style={{ width: progressPercent(stats.passed, executing) }} />
                  <span className="doing" style={{ width: progressPercent(stats.doing, executing) }} />
                  <span className="wait" style={{ width: progressPercent(stats.delivered, executing) }} />
                  <span className="bad" style={{ width: progressPercent(stats.failed, executing) }} />
                </span>
              </div>
              <RingGauge
                percent={Math.round(((isAcceptance ? stats.delivered : stats.passed) / executing) * 100)}
                label={`${Math.round(((isAcceptance ? stats.delivered : stats.passed) / executing) * 100)}%`}
                tone={stats.late > 0 || stats.failed > 0 ? 'red' : isAcceptance ? 'blue' : 'green'}
                size={46}
                stroke={4.5}
              />
            </div>
            <span className="wb-progress-summary">
              {summary.length ? summary.join(' · ') : '全部完成'}
              {stats.draft > 0 && <em> · 另有解码中 {stats.draft} 项</em>}
            </span>
          </>
        ) : stats.draft > 0 ? (
          <span className="wb-progress-empty" id={metricId}>解码中 {stats.draft} 项，定稿后开始执行</span>
        ) : (
          <span className="wb-progress-empty" id={metricId}>暂无任务</span>
        )}
      </div>
    </article>
  );
}

function ResponsibilityCard({
  id,
  count,
  attentionCount,
  category,
  onSelect,
}: {
  id: WorkbenchResponsibilityCategory;
  count: number;
  attentionCount: number;
  category: WorkbenchCategory;
  onSelect: (category: WorkbenchCategory) => void;
}) {
  const titleId = `workbench-overview-${id}-title`;
  const metricId = `workbench-overview-${id}-metric`;
  const alertLabel = WORKBENCH_RESPONSIBILITY_ALERTS[id];
  const isCategorySelected = category === id;

  return (
    <article
      className="wb-overview-card exec-stat wb-responsibility-card"
      data-selected={isCategorySelected}
    >
      <button
        type="button"
        className="wb-overview-card-hitarea"
        aria-pressed={isCategorySelected}
        aria-controls="workbench-detail"
        aria-labelledby={titleId}
        aria-describedby={metricId}
        onClick={() => onSelect(id)}
      />
      <div className="wb-overview-card-content">
        <span className="wb-progress-head">
          <span id={titleId} className="wb-progress-title">{WORKBENCH_CATEGORIES[id]}</span>
          <span className="wb-progress-counts wb-responsibility-detail" aria-label={`${alertLabel}，${attentionCount} 项`}>
            <span>{alertLabel}</span>
            <strong>{attentionCount}</strong>
          </span>
        </span>
        <span className="wb-progress-metric" id={metricId}>
          <span className="wb-progress-value">{count}</span>
          <span>项</span>
        </span>
      </div>
    </article>
  );
}

export function WorkbenchProgressOverview({
  workbench,
  category,
  activeQuickFilter,
  attentionCounts,
  onSelect,
}: WorkbenchProgressOverviewProps) {
  const taskProgress = workbench.taskProgress;

  return (
    <section className="wb-overview" aria-labelledby="workbench-progress-overview-title">
      <h2 className="exec-block-title" id="workbench-progress-overview-title">任务进展总览</h2>
      <div className="wb-overview-grid wb-task-overview-grid exec-stats">
        {taskCategories.map((id) => (
          <TaskProgressCard
            key={id}
            id={id}
            stats={taskProgress[id]}
            category={category}
            activeQuickFilter={activeQuickFilter}
            onSelect={onSelect}
          />
        ))}
      </div>
      <div className="wb-overview-grid exec-stats">
        <ResponsibilityCard
          id="goals"
          count={workbench.myGoals.length}
          attentionCount={attentionCounts.goals}
          category={category}
          onSelect={onSelect}
        />
        <ResponsibilityCard
          id="strategies"
          count={workbench.myBattles.length}
          attentionCount={attentionCounts.strategies}
          category={category}
          onSelect={onSelect}
        />
        <ResponsibilityCard
          id="gaps"
          count={workbench.myGaps.length}
          attentionCount={attentionCounts.gaps}
          category={category}
          onSelect={onSelect}
        />
      </div>
    </section>
  );
}
