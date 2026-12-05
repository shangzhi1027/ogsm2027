import React, { useMemo, useRef, useState } from 'react';
import {
  buildPersonalWorkbench,
  formatDate,
  isFullPrivilegeRole,
  isWorkbenchGapPending,
  isoToday,
  refDate,
  shortName,
  workbenchRoster,
} from '@ogsmt/domain';
import type { WorkbenchTaskItem } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { WORKBENCH_CATEGORIES, WorkbenchProgressOverview } from './WorkbenchProgressOverview';
import type {
  WorkbenchCategory,
  WorkbenchTaskQuickFilter,
} from './WorkbenchProgressOverview';
import { WorkbenchTaskList, workbenchTaskIssue } from './WorkbenchTaskList';
import type { WorkbenchTaskListKind } from './WorkbenchTaskList';
import { GapList, GoalList, StrategyList } from './WorkbenchResponsibilityLists';

type TaskFilter = 'open' | 'urgent' | 'all' | WorkbenchTaskQuickFilter;

const filterLabels: Record<TaskFilter, string> = {
  open: '未完成',
  draft: '解码中',
  todo: '未开始',
  doing: '进行中',
  pending: '待验收',
  passed: '已通过',
  urgent: '逾期／未通过',
  late: '逾期',
  failed: '未通过',
  all: '全部',
};

const quickFilterEmpty: Record<WorkbenchTaskQuickFilter, string> = {
  draft: '暂无解码中的任务。',
  todo: '暂无未开始的任务。',
  doing: '暂无进行中的任务。',
  passed: '暂无验收通过的任务。',
  late: '暂无逾期任务。',
  failed: '暂无验收未通过的任务。',
  pending: '暂无待验收的交付。',
};

function isTaskCategory(category: WorkbenchCategory): category is WorkbenchTaskListKind {
  return category === 'owned' || category === 'collaboration' || category === 'acceptance';
}

// 未完成只算已定稿战役里的任务；解码中的任务单独一组，不混进执行统计
const isOpen = (item: WorkbenchTaskItem) => item.released && item.status !== 'passed';

export function MyWorkbenchPage() {
  const store = useCampaignStore((s) => s.store);
  const backendMode = useCampaignStore((s) => s.backendMode);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const allowPersonPicker = backendMode === 'local' || isFullPrivilegeRole(currentUser?.role);

  // 查看人员：真正的人在前；部门、机构和工具单独一组
  const roster = useMemo(() => {
    if (!allowPersonPicker) return { people: [] as string[], units: [] as string[] };
    const { people, units } = workbenchRoster(store.campaigns);
    const me = shortName(currentUser?.name);
    const withMe = me && !people.includes(me) ? [me, ...people] : people;
    return { people: withMe, units };
  }, [allowPersonPicker, currentUser?.name, store.campaigns]);
  const allMemberNames = useMemo(() => [...roster.people, ...roster.units], [roster]);

  const defaultPerson = backendMode === 'online'
    ? shortName(currentUser?.name)
    : shortName(store.campaigns[store.active]?.campaign.owner) || allMemberNames[0] || '';

  // 查看的人存在全局状态里，网址会带上它，刷新和分享都停在同一个人
  const selectedPerson = useCampaignStore((s) => s.workbenchPerson);
  const setSelectedPerson = useCampaignStore((s) => s.setWorkbenchPerson);
  const [category, setCategory] = useState<WorkbenchCategory>('owned');
  const [filter, setFilter] = useState<TaskFilter>('open');
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);

  const person = allowPersonPicker && allMemberNames.includes(selectedPerson)
    ? selectedPerson
    : defaultPerson;
  const workbench = useMemo(
    () => buildPersonalWorkbench(store.campaigns, person),
    [store.campaigns, person],
  );

  const taskLists = {
    owned: workbench.myTasks,
    collaboration: workbench.myCollaborations,
    acceptance: workbench.myAcceptances,
  };
  const taskCategory = isTaskCategory(category);
  const taskItems = taskCategory ? taskLists[category] : [];
  const releasedItems = taskItems.filter((item) => item.released);
  const urgentItems = taskItems.filter(workbenchTaskIssue);
  const itemsByFilter: Record<TaskFilter, WorkbenchTaskItem[]> = {
    open: taskItems.filter(isOpen),
    draft: taskItems.filter((item) => !item.released),
    todo: releasedItems.filter((item) => item.status === 'todo'),
    doing: releasedItems.filter((item) => item.status === 'doing'),
    urgent: urgentItems,
    late: urgentItems.filter((item) => workbenchTaskIssue(item) === 'late'),
    failed: urgentItems.filter((item) => workbenchTaskIssue(item) === 'failed'),
    pending: releasedItems.filter((item) => item.status === 'delivered'),
    passed: releasedItems.filter((item) => item.status === 'passed'),
    // 全部：执行中的在前，解码中的排在后面
    all: [...releasedItems, ...taskItems.filter((item) => !item.released)],
  };
  const taskFilters: TaskFilter[] = category === 'acceptance'
    ? ['pending', 'urgent', 'late', 'failed']
    : ['open', 'pending', 'urgent', 'late', 'failed'];
  const activeQuickFilter: WorkbenchTaskQuickFilter | undefined = filter === 'open' || filter === 'urgent' || filter === 'all'
    ? undefined
    : filter;
  if (activeQuickFilter && !taskFilters.includes(activeQuickFilter)) taskFilters.push(activeQuickFilter);
  if (itemsByFilter.draft.length && !taskFilters.includes('draft')) taskFilters.push('draft');
  taskFilters.push('all');

  // 逾期天数按各战役的检视日计算；检视日不是今天时要说清楚
  const today = isoToday();
  const reviewNotes = store.campaigns
    .filter((campaign) => campaign.release?.snapshot && refDate(campaign) !== today)
    .map((campaign) => `${campaign.campaign.title} 按 ${formatDate(refDate(campaign))}`);
  const taskEmptyLabel = activeQuickFilter
    ? quickFilterEmpty[activeQuickFilter]
    : taskItems.length > 0 ? '当前筛选下没有任务。' : undefined;

  const responsibilityLists = { goals: workbench.myGoals, strategies: workbench.myBattles, gaps: workbench.myGaps };
  const attentionCounts = {
    goals: workbench.myGoals.filter((item) => item.behind).length,
    strategies: workbench.myBattles.filter((item) => item.released && item.judge === 'miss').length,
    gaps: workbench.myGaps.filter(isWorkbenchGapPending).length,
  };
  const detailFilters: Array<{ value: TaskFilter; label: string; count: number }> = taskCategory
    ? taskFilters.map((value) => ({ value, label: filterLabels[value], count: itemsByFilter[value].length }))
    : [];

  function switchCategory(next: WorkbenchCategory, quickFilter?: WorkbenchTaskQuickFilter) {
    setCategory(next);
    if (quickFilter) setFilter(quickFilter);
    else if (next === 'acceptance') {
      setFilter('pending');
    } else if (next !== category) {
      setFilter(isTaskCategory(next) ? 'open' : 'all');
    }
    const heading = detailHeadingRef.current;
    if (heading && heading.getBoundingClientRect().bottom > window.innerHeight - 80) {
      requestAnimationFrame(() => {
        heading.scrollIntoView({ block: 'start' });
        heading.focus({ preventScroll: true });
      });
    }
  }

  return (
    <div className="view-wrap wb-wrap">
      <header className="exec-view-head">
        <div className="exec-view-title">
          <h1>我的工作台</h1>
          {person && (
            <p className="exec-view-meta">
              <span>{person}</span>
              {reviewNotes.length > 0 && (
                <span className="wb-review-note" title="检视日在执行评价页修改；没有设置时按今天计算">
                  逾期按检视日计算：{reviewNotes.join('；')}
                </span>
              )}
            </p>
          )}
        </div>
        {allowPersonPicker && allMemberNames.length > 0 && (
          <div className="header-actions">
            <label className="wb-person-picker">
              <span>查看人员</span>
              <select value={person} onChange={(event) => setSelectedPerson(event.target.value)}>
                <optgroup label="人员">
                  {roster.people.map((name) => (
                    <option key={name} value={name}>
                      {name}{shortName(currentUser?.name) === name ? '（当前登录）' : ''}
                    </option>
                  ))}
                </optgroup>
                {roster.units.length > 0 && (
                  <optgroup label="部门、机构与工具">
                    {roster.units.map((name) => <option key={name} value={name}>{name}</option>)}
                  </optgroup>
                )}
              </select>
            </label>
          </div>
        )}
      </header>

      <WorkbenchProgressOverview
        workbench={workbench}
        attentionCounts={attentionCounts}
        category={category}
        activeQuickFilter={activeQuickFilter}
        onSelect={switchCategory}
      />

      <section className="wb-detail" id="workbench-detail" aria-labelledby="workbench-detail-title">
        <header className="wb-detail-head">
          <h2 ref={detailHeadingRef} id="workbench-detail-title" tabIndex={-1}>{WORKBENCH_CATEGORIES[category]}</h2>
          {taskCategory && (
            <div className="people-mode-switch wb-filters" role="group" aria-label="任务状态">
              {detailFilters.map(({ value, label, count }) => (
                <button
                  key={value}
                  type="button"
                  className={`button small quiet${filter === value ? ' is-active' : ''}`}
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                >
                  {label} <span>{count}</span>
                </button>
              ))}
            </div>
          )}
        </header>
        {taskCategory && (
          <WorkbenchTaskList
            kind={category}
            items={itemsByFilter[filter]}
            emptyLabel={taskEmptyLabel}
          />
        )}
        {category === 'goals' && <GoalList items={responsibilityLists.goals} />}
        {category === 'strategies' && <StrategyList items={responsibilityLists.strategies} />}
        {category === 'gaps' && <GapList items={responsibilityLists.gaps} />}
      </section>
    </div>
  );
}
