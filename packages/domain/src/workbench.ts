import type {
  Battle,
  CampaignModel,
  Gap,
  Goal,
  MeasureJudge,
  ReleaseStatus,
  RoleKey,
  Task,
  TaskExecStatus,
} from './types';
import { issues } from './checks';
import {
  computeFeedbackItems,
  execIndexOf,
  goalPace,
  goalProgress,
  problemsOf,
  problemText,
  refDate,
  rowsOf,
  statsOf,
  taskState,
} from './execution';
import type { ExecStats } from './execution';
import { indexTree } from './tree';
import { dayDiff, shortName } from './utils';

export interface WorkbenchTaskItem {
  campaignIndex: number;
  campaignId: string;
  campaignTitle: string;
  released: boolean;
  battleId: string;
  battleCode: string;
  battleTitle: string;
  task: Task;
  taskCode: string;
  status: TaskExecStatus;
  late: number;
  daysLeft: number | null;
}

export interface WorkbenchTaskProgress {
  total: number;
  draft: number;
  todo: number;
  doing: number;
  delivered: number;
  passed: number;
  failed: number;
  late: number;
}

export interface WorkbenchCollaborationItem extends WorkbenchTaskItem {
  participation: Array<{ role: RoleKey; note: string }>;
}

export interface WorkbenchGapItem {
  campaignIndex: number;
  campaignId: string;
  campaignTitle: string;
  battleId: string;
  battleCode: string;
  battleTitle: string;
  gap: Gap;
}

export interface WorkbenchGoalItem {
  campaignIndex: number;
  campaignId: string;
  campaignTitle: string;
  released: boolean;
  goal: Goal;
  goalCode: string;
  actual: string;
  progress: number | null;
  behind: boolean;
}

export interface WorkbenchBattleItem {
  campaignIndex: number;
  campaignId: string;
  campaignTitle: string;
  released: boolean;
  battle: Battle;
  battleCode: string;
  actual: string;
  judge: MeasureJudge;
  taskStats: ExecStats | null;
}

export interface PersonalWorkbench {
  person: string;
  myTasks: WorkbenchTaskItem[];
  myAcceptances: WorkbenchTaskItem[];
  myCollaborations: WorkbenchCollaborationItem[];
  taskProgress: {
    owned: WorkbenchTaskProgress;
    collaboration: WorkbenchTaskProgress;
    acceptance: WorkbenchTaskProgress;
  };
  myGaps: WorkbenchGapItem[];
  myGoals: WorkbenchGoalItem[];
  myBattles: WorkbenchBattleItem[];
  counts: {
    todoTasks: number;
    lateTasks: number;
    pendingAcceptances: number;
    pendingGaps: number;
  };
}

export function isWorkbenchGapPending({ gap }: WorkbenchGapItem): boolean {
  return gap.agreed !== 'yes' || !gap.taskId;
}

function samePerson(a?: string, b?: string): boolean {
  const sa = shortName(a);
  const sb = shortName(b);
  return Boolean(sa && sb && sa === sb);
}

function taskProgressOf(items: WorkbenchTaskItem[]): WorkbenchTaskProgress {
  const progress: WorkbenchTaskProgress = {
    total: 0,
    draft: 0,
    todo: 0,
    doing: 0,
    delivered: 0,
    passed: 0,
    failed: 0,
    late: 0,
  };

  for (const item of items) {
    progress.total += 1;
    if (!item.released) {
      progress.draft += 1;
      continue;
    }

    progress[item.status] += 1;
    if (item.late > 0) progress.late += 1;
  }

  return progress;
}

export function buildPersonalWorkbench(
  campaigns: CampaignModel[],
  personName: string,
): PersonalWorkbench {
  const person = shortName(personName);
  const myTasks: WorkbenchTaskItem[] = [];
  const myAcceptances: WorkbenchTaskItem[] = [];
  const myCollaborations: WorkbenchCollaborationItem[] = [];
  const myGaps: WorkbenchGapItem[] = [];
  const myGoals: WorkbenchGoalItem[] = [];
  const myBattles: WorkbenchBattleItem[] = [];

  campaigns.forEach((model, campaignIndex) => {
    const campaignId = model.id || `campaign-${campaignIndex}`;
    const campaignTitle = model.campaign.title || '未命名战役';
    const released = Boolean(model.release?.snapshot);
    const baseSnapshot = model.release?.snapshot || model;
    const tree = indexTree(baseSnapshot);
    const liveTree = indexTree(model);
    const execIdx = execIndexOf(model);
    const today = refDate(model);

    // 1. Task ownership, acceptance, and participation
    for (const { task, branch, code } of tree.task.values()) {
      const state = taskState(model, task);
      const daysLeft = task.due ? dayDiff(today, task.due) : null;
      const item: WorkbenchTaskItem = {
        campaignIndex,
        campaignId,
        campaignTitle,
        released,
        battleId: branch.battle.id,
        battleCode: branch.code,
        battleTitle: branch.battle.title,
        task,
        taskCode: code,
        status: state.status,
        late: state.late,
        daysLeft,
      };
      if (samePerson(task.pm, person)) {
        myTasks.push(item);
      }
      if (samePerson(task.acceptor, person)) {
        myAcceptances.push(item);
      }

      const participation: WorkbenchCollaborationItem['participation'] = [];
      (['stakeholders', 'collaborators', 'support'] as RoleKey[]).forEach((role) => {
        const notes: string[] = [];
        for (const entry of task[role] || []) {
          if (!samePerson(entry?.name, person)) continue;
          const note = String(entry?.note ?? '');
          if (!notes.includes(note)) notes.push(note);
        }
        if (notes.length) participation.push({ role, note: notes.join('；') });
      });
      if (participation.length) {
        myCollaborations.push({ ...item, participation });
      }
    }

    // 2. Resource/Support Gaps (from live decode tree)
    for (const branch of liveTree.battle.values()) {
      for (const gap of branch.battle.gaps) {
        if (samePerson(gap.owner, person)) {
          myGaps.push({
            campaignIndex,
            campaignId,
            campaignTitle,
            battleId: branch.battle.id,
            battleCode: branch.code,
            battleTitle: branch.battle.title,
            gap,
          });
        }
      }
    }

    // 3. Goals (dataOwner)
    for (const { goal, code } of tree.goal.values()) {
      if (samePerson(goal.dataOwner, person)) {
        const rec = model.execution?.goals?.[goal.id] || {};
        const progress = goalProgress(goal, rec);
        const pace = released ? goalPace(goal, model, progress) : null;
        myGoals.push({
          campaignIndex,
          campaignId,
          campaignTitle,
          released,
          goal,
          goalCode: code,
          actual: rec.actual || '',
          progress,
          behind: Boolean(pace?.behind),
        });
      }
    }

    // 4. Battles (owner)
    for (const branch of tree.battle.values()) {
      if (samePerson(branch.battle.owner, person)) {
        const m = model.execution?.measures?.[branch.battle.id] || {};
        const execEntry = execIdx?.nodes.get(branch.battle.id);
        myBattles.push({
          campaignIndex,
          campaignId,
          campaignTitle,
          released,
          battle: branch.battle,
          battleCode: branch.code,
          actual: m.actual || '',
          judge: m.judge || '',
          taskStats: execEntry ? statsOf(model, rowsOf(execEntry.node)) : null,
        });
      }
    }
  });

  // Sort myTasks: overdue first, then failed, then todo/doing by due date, then delivered, then passed
  const statusWeight = (item: WorkbenchTaskItem): number => {
    if (item.late > 0) return 0;
    if (item.status === 'failed') return 1;
    if (item.status === 'doing') return 2;
    if (item.status === 'todo') return 3;
    if (item.status === 'delivered') return 4;
    return 5;
  };
  const compareTasks = (a: WorkbenchTaskItem, b: WorkbenchTaskItem) =>
    statusWeight(a) - statusWeight(b) ||
    b.late - a.late ||
    String(a.task.due || '9999').localeCompare(String(b.task.due || '9999'));
  myTasks.sort(compareTasks);
  myCollaborations.sort(compareTasks);

  // Sort myAcceptances: delivered (waiting for me) first, then failed, then doing/todo, then passed
  const acceptWeight = (item: WorkbenchTaskItem): number => {
    if (item.status === 'delivered') return 0;
    if (item.status === 'failed') return 1;
    if (item.late > 0) return 2;
    if (item.status === 'doing' || item.status === 'todo') return 3;
    return 4;
  };
  myAcceptances.sort(
    (a, b) =>
      acceptWeight(a) - acceptWeight(b) ||
      String(a.task.due || '9999').localeCompare(String(b.task.due || '9999')),
  );

  const taskProgress = {
    owned: taskProgressOf(myTasks),
    collaboration: taskProgressOf(myCollaborations),
    acceptance: taskProgressOf(myAcceptances),
  };
  const todoTasks = myTasks.filter((t) => t.status !== 'passed').length;
  const lateTasks = myTasks.filter((t) => t.late > 0).length;
  const pendingAcceptances = myAcceptances.filter((t) => t.released && t.status === 'delivered').length;
  const pendingGaps = myGaps.filter(isWorkbenchGapPending).length;

  return {
    person,
    myTasks,
    myAcceptances,
    myCollaborations,
    taskProgress,
    myGaps,
    myGoals,
    myBattles,
    counts: {
      todoTasks,
      lateTasks,
      pendingAcceptances,
      pendingGaps,
    },
  };
}

export interface CampaignHealthCard {
  campaignIndex: number;
  id: string;
  title: string;
  owner: string;
  deadline: string;
  releaseStatus: ReleaseStatus;
  releaseVersion: number;
  released: boolean;
  goalSummaries: Array<{
    id: string;
    code: string;
    title: string;
    actual: string;
    target: string;
    unit: string;
    progress: number | null;
    behind: boolean;
  }>;
  stats: ExecStats;
  openIssues: number;
  openFeedback: number;
  health: 'ok' | 'warn' | 'risk';
}

export interface PortfolioRiskStrategy {
  campaignIndex: number;
  campaignTitle: string;
  battleId: string;
  code: string;
  title: string;
  owner: string;
  problemCount: number;
  summary: string;
  passed: number;
  total: number;
}

export interface PortfolioMemberLoad {
  name: string;
  campaigns: number;
  pmTasks: number;
  acceptorTasks: number;
  lateTasks: number;
  ownedBattles: number;
}

export interface PortfolioDashboard {
  totals: {
    campaigns: number;
    releasedCampaigns: number;
    goals: number;
    tasks: number;
    passedTasks: number;
    lateTasks: number;
    failedTasks: number;
    openFeedback: number;
    openIssues: number;
  };
  cards: CampaignHealthCard[];
  riskStrategies: PortfolioRiskStrategy[];
  memberLoads: PortfolioMemberLoad[];
}

export function buildPortfolioDashboard(campaigns: CampaignModel[]): PortfolioDashboard {
  const cards: CampaignHealthCard[] = [];
  const riskStrategies: PortfolioRiskStrategy[] = [];
  const memberMap = new Map<
    string,
    {
      name: string;
      campaignIds: Set<string>;
      pmTasks: number;
      acceptorTasks: number;
      lateTasks: number;
      ownedBattles: number;
    }
  >();

  const ensureMember = (rawName?: string) => {
    const key = shortName(rawName);
    if (!key) return null;
    let entry = memberMap.get(key);
    if (!entry) {
      entry = {
        name: key,
        campaignIds: new Set(),
        pmTasks: 0,
        acceptorTasks: 0,
        lateTasks: 0,
        ownedBattles: 0,
      };
      memberMap.set(key, entry);
    }
    return entry;
  };

  let totalGoals = 0;
  let totalTasks = 0;
  let totalPassed = 0;
  let totalLate = 0;
  let totalFailed = 0;
  let totalOpenFeedback = 0;
  let totalOpenIssues = 0;
  let releasedCampaigns = 0;

  campaigns.forEach((model, campaignIndex) => {
    const id = model.id || `campaign-${campaignIndex}`;
    const title = model.campaign.title || '未命名战役';
    const releaseStatus: ReleaseStatus = model.release?.status || 'draft';
    const releaseVersion = model.release?.version || 0;
    const released = Boolean(model.release?.snapshot);
    if (released) releasedCampaigns += 1;

    const liveTree = indexTree(model);
    const openIssues = issues(model, liveTree).length;
    totalOpenIssues += openIssues;

    const execIdx = execIndexOf(model);
    let stats: ExecStats = { total: 0, delivered: 0, passed: 0, failed: 0, late: 0, pending: 0 };
    let openFeedback = 0;

    if (execIdx) {
      const topNodes = [...execIdx.top.groups.flatMap((g) => g.battles), ...execIdx.top.loose];
      stats = statsOf(model, topNodes.flatMap(rowsOf));
      const { items } = computeFeedbackItems(model);
      openFeedback = items.filter((i) => !i.closed).length;

      for (const { node } of execIdx.nodes.values()) {
        const p = problemsOf(model, node);
        if (p.count > 0) {
          riskStrategies.push({
            campaignIndex,
            campaignTitle: title,
            battleId: node.battle.id,
            code: node.code,
            title: node.battle.title,
            owner: node.battle.owner || '待定',
            problemCount: p.count,
            summary: problemText(p),
            passed: p.passed,
            total: p.total,
          });
        }
      }
    } else {
      stats.total = liveTree.task.size;
    }

    const goalSource = execIdx ? execIdx.snap.goals : model.goals;
    totalGoals += goalSource.length;
    totalTasks += stats.total;
    totalPassed += stats.passed;
    totalLate += stats.late;
    totalFailed += stats.failed;
    totalOpenFeedback += openFeedback;

    const goalSummaries = goalSource.map((goal, idx) => {
      const rec = model.execution?.goals?.[goal.id] || {};
      const progress = released ? goalProgress(goal, rec) : null;
      const pace = released ? goalPace(goal, model, progress) : null;
      return {
        id: goal.id,
        code: `G${idx + 1}`,
        title: goal.title,
        actual: rec.actual || '',
        target: goal.target || '',
        unit: goal.unit || '',
        progress,
        behind: Boolean(pace?.behind),
      };
    });

    // Member loads across campaigns
    const loadTree = execIdx ? indexTree(execIdx.snap) : liveTree;
    for (const branch of loadTree.battle.values()) {
      const m = ensureMember(branch.battle.owner);
      if (m) {
        m.ownedBattles += 1;
        m.campaignIds.add(id);
      }
    }
    for (const { task } of loadTree.task.values()) {
      const st = taskState(model, task);
      const pm = ensureMember(task.pm);
      if (pm) {
        pm.pmTasks += 1;
        pm.campaignIds.add(id);
        if (released && st.late > 0) pm.lateTasks += 1;
      }
      const acc = ensureMember(task.acceptor);
      if (acc) {
        acc.acceptorTasks += 1;
        acc.campaignIds.add(id);
      }
    }

    const hasBehindGoal = goalSummaries.some((g) => g.behind);
    const health: 'ok' | 'warn' | 'risk' =
      stats.late > 0 || stats.failed > 0 || hasBehindGoal
        ? 'risk'
        : openFeedback > 0 || openIssues > 0 || !released
          ? 'warn'
          : 'ok';

    cards.push({
      campaignIndex,
      id,
      title,
      owner: model.campaign.owner || '待定',
      deadline: model.campaign.deadline || '',
      releaseStatus,
      releaseVersion,
      released,
      goalSummaries,
      stats,
      openIssues,
      openFeedback,
      health,
    });
  });

  riskStrategies.sort((a, b) => b.problemCount - a.problemCount || b.total - a.total);

  const memberLoads: PortfolioMemberLoad[] = Array.from(memberMap.values())
    .map((m) => ({
      name: m.name,
      campaigns: m.campaignIds.size,
      pmTasks: m.pmTasks,
      acceptorTasks: m.acceptorTasks,
      lateTasks: m.lateTasks,
      ownedBattles: m.ownedBattles,
    }))
    .sort((a, b) => b.lateTasks - a.lateTasks || b.pmTasks - a.pmTasks || b.ownedBattles - a.ownedBattles);

  return {
    totals: {
      campaigns: campaigns.length,
      releasedCampaigns,
      goals: totalGoals,
      tasks: totalTasks,
      passedTasks: totalPassed,
      lateTasks: totalLate,
      failedTasks: totalFailed,
      openFeedback: totalOpenFeedback,
      openIssues: totalOpenIssues,
    },
    cards,
    riskStrategies: riskStrategies.slice(0, 12),
    memberLoads: memberLoads.slice(0, 12),
  };
}

// ---- v0.3.1：人员名单与任务缺人检查（工作台、驾驶舱共用） ----

export interface WorkbenchRoster {
  /** 真正的人：主帅、出数人、策略负责人、承接人、任务负责人/验收人/关键干系人/协同者 */
  people: string[];
  /** 部门、机构与工具：只出现在资源支持或保障事项"需要配合"里的名字 */
  units: string[];
}

export function workbenchRoster(campaigns: CampaignModel[]): WorkbenchRoster {
  const people = new Set<string>();
  const others = new Set<string>();
  const addTo = (set: Set<string>, raw?: string) => {
    const name = shortName(raw);
    if (name) set.add(name);
  };
  for (const campaign of campaigns) {
    const models = [campaign, campaign.release?.snapshot].filter(Boolean) as CampaignModel[];
    for (const model of models) {
      const tree = indexTree(model);
      addTo(people, model.campaign.owner);
      for (const { goal } of tree.goal.values()) addTo(people, goal.dataOwner);
      for (const { battle } of tree.battle.values()) {
        addTo(people, battle.owner);
        battle.gaps.forEach((gap) => addTo(others, gap.owner));
      }
      for (const { handoff } of tree.handoff.values()) addTo(people, handoff.owner);
      for (const { task } of tree.task.values()) {
        addTo(people, task.pm);
        addTo(people, task.acceptor);
        (['stakeholders', 'collaborators'] as RoleKey[]).forEach((key) => (task[key] || []).forEach((p) => addTo(people, p.name)));
        (task.support || []).forEach((p) => addTo(others, p.name));
      }
    }
  }
  const sort = (list: string[]) => list.sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  return {
    people: sort([...people]),
    units: sort([...others].filter((name) => !people.has(name))),
  };
}

export type TaskRoleIssue = '缺负责人' | '缺验收人' | '验收人与负责人相同';

/** 任务缺少负责人或验收人（或两者是同一人）时返回问题说明；没有问题返回空字符串 */
export function taskRoleIssue(task: Task): TaskRoleIssue | '' {
  if (!shortName(task.pm)) return '缺负责人';
  if (!shortName(task.acceptor)) return '缺验收人';
  if (shortName(task.acceptor) === shortName(task.pm)) return '验收人与负责人相同';
  return '';
}

export interface MissingRoleTask {
  task: Task;
  code: string;
  sCode: string;
  battleId: string;
  issue: TaskRoleIssue;
}

/** 已定稿战役里缺负责人、缺验收人的任务（按定稿版本统计，和执行评价一致） */
export function missingRoleTasks(model: CampaignModel): MissingRoleTask[] {
  const exec = execIndexOf(model);
  if (!exec) return [];
  const out: MissingRoleTask[] = [];
  for (const { node } of exec.nodes.values()) {
    // exec.nodes 已含下级承接的策略节点，这里只取节点自己的任务，避免重复
    for (const row of node.tasks) {
      const issue = taskRoleIssue(row.task);
      if (issue) out.push({ task: row.task, code: row.code, sCode: row.sCode || node.code, battleId: node.battle.id, issue });
    }
  }
  return out;
}
