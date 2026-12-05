import type {
  Battle,
  CampaignModel,
  CampaignSnapshot,
  EntityKind,
  Gap,
  Goal,
  Handoff,
  RoleKey,
  Task,
} from './types';
import { ROLE_NAMES } from './types';

export interface GoalEntry {
  goal: Goal;
  handoff: HandoffEntry | null;
  code: string;
}

export interface BattleBranch {
  battle: Battle;
  source: HandoffEntry | null;
  battlePath: string[];
  layer: number;
  code: string;
}

export interface HandoffEntry {
  handoff: Handoff;
  branch: BattleBranch;
}

export interface TaskEntry {
  task: Task;
  branch: BattleBranch;
  parent: TaskEntry | null;
  code: string;
  path: string[];
}

export interface TreeIndex {
  goal: Map<string, GoalEntry>;
  battle: Map<string, BattleBranch>;
  task: Map<string, TaskEntry>;
  handoff: Map<string, HandoffEntry>;
}

export function goalRank(battle: Battle, goals: Goal[]): number {
  const index = goals.findIndex(({ id }) => id === battle.goalId);
  return index < 0 ? goals.length : index;
}

export function orderedBattles(battles: Battle[], goals: Goal[]): Battle[] {
  return [...battles].sort((a, b) => goalRank(a, goals) - goalRank(b, goals));
}

export function scopeId(handoff: Pick<Handoff, 'id'>): string {
  return `scope-${handoff.id}`;
}

export function handoffTarget(handoff: Pick<Handoff, 'id' | 'battles' | 'goals'>): string {
  return handoff.battles.length || handoff.goals.length ? scopeId(handoff) : handoff.id;
}

export function indexTree(model: CampaignSnapshot): TreeIndex {
  const nodes: TreeIndex = {
    battle: new Map(),
    task: new Map(),
    handoff: new Map(),
    goal: new Map(),
  };

  model.goals.forEach((goal, index) => {
    nodes.goal.set(goal.id, { goal, handoff: null, code: `G${index + 1}` });
  });

  function visitTasks(tasks: Task[], branch: BattleBranch, parent: TaskEntry | null = null) {
    tasks.forEach((task, index) => {
      const code = parent ? `${parent.code}.${index + 1}` : `T${index + 1}`;
      const path = [...(parent?.path || []), `${code} ${task.title}`];
      const entry: TaskEntry = { task, branch, parent, code, path };
      nodes.task.set(task.id, entry);
      visitTasks(task.subtasks || [], branch, entry);
    });
  }

  function visitBattles(battles: Battle[], source: HandoffEntry | null = null, offset = 0) {
    const scopeGoals = source ? source.handoff.goals : model.goals;
    orderedBattles(battles, scopeGoals).forEach((battle, index) => {
      const battlePath = [...(source?.branch.battlePath || []), battle.id];
      const layer = source ? source.branch.layer + 1 : 1;
      const code = source ? `${source.branch.code}.${offset + index + 1}` : `S${index + 1}`;
      const branch: BattleBranch = { battle, source, battlePath, layer, code };
      nodes.battle.set(battle.id, branch);
      visitTasks(battle.tasks || [], branch);

      let childOffset = 0;
      for (const handoff of battle.handoffs || []) {
        const entry: HandoffEntry = { handoff, branch };
        nodes.handoff.set(handoff.id, entry);
        (handoff.goals || []).forEach((goal, gIdx) => {
          nodes.goal.set(goal.id, { goal, handoff: entry, code: `G${gIdx + 1}` });
        });
        const children = handoff.battles || [];
        visitBattles(children, entry, childOffset);
        childOffset += children.length;
      }
    });
  }

  visitBattles(model.battles || []);
  return nodes;
}

export function goalCode(id: string, model: CampaignSnapshot, tree?: TreeIndex): string {
  const entry = tree?.goal.get(id);
  if (entry) return entry.code;
  const index = model.goals.findIndex((goal) => goal.id === id);
  return index >= 0 ? `G${index + 1}` : 'G';
}

export function supportingGoal(
  branch: BattleBranch,
  model: CampaignSnapshot,
  tree?: TreeIndex,
): (Goal & { code: string }) | null {
  const goals = branch.source ? branch.source.handoff.goals : model.goals;
  const goal = goals.find(({ id }) => id === branch.battle.goalId);
  return goal ? { ...goal, code: goalCode(goal.id, model, tree) } : null;
}

export function battleTrail(branch: BattleBranch, tree: TreeIndex): string[] {
  return branch.battlePath.flatMap((id) => {
    const item = tree.battle.get(id);
    if (!item) return [];
    const label = `${item.code} ${item.battle.title}`;
    return item.source ? [item.source.handoff.team, label] : [label];
  });
}

export function battlesOfGoal(goalId: string, model: CampaignSnapshot, tree: TreeIndex): Battle[] {
  const owner = tree.goal.get(goalId)?.handoff?.handoff;
  const goals = owner ? owner.goals : model.goals;
  return orderedBattles(owner ? owner.battles : model.battles, goals).filter(
    (battle) => battle.goalId === goalId,
  );
}

export function unassignedBattles(model: CampaignSnapshot, handoff: Handoff | null = null): Battle[] {
  if (handoff) {
    return handoff.battles.filter((battle) => goalRank(battle, handoff.goals) === handoff.goals.length);
  }
  return model.battles.filter((battle) => goalRank(battle, model.goals) === model.goals.length);
}

export function outlineAnchor(target: string, tree: TreeIndex): string {
  let branch = tree.battle.get(target) || tree.task.get(target)?.branch;
  const transfer =
    tree.handoff.get(target) ||
    Array.from(tree.handoff.values()).find(({ handoff }) => scopeId(handoff) === target);
  if (transfer) branch = transfer.branch;
  const lowerGoal = tree.goal.get(target)?.handoff;
  if (lowerGoal) branch = lowerGoal.branch;
  while (branch?.source) branch = branch.source.branch;
  return branch ? branch.battle.id : target;
}

export function outlineKey(target: string, tree: TreeIndex): string {
  if (target.startsWith('subtasks-')) return target.slice('subtasks-'.length);
  const transfer = tree.handoff.get(target);
  return transfer ? handoffTarget(transfer.handoff) : target;
}

export function destination(battle: Pick<Battle, 'tasks' | 'handoffs'>): string {
  const hasTasks = (battle.tasks || []).length > 0;
  const hasHandoffs = (battle.handoffs || []).length > 0;
  if (hasTasks && hasHandoffs) return '本级 + 交下级';
  if (hasTasks) return '本级做';
  if (hasHandoffs) return '交下级';
  return '';
}

export function locateNode(
  model: CampaignSnapshot,
  tree: TreeIndex,
  kind: EntityKind,
  id: string,
): unknown {
  if (kind === 'campaign') return model.campaign;
  if (kind === 'goal') return tree.goal.get(id)?.goal;
  if (kind === 'gap') {
    for (const { battle } of tree.battle.values()) {
      const gap = battle.gaps.find((item) => item.id === id);
      if (gap) return gap;
    }
    return undefined;
  }
  if (kind === 'battle') return tree.battle.get(id)?.battle;
  if (kind === 'task') return tree.task.get(id)?.task;
  if (kind === 'handoff') return tree.handoff.get(id)?.handoff;
  return undefined;
}

export interface FlattenedModel {
  goal: Map<string, Goal>;
  battle: Map<string, Battle>;
  task: Map<string, Task>;
  handoff: Map<string, Handoff>;
}

export function flatten(model: CampaignSnapshot): FlattenedModel {
  const out: FlattenedModel = {
    goal: new Map(),
    battle: new Map(),
    task: new Map(),
    handoff: new Map(),
  };
  (model.goals || []).forEach((goal) => out.goal.set(goal.id, goal));

  const walkTasks = (tasks: Task[]) => {
    tasks.forEach((task) => {
      out.task.set(task.id, task);
      walkTasks(task.subtasks || []);
    });
  };

  const walkBattles = (battles: Battle[]) => {
    battles.forEach((battle) => {
      out.battle.set(battle.id, battle);
      walkTasks(battle.tasks || []);
      (battle.handoffs || []).forEach((handoff) => {
        out.handoff.set(handoff.id, handoff);
        (handoff.goals || []).forEach((goal) => out.goal.set(goal.id, goal));
        walkBattles(handoff.battles || []);
      });
    });
  };

  walkBattles(model.battles || []);
  return out;
}

export function countSubtree(battles: Array<Pick<Battle, 'tasks' | 'handoffs'>>): {
  battles: number;
  tasks: number;
  handoffs: number;
} {
  const total = { battles: 0, tasks: 0, handoffs: 0 };
  const visitTasks = (list: Task[]) => {
    list.forEach((task) => {
      total.tasks += 1;
      visitTasks(task.subtasks || []);
    });
  };
  const visit = (list: Array<Pick<Battle, 'tasks' | 'handoffs'>>) => {
    list.forEach((battle) => {
      total.battles += 1;
      visitTasks(battle.tasks || []);
      (battle.handoffs || []).forEach((handoff) => {
        total.handoffs += 1;
        visit(handoff.battles || []);
      });
    });
  };
  visit(battles);
  return total;
}

export function collectSubtreeIds(
  kind: 'goal' | 'battle' | 'task' | 'handoff',
  item: Goal | Battle | Task | Handoff,
): { goals: Set<string>; battles: Set<string>; tasks: Set<string> } {
  const ids = {
    goals: new Set<string>(),
    battles: new Set<string>(),
    tasks: new Set<string>(),
  };

  const walkTasks = (list: Task[]) => {
    list.forEach((task) => {
      ids.tasks.add(task.id);
      walkTasks(task.subtasks || []);
    });
  };

  const walkBattles = (list: Battle[]) => {
    list.forEach((battle) => {
      ids.battles.add(battle.id);
      walkTasks(battle.tasks || []);
      (battle.handoffs || []).forEach((handoff) => {
        (handoff.goals || []).forEach((goal) => ids.goals.add(goal.id));
        walkBattles(handoff.battles || []);
      });
    });
  };

  if (kind === 'goal') ids.goals.add((item as Goal).id);
  if (kind === 'task') walkTasks([item as Task]);
  if (kind === 'battle') walkBattles([item as Battle]);
  if (kind === 'handoff') {
    const h = item as Handoff;
    (h.goals || []).forEach((goal) => ids.goals.add(goal.id));
    walkBattles(h.battles || []);
  }
  return ids;
}

/**
 * 清理在当前解码与定稿快照中均已不存在的孤儿执行/反馈记录。
 */
export function pruneOrphanMeta(model: CampaignModel): void {
  const live = flatten(model);
  const snap = model.release?.snapshot ? flatten(model.release.snapshot) : null;
  const valid = {
    goal: new Set<string>([...live.goal.keys(), ...(snap ? snap.goal.keys() : [])]),
    battle: new Set<string>([...live.battle.keys(), ...(snap ? snap.battle.keys() : [])]),
    task: new Set<string>([...live.task.keys(), ...(snap ? snap.task.keys() : [])]),
  };

  if (model.execution) {
    for (const id of Object.keys(model.execution.goals || {})) {
      if (!valid.goal.has(id)) delete model.execution.goals[id];
    }
    for (const id of Object.keys(model.execution.measures || {})) {
      if (!valid.battle.has(id)) delete model.execution.measures[id];
    }
    for (const id of Object.keys(model.execution.tasks || {})) {
      if (!valid.task.has(id)) delete model.execution.tasks[id];
    }
  }

  for (const map of [model.feedback, model.feedbackSeen]) {
    if (!map) continue;
    for (const key of Object.keys(map)) {
      const [prefix, targetId] = key.split(':');
      const bucket =
        prefix === 'goal'
          ? valid.goal
          : prefix === 'measure'
            ? valid.battle
            : prefix === 'task'
              ? valid.task
              : null;
      if (bucket && !bucket.has(targetId)) {
        delete map[key];
      }
    }
  }
}

export function taskPeople(task: Task): Array<{ role: string; names: string[] }> {
  const rows: Array<{ role: string; names: string[] }> = [];
  if (task.pm) rows.push({ role: '负责', names: [task.pm] });
  if (task.acceptor) rows.push({ role: '验收', names: [task.acceptor] });
  (['stakeholders', 'collaborators', 'support'] as RoleKey[]).forEach((key) => {
    const names = (task[key] || []).map((p) => p.name).filter(Boolean);
    if (names.length) rows.push({ role: ROLE_NAMES[key].slice(0, 2), names });
  });
  return rows;
}

export function allPeople(model: CampaignSnapshot, tree: TreeIndex): string[] {
  const set = new Set<string>();
  const add = (name?: string) => {
    const trimmed = String(name || '').trim();
    if (trimmed) set.add(trimmed);
  };
  add(model.campaign.owner);
  for (const { goal } of tree.goal.values()) add(goal.dataOwner);
  for (const { battle } of tree.battle.values()) {
    add(battle.owner);
    battle.gaps.forEach((gap: Gap) => add(gap.owner));
  }
  for (const { handoff } of tree.handoff.values()) add(handoff.owner);
  for (const { task } of tree.task.values()) {
    add(task.pm);
    add(task.acceptor);
    (['stakeholders', 'collaborators', 'support'] as RoleKey[]).forEach((key) => {
      (task[key] || []).forEach((p) => add(p.name));
    });
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
}

export interface PersonWorkload {
  name: string;
  pmTasks: TaskEntry[];
  acceptorTasks: TaskEntry[];
  collaboratorTasks: TaskEntry[];
  stakeholderTasks: TaskEntry[];
  supportTasks: TaskEntry[];
  ownedBattles: BattleBranch[];
  ownedGoals: GoalEntry[];
}

export function buildPeopleWorkloads(model: CampaignSnapshot, tree: TreeIndex): PersonWorkload[] {
  const map = new Map<string, PersonWorkload>();
  const ensure = (name?: string): PersonWorkload | null => {
    const trimmed = String(name || '').trim();
    if (!trimmed) return null;
    let row = map.get(trimmed);
    if (!row) {
      row = {
        name: trimmed,
        pmTasks: [],
        acceptorTasks: [],
        collaboratorTasks: [],
        stakeholderTasks: [],
        supportTasks: [],
        ownedBattles: [],
        ownedGoals: [],
      };
      map.set(trimmed, row);
    }
    return row;
  };

  for (const entry of tree.goal.values()) {
    ensure(entry.goal.dataOwner)?.ownedGoals.push(entry);
  }
  for (const branch of tree.battle.values()) {
    ensure(branch.battle.owner)?.ownedBattles.push(branch);
  }
  for (const entry of tree.task.values()) {
    ensure(entry.task.pm)?.pmTasks.push(entry);
    ensure(entry.task.acceptor)?.acceptorTasks.push(entry);
    entry.task.collaborators.forEach((p) => ensure(p.name)?.collaboratorTasks.push(entry));
    entry.task.stakeholders.forEach((p) => ensure(p.name)?.stakeholderTasks.push(entry));
    entry.task.support.forEach((p) => ensure(p.name)?.supportTasks.push(entry));
  }

  return Array.from(map.values()).sort(
    (a, b) =>
      b.pmTasks.length - a.pmTasks.length ||
      b.acceptorTasks.length - a.acceptorTasks.length ||
      a.name.localeCompare(b.name, 'zh-Hans-CN'),
  );
}
