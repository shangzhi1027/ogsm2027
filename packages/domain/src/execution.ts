import type {
  Battle,
  CampaignModel,
  CampaignSnapshot,
  Goal,
  GoalExecutionRecord,
  Handoff,
  Task,
  TaskExecStatus,
  TaskExecutionRecord,
} from './types';
import { DELIVERED_STATUSES, MEASURE_JUDGE, TASK_STATUS } from './types';
import { dayDiff, isoToday, num, unitText } from './utils';
import { flatten, orderedBattles } from './tree';
import { ensureRelease } from './release';

export interface ExecTaskRow {
  task: Task;
  code: string;
  depth: number;
  sCode: string;
  battleId?: string;
}

export interface ExecGroup {
  goal: Goal;
  code: string;
  battles: ExecBattleNode[];
}

export interface ExecLowerNode {
  handoff: Handoff;
  groups: ExecGroup[];
  loose: ExecBattleNode[];
}

export interface ExecBattleNode {
  battle: Battle;
  code: string;
  tasks: ExecTaskRow[];
  lowers: ExecLowerNode[];
}

export interface ExecScopeGroups {
  groups: ExecGroup[];
  loose: ExecBattleNode[];
}

export interface ExecBattleEntry {
  node: ExecBattleNode;
  group: ExecGroup | null;
  trail: ExecBattleNode[];
  org: Handoff | null;
}

export interface ExecIndex {
  snap: CampaignSnapshot;
  top: ExecScopeGroups;
  nodes: Map<string, ExecBattleEntry>;
  all: ExecTaskRow[];
}

export function refDate(model: CampaignModel): string {
  return model.execution?.reviewDate || isoToday();
}

export function lowerNodes(lower: ExecLowerNode): ExecBattleNode[] {
  return [...lower.groups.flatMap((g) => g.battles), ...lower.loose];
}

export function execBranches(
  battles: Battle[],
  goals: Goal[],
  prefix: string,
  offset: number,
  all: ExecTaskRow[],
): ExecBattleNode[] {
  return orderedBattles(battles, goals).map((battle, index) => {
    const code = prefix ? `${prefix}.${offset + index + 1}` : `S${index + 1}`;
    const tasks: ExecTaskRow[] = [];
    const walk = (list: Task[], parent: string, depth: number) => {
      list.forEach((task, i) => {
        const taskCode = parent ? `${parent}.${i + 1}` : `T${i + 1}`;
        const row: ExecTaskRow = { task, code: taskCode, depth, sCode: code, battleId: battle.id };
        tasks.push(row);
        all.push(row);
        walk(task.subtasks || [], taskCode, depth + 1);
      });
    };
    walk(battle.tasks || [], '', 0);

    let childOffset = 0;
    const lowers: ExecLowerNode[] = (battle.handoffs || []).map((handoff) => {
      const children = handoff.battles || [];
      const node: ExecLowerNode = {
        handoff,
        ...execGroups(children, handoff.goals || [], code, childOffset, all),
      };
      childOffset += children.length;
      return node;
    });

    return { battle, code, tasks, lowers };
  });
}

export function execGroups(
  battles: Battle[],
  goals: Goal[],
  prefix: string,
  offset: number,
  all: ExecTaskRow[],
): ExecScopeGroups {
  const nodes = execBranches(battles, goals, prefix, offset, all);
  return {
    groups: goals.map((goal, index) => ({
      goal,
      code: `G${index + 1}`,
      battles: nodes.filter((node) => node.battle.goalId === goal.id),
    })),
    loose: nodes.filter((node) => !goals.some((goal) => goal.id === node.battle.goalId)),
  };
}

export function execIndexOf(model: CampaignModel): ExecIndex | null {
  const snap = model.release?.snapshot;
  if (!snap) return null;
  const all: ExecTaskRow[] = [];
  const top = execGroups(snap.battles, snap.goals, '', 0, all);
  const nodes = new Map<string, ExecBattleEntry>();

  const register = (
    node: ExecBattleNode,
    group: ExecGroup | null,
    trail: ExecBattleNode[],
    org: Handoff | null,
  ) => {
    nodes.set(node.battle.id, { node, group, trail, org });
    node.lowers.forEach((lower) => visit(lower, [...trail, node], lower.handoff));
  };

  const visit = (scope: ExecScopeGroups, trail: ExecBattleNode[], org: Handoff | null) => {
    scope.groups.forEach((group) =>
      group.battles.forEach((node) => register(node, group, trail, org)),
    );
    scope.loose.forEach((node) => register(node, null, trail, org));
  };

  visit(top, [], null);
  return { snap, top, nodes, all };
}

export function rowsOf(node: ExecBattleNode): ExecTaskRow[] {
  return [
    ...node.tasks,
    ...node.lowers.flatMap((lower) => lowerNodes(lower).flatMap(rowsOf)),
  ];
}

export function flatExecEntries(
  nodes: ExecBattleNode[],
  depth = 0,
  org: Handoff | null = null,
): Array<{ node: ExecBattleNode; depth: number; org: Handoff | null }> {
  return nodes.flatMap((node) => [
    { node, depth, org },
    ...node.lowers.flatMap((lower) => flatExecEntries(lowerNodes(lower), depth + 1, lower.handoff)),
  ]);
}

export function taskState(
  model: CampaignModel,
  task: Task,
): { rec: TaskExecutionRecord; status: TaskExecStatus; late: number; lateDone: number } {
  const rec = model.execution?.tasks?.[task.id] || {};
  const status: TaskExecStatus = rec.status && TASK_STATUS[rec.status] ? rec.status : 'todo';
  const ref = refDate(model);
  const late = task.due && !DELIVERED_STATUSES.includes(status) && ref > task.due ? dayDiff(task.due, ref) : 0;
  const lateDone = task.due && rec.doneDate && rec.doneDate > task.due ? dayDiff(task.due, rec.doneDate) : 0;
  return { rec, status, late, lateDone };
}

export function goalProgress(goal: Goal, rec?: GoalExecutionRecord): number | null {
  const base = num(goal.baseline);
  const target = num(goal.target);
  const actual = num(rec?.actual);
  if ([base, target, actual].some(Number.isNaN) || base === target) return null;
  return Math.max(0, Math.min(1, (actual - base) / (target - base)));
}

export function goalPace(
  goal: Goal,
  model: CampaignModel,
  progress: number | null,
): { expected: number; behind: boolean } | null {
  const start = model.release?.history?.[0]?.date || model.release?.date;
  if (progress === null || !start || !goal.deadline) return null;
  const total = dayDiff(start, goal.deadline);
  if (total <= 0) return null;
  const expected = Math.max(0, Math.min(1, dayDiff(start, refDate(model)) / total));
  return { expected, behind: progress < expected - 0.1 };
}

export function goalActualText(goal: Goal, model: CampaignModel): string {
  const rec = model.execution?.goals?.[goal.id] || {};
  const progress = goalProgress(goal, rec);
  if (progress !== null) return `${Math.round(progress * 100)}%`;
  return rec.actual ? unitText(rec.actual, goal.unit) : '待回填';
}

export interface ExecStats {
  total: number;
  delivered: number;
  passed: number;
  failed: number;
  pending: number;
  late: number;
}

export function statsOf(model: CampaignModel, rows: ExecTaskRow[]): ExecStats {
  const s: ExecStats = { total: rows.length, delivered: 0, passed: 0, failed: 0, pending: 0, late: 0 };
  for (const { task } of rows) {
    const { status, late } = taskState(model, task);
    if (DELIVERED_STATUSES.includes(status)) s.delivered += 1;
    if (status === 'passed') s.passed += 1;
    if (status === 'failed') s.failed += 1;
    if (status === 'delivered') s.pending += 1;
    if (late > 0) s.late += 1;
  }
  return s;
}

export interface StrategyProblems extends ExecStats {
  miss: number;
  count: number;
}

export function problemsOf(model: CampaignModel, node: ExecBattleNode): StrategyProblems {
  const s = statsOf(model, rowsOf(node));
  const deep = (lower: ExecLowerNode): ExecBattleNode[] =>
    lowerNodes(lower).flatMap((item) => [item, ...item.lowers.flatMap(deep)]);
  const allNodes = [node, ...node.lowers.flatMap(deep)];
  const miss = allNodes.filter((item) => model.execution?.measures?.[item.battle.id]?.judge === 'miss').length;
  return { ...s, miss, count: s.late + s.failed + miss };
}

export function problemText(p: StrategyProblems): string {
  return [
    p.late && `逾期 ${p.late}`,
    p.failed && `未通过 ${p.failed}`,
    p.miss && `M 未达标 ${p.miss}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function taskBattleId(idx: ExecIndex, taskId: string): string {
  for (const { node } of idx.nodes.values()) {
    if (node.tasks.some(({ task }) => task.id === taskId)) return node.battle.id;
  }
  return '';
}

export interface FeedbackItem {
  key: string;
  kind: 'goal' | 'battle' | 'task';
  target: string;
  code: string;
  title: string;
  anomaly: boolean;
  raised: boolean;
  source: string;
  text: string;
  date?: string;
  chips: Array<[string, 'neutral' | 'blue' | 'green' | 'red' | 'amber']>;
  okWhy: string;
  isTask?: boolean;
  passed?: boolean;
  closed: boolean;
  why: string;
  revised: number;
  revisedText: string;
  note: string;
}

export function computeFeedbackItems(
  model: CampaignModel,
): { items: FeedbackItem[]; seenMutated: boolean } {
  const idx = execIndexOf(model);
  if (!idx) return { items: [], seenMutated: false };
  ensureRelease(model);
  const { snap, top, nodes, all } = idx;
  const exec = model.execution!;
  if (!model.feedbackSeen) model.feedbackSeen = {};
  const seen = model.feedbackSeen;
  const history = model.release!.history || [];

  const goalLabel = new Map<string, string>();
  top.groups.forEach(({ goal, code }) => goalLabel.set(goal.id, code));
  for (const { node } of nodes.values()) {
    node.lowers.forEach((lower) =>
      lower.groups.forEach(({ goal, code }) => goalLabel.set(goal.id, `${lower.handoff.team} · ${code}`)),
    );
  }
  const goals = flatten(snap).goal;
  const raw: Array<Omit<FeedbackItem, 'closed' | 'why' | 'revised' | 'revisedText' | 'note'>> = [];

  for (const [goalId, code] of goalLabel) {
    const goal = goals.get(goalId);
    if (!goal) continue;
    const rec = exec.goals[goalId] || {};
    const progress = goalProgress(goal, rec);
    const pace = goalPace(goal, model, progress);
    const done = progress !== null && progress >= 1;
    const anomaly = Boolean(pace?.behind) && !done;
    const raised = rec.raise === '1';
    raw.push({
      key: `goal:${goalId}`,
      kind: 'goal',
      target: goalId,
      code,
      title: goal.title || '',
      anomaly,
      raised,
      source: anomaly ? 'G 落后进度' : '主动提出',
      text:
        rec.note?.trim() ||
        (pace && progress !== null
          ? `达成 ${Math.round(progress * 100)}%，按时间应达 ${Math.round(pace.expected * 100)}%`
          : '实际值待回填'),
      date: rec.date,
      chips: [
        [
          progress !== null
            ? `达成 ${Math.round(progress * 100)}%`
            : rec.actual
              ? `实际 ${unitText(rec.actual, goal.unit)}`
              : '实际待回填',
          done ? 'green' : 'neutral',
        ],
        ...(pace ? ([[pace.behind ? '落后进度' : '进度正常', pace.behind ? 'red' : 'green']] as Array<[string, 'red' | 'green']>) : []),
      ],
      okWhy: done ? 'G 已达成' : '进度恢复正常',
    });
  }

  for (const { node } of nodes.values()) {
    const battle = node.battle;
    const rec = exec.measures[battle.id] || {};
    const judge = rec.judge ? MEASURE_JUDGE[rec.judge] : undefined;
    const anomaly = rec.judge === 'miss' || rec.judge === 'watch';
    const raised = rec.raise === '1';
    raw.push({
      key: `measure:${battle.id}`,
      kind: 'battle',
      target: battle.id,
      code: node.code,
      title: battle.title,
      anomaly,
      raised,
      source: rec.judge === 'miss' ? 'M 未达标' : rec.judge === 'watch' ? 'M 待观察' : '主动提出',
      text:
        rec.note?.trim() ||
        `${battle.measure || 'M'}：实际 ${rec.actual || '待回填'}（现状 → 目标 ${battle.threshold || '—'}）`,
      date: rec.date,
      chips: [judge ? [`M ${judge[0]}`, judge[1]] : ['M 未判断', 'neutral']],
      okWhy: rec.judge === 'met' ? 'M 达标' : '已不再待观察',
    });
  }

  all.forEach(({ task, code, sCode }) => {
    const rec = exec.tasks[task.id] || {};
    const { status, late } = taskState(model, task);
    const failed = status === 'failed';
    const anomaly = failed || late > 0;
    const raised = rec.raise === '1';
    const [label, tone] = TASK_STATUS[status];
    raw.push({
      key: `task:${task.id}`,
      kind: 'task',
      target: task.id,
      code: `${sCode} › ${code}`,
      title: task.title,
      anomaly,
      raised,
      isTask: true,
      passed: status === 'passed',
      source: failed ? '验收未通过' : late ? '已延期' : '主动提出',
      text:
        (failed && rec.result?.trim()) ||
        rec.evidence?.trim() ||
        (failed
          ? '验收未通过（未填写验收意见）'
          : late
            ? `已过交付时间 ${late} 天，还没有交付`
            : '—'),
      date: failed ? rec.doneDate : task.due,
      chips: [[label, tone], ...(late ? ([[`已延期 ${late} 天`, 'red']] as Array<[string, 'red']>) : [])],
      okWhy: status === 'passed' ? '验收通过' : DELIVERED_STATUSES.includes(status) ? '已交付' : '已解除',
    });
  });

  let seenMutated = false;
  raw.forEach((item) => {
    if (!(item.anomaly || item.raised)) return;
    if (!seen[item.key]?.flag) {
      seen[item.key] = { ...(seen[item.key] || {}), v: model.release!.version, flag: true, src: item.source };
      seenMutated = true;
    } else if (seen[item.key].src !== item.source) {
      seen[item.key].src = item.source;
      seenMutated = true;
    }
  });

  const items: FeedbackItem[] = raw
    .filter((item) => item.anomaly || item.raised || seen[item.key]?.flag)
    .map((item) => {
      const since = seen[item.key]?.v ?? model.release!.version;
      const revised =
        history
          .filter((entry) => entry.version > since && (entry.ids || []).includes(item.target))
          .pop()?.version || 0;
      const active = item.anomaly || item.raised;
      const closed = item.isTask ? Boolean(item.passed) || !active : !active || Boolean(revised);
      const why = !closed
        ? ''
        : item.isTask
          ? item.okWhy
          : revised && active
            ? `解码已修订 v${revised}`
            : item.okWhy;
      const revisedText = revised
        ? `解码已修订 v${revised}${item.isTask && !closed ? ' · 待重新验收' : ''}`
        : '';
      const source = active ? item.source : seen[item.key]?.src || item.source;
      return {
        ...item,
        source,
        closed,
        why,
        revised,
        revisedText,
        note: model.feedback?.[item.key]?.note || '',
      };
    });

  return { items, seenMutated };
}
