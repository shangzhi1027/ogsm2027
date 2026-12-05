import type {
  CampaignModel,
  ContextDoc,
  ContextStage,
  FocusTarget,
  Handoff,
  KnowledgeState,
  Task,
} from './types';
import { CTX_STAGES, DOC_STAGE, DOC_TYPES } from './types';
import { formatDate, unitText } from './utils';
import type { ExecBattleEntry, ExecBattleNode, ExecGroup, ExecScopeGroups, ExecTaskRow } from './execution';
import { execGroups, goalActualText, lowerNodes, statsOf, taskState } from './execution';

// 战役上下文（知识库）：把和战役相关的材料按「立项 → 目标拆解 → 共识会 → 执行过程 → 汇报与复盘」
// 排成一条时间轴。材料挂在 O、S 或 T 上，只挂一次；从 O、G、S 进来看到的是同一份，只是范围不同。
// 除手动挂的资料外，时间轴还自动带上两类事件：解码定稿（来自定稿记录）、任务验收（来自执行与评价）。

export interface CtxIndex {
  top: ExecScopeGroups;
  nodes: Map<string, ExecBattleEntry>;
  tasks: Map<string, ExecTaskRow>;
}

export interface CtxScope {
  battles: Set<string>;
  tasks: Set<string>;
  withO: boolean;
  /** 只看一个 T 时的任务 id */
  taskId: string;
  /** 上级：选 S、G、T 时，战役本身和上级 S 的材料也要带下来，干系人才看得到前因 */
  inheritO: boolean;
  upBattles: Set<string>;
  inScope: (item: { kind: 'o' | 'battle' | 'task'; target: string }) => boolean;
  inherited: (item: { kind: 'o' | 'battle' | 'task'; target: string }) => boolean;
}

export interface CtxPerson {
  name: string;
  roles: string[];
}

export interface TimelineItem {
  id: string;
  stage: ContextStage;
  date: string;
  typeLabel: string;
  title: string;
  note: string;
  url: string;
  by: string;
  kind: 'o' | 'battle' | 'task';
  target: string;
  source: 'doc' | 'exec' | 'release';
  passed?: boolean;
  /** 来自上级（战役或上级 S）的材料 */
  inherited?: boolean;
}

export function ensureKnowledge(model: CampaignModel): KnowledgeState {
  if (!model.knowledge || typeof model.knowledge !== 'object') {
    model.knowledge = { records: [], docs: [] };
  }
  if (!Array.isArray(model.knowledge.records)) model.knowledge.records = [];
  if (!Array.isArray(model.knowledge.docs)) model.knowledge.docs = [];
  return model.knowledge;
}

export function docStage(doc: Pick<ContextDoc, 'stage' | 'type'>): ContextStage {
  if (doc.stage && CTX_STAGES.some(([key]) => key === doc.stage)) return doc.stage;
  return DOC_STAGE[doc.type] || 'execute';
}

export const stageLabel = (stage: ContextStage): string =>
  CTX_STAGES.find(([key]) => key === stage)?.[1] || '执行过程';

export function ctxIndexOf(model: CampaignModel): CtxIndex {
  const all: ExecTaskRow[] = [];
  const top = execGroups(model.battles, model.goals, '', 0, all);
  const nodes = new Map<string, ExecBattleEntry>();
  const tasks = new Map<string, ExecTaskRow>();
  all.forEach((row) => tasks.set(row.task.id, row));

  const register = (
    node: ExecBattleNode,
    group: ExecGroup | null,
    trail: ExecBattleNode[],
    org: Handoff | null,
  ) => {
    nodes.set(node.battle.id, { node, group, trail, org });
    node.tasks.forEach((row) => {
      const existing = tasks.get(row.task.id);
      if (existing) existing.battleId = node.battle.id;
    });
    node.lowers.forEach((lower) => visit(lower, [...trail, node], lower.handoff));
  };

  const visit = (scope: ExecScopeGroups, trail: ExecBattleNode[], org: Handoff | null) => {
    scope.groups.forEach((group) =>
      group.battles.forEach((node) => register(node, group, trail, org)),
    );
    scope.loose.forEach((node) => register(node, null, trail, org));
  };

  visit(top, [], null);
  return { top, nodes, tasks };
}

export function topNodesOf(top: ExecScopeGroups): ExecBattleNode[] {
  return [...top.groups.flatMap((g) => g.battles), ...top.loose];
}

const taskTreeIds = (task: Task, out: Set<string>) => {
  out.add(task.id);
  (task.subtasks || []).forEach((sub) => taskTreeIds(sub, out));
};

/**
 * 一个范围包含哪些 S 和 T。选 S 时含子任务；开着「含下级承接」时再加上下级拆出的 S 和 T。
 * 传 taskId 时只看这一个 T（含子任务）。
 */
export function ctxScope(
  idx: CtxIndex,
  target: FocusTarget,
  includeLower: boolean,
  taskId = '',
): CtxScope {
  const battles = new Set<string>();
  const tasks = new Set<string>();
  const upBattles = new Set<string>();
  let withO = false;
  let inheritO = false;

  const add = (node: ExecBattleNode) => {
    battles.add(node.battle.id);
    node.tasks.forEach((row) => tasks.add(row.task.id));
    if (includeLower) node.lowers.forEach((lower) => lowerNodes(lower).forEach(add));
  };

  const taskRow = taskId ? idx.tasks.get(taskId) : undefined;
  const taskEntry = taskRow?.battleId ? idx.nodes.get(taskRow.battleId) : undefined;
  if (taskRow && taskEntry) {
    taskTreeIds(taskRow.task, tasks);
    inheritO = true;
    taskEntry.trail.forEach((item) => upBattles.add(item.battle.id));
    upBattles.add(taskEntry.node.battle.id);
  } else if (target.kind === 'battle' && idx.nodes.has(target.id)) {
    const entry = idx.nodes.get(target.id)!;
    add(entry.node);
    inheritO = true;
    entry.trail.forEach((item) => upBattles.add(item.battle.id));
  } else if (target.kind === 'goal' && idx.top.groups.some((g) => g.goal.id === target.id)) {
    idx.top.groups.find((g) => g.goal.id === target.id)!.battles.forEach(add);
    inheritO = true;
  } else {
    withO = true;
    topNodesOf(idx.top).forEach(add);
  }

  const own = (item: { kind: 'o' | 'battle' | 'task'; target: string }) =>
    item.kind === 'o' ? withO : item.kind === 'battle' ? battles.has(item.target) : tasks.has(item.target);
  const inherited = (item: { kind: 'o' | 'battle' | 'task'; target: string }) =>
    !own(item) && ((item.kind === 'o' && inheritO) || (item.kind === 'battle' && upBattles.has(item.target)));
  const inScope = (item: { kind: 'o' | 'battle' | 'task'; target: string }) => own(item) || inherited(item);

  return { battles, tasks, withO, taskId: taskRow && taskEntry ? taskId : '', inheritO, upBattles, inScope, inherited };
}

export function ctxWhere(item: { kind: 'o' | 'battle' | 'task'; target: string }, idx: CtxIndex): string {
  if (item.kind === 'o') return '战役';
  const battleId = item.kind === 'battle' ? item.target : idx.tasks.get(item.target)?.battleId;
  const entry = battleId ? idx.nodes.get(battleId) : undefined;
  if (!entry) return '已删除的节点';
  const prefix = entry.org ? `${entry.org.team} · ` : '';
  if (item.kind === 'battle') return `${prefix}${entry.node.code}`;
  return `${prefix}${entry.node.code} › ${idx.tasks.get(item.target)?.code || ''}`;
}

const stageOrder = (stage: ContextStage) => CTX_STAGES.findIndex(([key]) => key === stage);

/** 时间轴：先按阶段，阶段内按日期从早到晚；没写日期的排在阶段末尾。 */
export function ctxTimeline(model: CampaignModel, idx: CtxIndex, scope: CtxScope): TimelineItem[] {
  const knowledge = ensureKnowledge(model);
  const list: TimelineItem[] = knowledge.docs.filter(scope.inScope).map((doc) => ({
    id: doc.id,
    stage: docStage(doc),
    date: doc.date || '',
    typeLabel: DOC_TYPES[doc.type] || '其他',
    title: doc.title,
    note: doc.note || '',
    url: doc.url || '',
    by: doc.by || '',
    kind: doc.kind,
    target: doc.target,
    source: 'doc',
    inherited: scope.inherited(doc),
  }));

  if (scope.withO || scope.inheritO) {
    (model.release?.history || []).forEach((entry) => {
      list.push({
        id: `release-${entry.version}`,
        stage: 'consensus',
        date: entry.date || '',
        typeLabel: '解码定稿',
        title: `解码定稿 v${entry.version}`,
        note: [entry.note, entry.changes?.length ? `改动 ${entry.changes.length} 处` : ''].filter(Boolean).join('；'),
        url: '',
        by: model.campaign.owner || '',
        kind: 'o',
        target: '',
        source: 'release',
        inherited: !scope.withO,
      });
    });
  }

  scope.tasks.forEach((taskId) => {
    const rec = model.execution?.tasks?.[taskId];
    if (!rec || !rec.status || !['passed', 'failed'].includes(rec.status)) return;
    const taskRow = idx.tasks.get(taskId);
    if (!taskRow) return;
    list.push({
      id: `accept-${taskId}`,
      stage: 'execute',
      date: rec.doneDate || '',
      typeLabel: '验收结果',
      title: `${taskRow.task.title}：${rec.status === 'passed' ? '验收通过' : '验收未通过'}`,
      note: rec.result || '',
      url: '',
      by: taskRow.task.acceptor || '',
      kind: 'task',
      target: taskId,
      source: 'exec',
      passed: rec.status === 'passed',
    });
  });

  return list.sort((a, b) => {
    const st = stageOrder(a.stage) - stageOrder(b.stage);
    if (st) return st;
    const da = a.date || '9999';
    const db = b.date || '9999';
    return da < db ? -1 : da > db ? 1 : 0;
  });
}

/** 自动汇总：协同者进来最先想知道的四件事，全部从结构、执行数据和资料里取。 */
export function ctxSummary(
  model: CampaignModel,
  idx: CtxIndex,
  scope: CtxScope,
  items: TimelineItem[],
  target: FocusTarget,
): Array<[string, string]> {
  const rows = Array.from(scope.tasks)
    .map((taskId) => idx.tasks.get(taskId))
    .filter((row): row is ExecTaskRow => Boolean(row));
  const s = statsOf(model, rows);

  let why = '';
  let now = '';

  const taskRow = scope.taskId ? idx.tasks.get(scope.taskId) : undefined;
  if (taskRow) {
    const entry = taskRow.battleId ? idx.nodes.get(taskRow.battleId) : undefined;
    const t = taskRow.task;
    why = `为了让 ${entry ? `${ctxWhere({ kind: 'battle', target: entry.node.battle.id }, idx)} ${entry.node.battle.title}` : '所属策略'}起效。交付：${t.deliverable || '待填写'}；验收标准：${t.acceptance || '待填写'}`;
    const state = taskState(model, t);
    const label: Record<string, string> = { todo: '未开始', doing: '进行中', delivered: '已交付待验收', passed: '验收通过', failed: '验收未通过' };
    now = `${label[state.status] || '进行中'}，交付时间 ${t.due ? formatDate(t.due) : '待定'}${state.late > 0 ? `，已逾期 ${state.late} 天` : ''}；`;
  } else if (target.kind === 'battle' && idx.nodes.get(target.id)) {
    const { node, group, org } = idx.nodes.get(target.id)!;
    const goal = group?.goal;
    why = `${node.battle.description || '策略写法待填写'}${
      goal
        ? `。服务 ${org ? `${org.team} · ` : ''}${group!.code} ${goal.title}（${unitText(goal.baseline, goal.unit) || '—'} → ${unitText(goal.target, goal.unit) || '—'}）`
        : ''
    }`;
    const m = model.execution?.measures?.[node.battle.id];
    now = `${m?.actual ? `M 实际 ${m.actual}，目标 ${node.battle.threshold || '待定'}` : 'M 还没有回填'}；`;
  } else if (target.kind === 'goal') {
    const group = idx.top.groups.find((item) => item.goal.id === target.id);
    const goal = group?.goal;
    why = goal
      ? `${group!.code} ${goal.title}：${unitText(goal.baseline, goal.unit) || '—'} → ${unitText(goal.target, goal.unit) || '—'}，由 ${group!.battles.length} 条策略支撑`
      : '';
    now = goal ? `G 实际 ${goalActualText(goal, model)}；` : '';
  } else {
    why = model.campaign.purpose || '战役目的待填写';
    now = model.goals.length
      ? `${model.goals.map((goal, i) => `G${i + 1} ${goalActualText(goal, model)}`).join('，')}；`
      : '';
  }

  now += taskRow
    ? s.total > 1
      ? `含子任务共 ${s.total} 项，验收通过 ${s.passed} 项`
      : '没有子任务'
    : s.total
    ? `关键任务 ${s.total} 项，验收通过 ${s.passed} 项${s.failed ? `，未通过 ${s.failed} 项` : ''}${s.late ? `，逾期 ${s.late} 项` : ''}`
    : '还没有关键任务';

  const recent = items
    .filter((item) => item.source === 'doc' && item.date && !item.inherited)
    .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0))
    .slice(0, 2)
    .map((item) => `${item.title}（${formatDate(item.date)}）${item.note ? `：${item.note}` : ''}`);

  const attention: string[] = [];
  rows.forEach((row) => {
    const state = taskState(model, row.task);
    const where = ctxWhere({ kind: 'task', target: row.task.id }, idx);
    if (state.status === 'failed') attention.push(`${where} ${row.task.title} 验收未通过`);
    else if (state.late > 0) attention.push(`${where} ${row.task.title} 逾期 ${state.late} 天`);
  });
  scope.battles.forEach((battleId) => {
    if (model.execution?.measures?.[battleId]?.judge !== 'miss') return;
    const entry = idx.nodes.get(battleId);
    if (entry) attention.push(`${ctxWhere({ kind: 'battle', target: battleId }, idx)} ${entry.node.battle.title} 的 M 未达标`);
  });

  const next = rows
    .map((row) => ({ row, state: taskState(model, row.task) }))
    .filter(({ state }) => state.status === 'todo' || state.status === 'doing')
    .sort((a, b) => (a.row.task.due || '9999').localeCompare(b.row.task.due || '9999'))
    .slice(0, 2)
    .map(({ row }) => `${ctxWhere({ kind: 'task', target: row.task.id }, idx)} ${row.task.title}：${row.task.due ? `${formatDate(row.task.due)} 交付` : '交付时间待定'}，负责人 ${row.task.pm || '待定'}`);

  return [
    ['为什么做', why],
    ['现在到哪', now],
    ['接下来', next.length ? next.join('；') : '没有未完成的任务'],
    ['最近材料', recent.length ? recent.join('；') : '这个范围还没有自己的资料'],
    ['需要关注', attention.length ? attention.join('；') : '没有逾期、验收未通过或 M 未达标的事项'],
  ];
}

/**
 * 相关的人：同一个人合并成一行。顺序：主帅 → 策略负责人 → 承接方 → 任务负责人、验收人 → 干系人、协同、资源支持。
 * 任务按角色归组（「负责 T1、T2」），只看一个 T 时再带上每人的具体事项。
 */
export function ctxPeople(model: CampaignModel, idx: CtxIndex, scope: CtxScope, focusBattleId = ''): CtxPerson[] {
  const CATS = ['负责', '验收', '干系人', '协同', '资源支持'] as const;
  type Cat = (typeof CATS)[number];
  const people = new Map<string, { fixed: string[]; groups: Map<Cat, string[]> }>();
  const get = (name: string | undefined) => {
    const key = (name || '').trim();
    if (!key) return null;
    if (!people.has(key)) people.set(key, { fixed: [], groups: new Map() });
    return people.get(key)!;
  };
  const fixed = (name: string | undefined, role: string) => {
    const p = get(name);
    if (p && !p.fixed.includes(role)) p.fixed.push(role);
  };
  const grouped = (name: string | undefined, cat: Cat, label: string) => {
    const p = get(name);
    if (!p) return;
    const list = p.groups.get(cat) || [];
    if (!list.includes(label)) list.push(label);
    p.groups.set(cat, list);
  };

  fixed(model.campaign.owner, '战役主帅');
  const battleRole = (battleId: string) => {
    const entry = idx.nodes.get(battleId);
    if (entry) fixed(entry.node.battle.owner, `${ctxWhere({ kind: 'battle', target: battleId }, idx)} 策略负责人`);
  };
  scope.upBattles.forEach(battleRole);
  const seenOrg = new Set<string>();
  scope.battles.forEach((battleId) => {
    battleRole(battleId);
    const entry = idx.nodes.get(battleId);
    if (entry?.org && !seenOrg.has(entry.org.id)) {
      seenOrg.add(entry.org.id);
      fixed(entry.org.owner, `${entry.org.team} 承接负责人`);
    }
  });

  const single = Boolean(scope.taskId);
  const short = (taskId: string) => {
    const row = idx.tasks.get(taskId);
    // 本条策略下的任务只写 T 编号；其他策略或下级的任务写全路径
    return row && row.battleId === focusBattleId ? row.code : ctxWhere({ kind: 'task', target: taskId }, idx);
  };
  const rows = Array.from(scope.tasks)
    .map((taskId) => idx.tasks.get(taskId))
    .filter((row): row is ExecTaskRow => Boolean(row));
  rows.forEach((row) => {
    const code = short(row.task.id);
    grouped(row.task.pm, '负责', code);
    grouped(row.task.acceptor, '验收', code);
    const extra = (list: Task['stakeholders'], cat: Cat) =>
      (list || []).forEach((p) => grouped(p.name, cat, single && p.note ? p.note : code));
    extra(row.task.stakeholders, '干系人');
    extra(row.task.collaborators, '协同');
    extra(row.task.support, '资源支持');
  });

  return Array.from(people, ([name, p]) => ({
    name,
    roles: [
      ...p.fixed,
      ...CATS.filter((cat) => p.groups.has(cat)).map((cat) => {
        const list = p.groups.get(cat)!;
        if (single) return cat === '负责' || cat === '验收' ? `${cat} ${list.join('、')}` : `${cat}：${list.join('；')}`;
        return `${cat} ${list.join('、')}`;
      }),
    ],
  }));
}

export function ctxPromptText(
  model: CampaignModel,
  target: FocusTarget,
  includeLower: boolean,
  taskId = '',
): string {
  const idx = ctxIndexOf(model);
  const scope = ctxScope(idx, target, includeLower, taskId);
  const items = ctxTimeline(model, idx, scope);
  const summary = ctxSummary(model, idx, scope, items, target);
  const people = ctxPeople(model, idx, scope, target.kind === 'battle' ? target.id : '');
  const title = scope.taskId
    ? `${ctxWhere({ kind: 'task', target: scope.taskId }, idx)} ${idx.tasks.get(scope.taskId)?.task.title || ''}`
    : target.kind === 'battle'
      ? `${idx.nodes.get(target.id)?.node.code || ''} ${idx.nodes.get(target.id)?.node.battle.title || ''}`
      : target.kind === 'goal'
        ? idx.top.groups.find((g) => g.goal.id === target.id)?.goal.title || ''
        : model.campaign.title;

  const lines: string[] = [];
  CTX_STAGES.forEach(([stage, label]) => {
    const inStage = items.filter((item) => item.stage === stage);
    if (!inStage.length) return;
    lines.push(`〔${label}〕`);
    inStage.forEach((item) =>
      lines.push(
        `- ${item.date ? formatDate(item.date) : '日期待补'} · ${item.typeLabel} · ${ctxWhere(item, idx)}：${item.title}${
          item.note ? `；要点：${item.note}` : ''
        }${item.by ? `；${item.by}` : ''}${item.inherited ? '（来自上级）' : ''}${item.url ? ` ${item.url}` : ''}`,
      ),
    );
  });

  return [
    '你是这场战役的协同助手。请根据下面的材料，给刚加入的协同者写一份上下文简报，回答四个问题：为什么做、现在到哪、中途改过什么、卡在哪里。',
    '要求：每个问题 1–3 句；按时间轴说清前后顺序；保留关键数字；区分已经发生的事实和你的推断；材料里没有的不要补；最后列出协同者最需要先找谁、问什么。',
    '',
    `【战役】${model.campaign.title}（主帅 ${model.campaign.owner || '待定'}）`,
    `【这次看的范围】${title}${includeLower ? '（含下级承接）' : ''}`,
    '',
    '【自动汇总】',
    ...summary.map(([label, text]) => `- ${label}：${text}`),
    '',
    '【相关的人】',
    ...(people.length ? people.map((p) => `- ${p.name}：${p.roles.join('；')}`) : ['- 暂无']),
    '',
    '【战役时间轴】（按阶段，阶段内从早到晚）',
    ...(lines.length ? lines : ['- 暂无']),
  ].join('\n');
}

export function ctxCountsForBattle(
  model: CampaignModel,
  idx: CtxIndex,
  battleId: string,
  includeLower: boolean,
): { count: number; open: number } | null {
  if (!idx.nodes.get(battleId)) return null;
  const scope = ctxScope(idx, { kind: 'battle', id: battleId }, includeLower);
  const count = ensureKnowledge(model).docs.filter(scope.inScope).length;
  return { count, open: 0 };
}
