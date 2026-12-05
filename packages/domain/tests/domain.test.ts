import { describe, expect, it } from 'vitest';
import {
  applyCampaignOrder,
  acceptRolesOf,
  authorizeCampaignUpdate,
  eligibleAcceptors,
  taskAuthority,
  blankCampaign,
  blankBattle,
  blankGoal,
  blankTask,
  buildDraftModel,
  buildPeopleWorkloads,
  buildPersonalWorkbench,
  buildPortfolioDashboard,
  canDeleteCampaign,
  canImportBackup,
  canManageCampaignOrder,
  canManageUsers,
  canReleaseCampaign,
  checks,
  clone,
  collectSubtreeIds,
  computeFeedbackItems,
  ctxIndexOf,
  ctxPromptText,
  ctxTimeline,
  ctxPeople,
  ctxScope,
  ctxSummary,
  discardRevision,
  draftMarkdown,
  execIndexOf,
  finalizeRelease,
  goalPace,
  goalProgress,
  indexTree,
  issues,
  parseDefaultBackup,
  pruneOrphanMeta,
  releaseChanges,
  seedStore,
  serializeSingleCampaignPayload,
  serializeStorePayload,
  startRevision,
} from '../src/index';

describe('@ogsmt/domain core rules', () => {
  it('loads 3 seed campaigns and indexes tree codes consistently', () => {
    const store = seedStore();
    expect(store.campaigns).toHaveLength(3);
    const health = store.campaigns[0];
    const tree = indexTree(health);
    expect(tree.goal.get('goal-1')?.code).toBe('G1');
    expect(tree.battle.get('battle-1')?.code).toBe('S1');
    expect(tree.battle.get('battle-h1-1')?.code).toBe('S1.1');
    expect(tree.task.get('task-1-2-1')?.code).toBe('T1.2.1');
  });

  it('catches four-decision issues including vague task names and self-acceptance', () => {
    const model = blankCampaign('测试战役');
    model.campaign.purpose = '提升复购';
    model.campaign.scope = '老客运营';
    model.campaign.exclude = '不做新客买量';
    model.campaign.success = '复购率达标';
    model.campaign.owner = '张三';
    model.campaign.deadline = '2027-06-30';

    const g1 = blankGoal('g1', '复购率');
    g1.baseline = '10';
    g1.target = '20';
    g1.unit = '%';
    g1.deadline = '2027-06-30';
    g1.method = '月度统计';
    g1.dataOwner = '数据组';
    model.goals.push(g1);

    const t1 = blankTask('t1');
    t1.title = '推进老客回访';
    t1.pm = '李四';
    t1.acceptor = '李四';
    t1.due = '2027-07-15'; // later than goal deadline
    t1.deliverable = '回访记录';
    t1.acceptance = '回访100人';

    model.battles.push({
      id: 'b1',
      title: '老客分层触达',
      description: '针对流失老客定向回访',
      goalId: 'g1',
      owner: '张三',
      measure: '回访触达率',
      threshold: '≥80%',
      process: '',
      guarantee: 'clear',
      gaps: [],
      tasks: [t1],
      handoffs: [],
    });

    const list = issues(model);
    const labels = list.map((item) => item.label);
    expect(labels.some((l) => l.includes('验收人不能是负责人'))).toBe(true);
    expect(labels.some((l) => l.includes('不用「推进、跟进、配合」'))).toBe(true);
    expect(labels.some((l) => l.includes('晚于 G1 期限'))).toBe(true);
    expect(checks(model).some((c) => c.hint)).toBe(true);
  });

  it('computes goal progress, pace, and execution feedback loop cleanly', () => {
    const store = seedStore();
    const health = store.campaigns[0];
    const g1 = health.goals[0]; // 78 -> 72, actual 75.5
    const progress = goalProgress(g1, health.execution?.goals['goal-1']);
    expect(progress).toBeCloseTo((75.5 - 78) / (72 - 78), 4);

    const pace = goalPace(g1, health, progress);
    expect(pace).not.toBeNull();

    const idx = execIndexOf(health);
    expect(idx).not.toBeNull();

    const { items } = computeFeedbackItems(health);
    expect(items.length).toBeGreaterThan(0);
    // task-3 is failed, so it should appear as an open feedback item
    const failedItem = items.find((i) => i.key === 'task:task-3');
    expect(failedItem?.closed).toBe(false);
    expect(failedItem?.source).toBe('验收未通过');
  });

  it('tracks release lifecycle: revise -> diff -> finalize -> discard', () => {
    const store = seedStore();
    const health = store.campaigns[0];
    expect(health.release?.version).toBe(1);

    const revising = startRevision(health);
    expect(revising.release?.status).toBe('revising');

    revising.goals[0].target = '70';
    const changes = releaseChanges(revising.release!.snapshot!, revising);
    expect(changes.some((c) => c.includes('修改 G：体重管理（目标值）'))).toBe(true);

    const discarded = discardRevision(revising);
    expect(discarded.release?.status).toBe('final');
    expect(discarded.goals[0].target).toBe('72');

    const revising2 = startRevision(discarded);
    revising2.goals[0].target = '71';
    const v2 = finalizeRelease(revising2, '调整体重目标', '2027-05-01');
    expect(v2.release?.version).toBe(2);
    expect(v2.release?.status).toBe('final');
    expect(v2.release?.history).toHaveLength(2);
    expect(v2.release?.history[1].ids).toContain('goal-1');
  });

  it('prunes orphan execution/feedback metadata without touching snapshot entries', () => {
    const store = seedStore();
    const travel = store.campaigns[1];
    travel.execution!.tasks['ghost-task'] = { status: 'doing' };
    travel.feedback = { 'task:ghost-task': { note: 'old' } };
    pruneOrphanMeta(travel);
    expect(travel.execution?.tasks['ghost-task']).toBeUndefined();
    expect(travel.feedback?.['task:ghost-task']).toBeUndefined();

    const sub = collectSubtreeIds('battle', travel.battles[0]);
    expect(sub.battles.has('battle-1')).toBe(true);
    expect(sub.tasks.has('task-1-1-1')).toBe(true);
  });

  it('aggregates campaign context, AI prompt, draft markdown, and people workloads', () => {
    const store = seedStore();
    const health = store.campaigns[0];
    const idx = ctxIndexOf(health);
    const scope = ctxScope(idx, { kind: 'o', id: '' }, true);
    const items = ctxTimeline(health, idx, scope);
    expect(items.length).toBeGreaterThan(5);
    // 时间轴按阶段排列：立项在前，汇报与复盘在后；定稿和验收自动带入
    expect(items[0].stage).toBe('initiate');
    expect(items[items.length - 1].stage).toBe('review');
    expect(items.some((item) => item.source === 'release')).toBe(true);
    expect(items.some((item) => item.source === 'exec')).toBe(true);

    const summary = ctxSummary(health, idx, scope, items, { kind: 'o', id: '' });
    expect(summary.map(([label]) => label)).toEqual(['为什么做', '现在到哪', '接下来', '最近材料', '需要关注']);

    // 选 S 时，战役本身的立项、共识材料作为上级材料带下来
    const sScope = ctxScope(idx, { kind: 'battle', id: 'battle-1' }, true);
    const sItems = ctxTimeline(health, idx, sScope);
    expect(sItems.some((item) => item.stage === 'initiate' && item.inherited)).toBe(true);
    expect(ctxPeople(health, idx, sScope).some((p) => p.roles.some((r) => r.includes('承接负责人')))).toBe(true);

    // 只看一个 T：范围收窄到这个 T 和它的子任务，S1 的材料作为上级带下来
    const tScope = ctxScope(idx, { kind: 'battle', id: 'battle-1' }, true, 'task-2');
    expect(Array.from(tScope.tasks)).toEqual(['task-2']);
    const tItems = ctxTimeline(health, idx, tScope);
    expect(tItems.filter((item) => !item.inherited).every((item) => item.target === 'task-2')).toBe(true);
    expect(tItems.some((item) => item.inherited && item.target === 'battle-1')).toBe(true);

    const prompt = ctxPromptText(health, { kind: 'battle', id: 'battle-1' }, true);
    expect(prompt).toContain('调整饮食结构');
    expect(prompt).toContain('【战役时间轴】');

    const md = draftMarkdown(health);
    expect(md).toContain('# 保持健康身体一整年');
    expect(buildDraftModel(health).goals).toHaveLength(2);

    const workloads = buildPeopleWorkloads(health, indexTree(health));
    expect(workloads[0].name).toBe('陈然（本人）');
    expect(workloads[0].pmTasks.length).toBeGreaterThan(0);
  });

  it('roundtrips both full store backup and single-campaign backup', () => {
    const store = seedStore();
    const fullJson = JSON.parse(serializeStorePayload(store));
    const parsedFull = parseDefaultBackup(fullJson);
    expect(parsedFull?.kind).toBe('store');
    if (parsedFull?.kind === 'store') {
      expect(parsedFull.store.campaigns).toHaveLength(3);
    }

    const singleJson = JSON.parse(serializeSingleCampaignPayload(store.campaigns[1]));
    const parsedSingle = parseDefaultBackup(singleJson);
    expect(parsedSingle?.kind).toBe('single');
    if (parsedSingle?.kind === 'single') {
      expect(parsedSingle.campaign.campaign.title).toBe('走遍中国看大好河山');
    }
  });

  it('enforces RBAC permission boundaries and self-acceptance validation', () => {
    const store = seedStore();
    const health = store.campaigns[0];
    const admin = { id: 'u1', email: 'a@x', name: '陈然（本人）', role: 'admin' as const, department: '' };
    const bp = { id: 'u2', email: 'b@x', name: '林静', role: 'bp' as const, department: '' };
    const owner = { id: 'u3', email: 'o@x', name: '王磊', role: 'owner' as const, department: '' };
    const member = { id: 'u4', email: 'm@x', name: '小王', role: 'member' as const, department: '' };

    expect(canDeleteCampaign(admin)).toBe(true);
    expect(canDeleteCampaign(bp)).toBe(true);
    expect(canDeleteCampaign(owner)).toBe(false);
    expect(canDeleteCampaign(member)).toBe(false);
    expect(canManageUsers(admin)).toBe(true);
    expect(canManageUsers(bp)).toBe(true);
    expect(canManageUsers(owner)).toBe(false);
    expect(canImportBackup(admin, 'replace')).toBe(true);
    expect(canImportBackup(bp, 'replace')).toBe(true);
    expect(canImportBackup(owner, 'append')).toBe(false);
    expect(canReleaseCampaign(owner, health)).toBe(false);

    // Member cannot edit decode structure, but can update execution
    const editedDecode = clone(health);
    editedDecode.campaign.title = '被越权改名';
    expect(authorizeCampaignUpdate(member, health, editedDecode).ok).toBe(false);

    const editedExec = clone(health);
    editedExec.execution!.tasks['task-5'] = { status: 'delivered', doneDate: '2027-02-01' };
    expect(authorizeCampaignUpdate(member, health, editedExec).ok).toBe(true);

    // Server-side self-acceptance check rejects pm === acceptor
    const badTask = clone(health);
    badTask.battles[0].tasks[0].acceptor = badTask.battles[0].tasks[0].pm;
    expect(authorizeCampaignUpdate(admin, health, badTask).ok).toBe(false);
  });

  it('keeps campaign order grouped by pin state and permits only admin/BP management', () => {
    const entries = [
      { id: 'ordinary-a', pinned: false },
      { id: 'pinned-a', pinned: true },
      { id: 'ordinary-b', pinned: false },
      { id: 'pinned-b', pinned: true },
    ];
    expect(
      applyCampaignOrder(entries, { action: 'move', campaignId: 'ordinary-b', targetId: 'ordinary-a', position: 'before' }),
    ).toEqual([
      { id: 'pinned-a', pinned: true },
      { id: 'pinned-b', pinned: true },
      { id: 'ordinary-b', pinned: false },
      { id: 'ordinary-a', pinned: false },
    ]);
    expect(applyCampaignOrder(entries, { action: 'move', campaignId: 'ordinary-a', targetId: 'pinned-a', position: 'before' })).toBeNull();
    expect(applyCampaignOrder(entries, { action: 'pin', campaignId: 'ordinary-b', pinned: true })).toEqual([
      { id: 'ordinary-b', pinned: true },
      { id: 'pinned-a', pinned: true },
      { id: 'pinned-b', pinned: true },
      { id: 'ordinary-a', pinned: false },
    ]);
    expect(applyCampaignOrder(entries, { action: 'pin', campaignId: 'pinned-a', pinned: false })).toEqual([
      { id: 'pinned-b', pinned: true },
      { id: 'pinned-a', pinned: false },
      { id: 'ordinary-a', pinned: false },
      { id: 'ordinary-b', pinned: false },
    ]);

    const admin = { id: 'u1', email: 'a@x', name: 'Admin', role: 'admin' as const, department: '' };
    const bp = { id: 'u2', email: 'b@x', name: 'BP', role: 'bp' as const, department: '' };
    const owner = { id: 'u3', email: 'o@x', name: 'Owner', role: 'owner' as const, department: '' };
    expect(canManageCampaignOrder(undefined)).toBe(true);
    expect(canManageCampaignOrder(admin)).toBe(true);
    expect(canManageCampaignOrder(bp)).toBe(true);
    expect(canManageCampaignOrder(owner)).toBe(false);
  });

  it('aggregates personal workbench and cross-campaign portfolio dashboard', () => {
    const store = seedStore();
    const wb = buildPersonalWorkbench(store.campaigns, '陈然（本人）');
    expect(wb.myTasks.length).toBeGreaterThan(0);
    expect(wb.myBattles.length).toBeGreaterThan(0);

    const accWb = buildPersonalWorkbench(store.campaigns, '林静（家人）');
    expect(accWb.myAcceptances.length).toBeGreaterThan(0);

    const dash = buildPortfolioDashboard(store.campaigns);
    expect(dash.totals.campaigns).toBe(3);
    expect(dash.cards).toHaveLength(3);
    expect(dash.riskStrategies.length).toBeGreaterThan(0);
    expect(dash.memberLoads.length).toBeGreaterThan(0);
  });

  it('classifies collaboration roles once per task and reads released task snapshots', () => {
    const draft = blankCampaign('协同分类');
    const root = blankTask('collab-root');
    root.title = '根任务';
    root.pm = '李四（家人）';
    root.acceptor = '李四（家人）';
    root.due = '2027-01-01';
    root.stakeholders = [
      { name: '李四（家人）', note: '对齐' },
      { name: '李四', note: '对齐' },
      { name: '李四', note: '补充' },
      { name: '', note: '不应匹配' },
    ];
    root.collaborators = [{ name: '李四（同事）', note: '协同' }];
    root.support = [{ name: '李四', note: '资源' }];

    const nested = blankTask('collab-nested');
    nested.title = '嵌套任务';
    nested.due = '2027-02-01';
    nested.collaborators = [{ name: '李四（家人）', note: '嵌套协同' }];
    root.subtasks = [nested];

    const battle = blankBattle('collab-battle');
    battle.tasks = [root];
    draft.battles = [battle];

    const released = finalizeRelease(draft, '定稿', '2027-01-01');
    released.execution!.reviewDate = '2027-01-15';
    released.battles[0].tasks[0].stakeholders.push({ name: '李四', note: '仅在修订稿' });
    const liveOnly = blankTask('collab-live-only');
    liveOnly.collaborators = [{ name: '李四', note: '仅在修订稿' }];
    released.battles[0].tasks.push(liveOnly);

    const wb = buildPersonalWorkbench([released], '李四（本人）');
    expect(wb.myCollaborations.map(({ task }) => task.id)).toEqual(['collab-root', 'collab-nested']);
    expect(wb.myCollaborations[0].participation).toEqual([
      { role: 'stakeholders', note: '对齐；补充' },
      { role: 'collaborators', note: '协同' },
      { role: 'support', note: '资源' },
    ]);
    expect(wb.myCollaborations[1].participation).toEqual([
      { role: 'collaborators', note: '嵌套协同' },
    ]);
    expect(wb.myTasks.map(({ task }) => task.id)).toContain('collab-root');
    expect(wb.myAcceptances.map(({ task }) => task.id)).toContain('collab-root');
  });

  it('aggregates owned and collaboration task progress by release and status', () => {
    const person = '李四（本人）';
    const draft = blankCampaign('进度草稿');
    const draftTask = blankTask('progress-draft');
    draftTask.pm = person;
    draftTask.acceptor = person;
    draftTask.due = '2027-01-01';
    draftTask.collaborators = [{ name: person, note: '同步' }];
    const draftBattle = blankBattle('progress-draft-battle');
    draftBattle.tasks = [draftTask];
    draft.battles = [draftBattle];
    draft.execution!.reviewDate = '2027-02-01';
    // A stale execution record must not make an unreleased task executable or late.
    draft.execution!.tasks[draftTask.id] = { status: 'failed' };

    const draftWb = buildPersonalWorkbench([draft], person);
    expect(draftWb.myTasks).toHaveLength(1);
    expect(draftWb.myAcceptances).toHaveLength(1);
    expect(draftWb.myCollaborations).toHaveLength(1);
    expect(draftWb.taskProgress).toEqual({
      owned: { total: 1, draft: 1, todo: 0, doing: 0, delivered: 0, passed: 0, failed: 0, late: 0 },
      collaboration: { total: 1, draft: 1, todo: 0, doing: 0, delivered: 0, passed: 0, failed: 0, late: 0 },
      acceptance: { total: 1, draft: 1, todo: 0, doing: 0, delivered: 0, passed: 0, failed: 0, late: 0 },
    });

    const releaseDraft = blankCampaign('进度已发布');
    const releaseBattle = blankBattle('progress-release-battle');
    const statuses = [
      ['progress-todo', 'todo'],
      ['progress-doing', 'doing'],
      ['progress-delivered', 'delivered'],
      ['progress-passed', 'passed'],
      ['progress-failed', 'failed'],
    ] as const;
    for (const [id, status] of statuses) {
      const task = blankTask(id);
      task.pm = person;
      if (id === 'progress-delivered' || id === 'progress-passed' || id === 'progress-failed') {
        task.acceptor = person;
      }
      task.due = id === 'progress-todo' ? '2027-01-01' : '2027-03-01';
      if (id === 'progress-doing') {
        task.stakeholders = [{ name: person, note: '关键干系人' }];
        task.collaborators = [{ name: person, note: '协同' }];
        task.support = [{ name: person, note: '资源支持' }];
      }
      releaseBattle.tasks.push(task);
    }
    releaseDraft.battles = [releaseBattle];

    const released = finalizeRelease(releaseDraft, '定稿', '2027-01-01');
    released.execution!.reviewDate = '2027-01-15';
    for (const [id, status] of statuses) {
      released.execution!.tasks[id] = { status };
    }

    const releasedWb = buildPersonalWorkbench([released], person);
    expect(releasedWb.myTasks).toHaveLength(5);
    expect(releasedWb.myAcceptances.map(({ task }) => task.id)).toEqual([
      'progress-delivered',
      'progress-failed',
      'progress-passed',
    ]);
    // Three role entries above still produce one collaboration row for the task.
    expect(releasedWb.myCollaborations.map(({ task }) => task.id)).toEqual(['progress-doing']);
    expect(releasedWb.taskProgress).toEqual({
      owned: { total: 5, draft: 0, todo: 1, doing: 1, delivered: 1, passed: 1, failed: 1, late: 1 },
      collaboration: { total: 1, draft: 0, todo: 0, doing: 1, delivered: 0, passed: 0, failed: 0, late: 0 },
      acceptance: { total: 3, draft: 0, todo: 0, doing: 0, delivered: 1, passed: 1, failed: 1, late: 0 },
    });

    expect(buildPersonalWorkbench([], person).taskProgress).toEqual({
      owned: { total: 0, draft: 0, todo: 0, doing: 0, delivered: 0, passed: 0, failed: 0, late: 0 },
      collaboration: { total: 0, draft: 0, todo: 0, doing: 0, delivered: 0, passed: 0, failed: 0, late: 0 },
      acceptance: { total: 0, draft: 0, todo: 0, doing: 0, delivered: 0, passed: 0, failed: 0, late: 0 },
    });
  });
});

import { missingRoleTasks, taskRoleIssue, workbenchRoster } from '../src';

describe('v0.3.1 人员名单与任务缺人检查', () => {
  it('查看人员把真正的人和部门、机构、工具分开', () => {
    const { people, units } = workbenchRoster(seedStore().campaigns);
    expect(people).toContain('陈然');
    expect(people).toContain('林静');
    expect(units).toContain('12306 与地图App');
    expect(units).toContain('公司行政部');
    expect(people).not.toContain('信用卡积分');
    // 同时出现在两边的名字只算人
    expect(units.some((name) => people.includes(name))).toBe(false);
  });

  it('识别缺负责人、缺验收人和验收人与负责人相同', () => {
    const task = blankTask();
    expect(taskRoleIssue({ ...task, pm: '', acceptor: '林静' })).toBe('缺负责人');
    expect(taskRoleIssue({ ...task, pm: '陈然（本人）', acceptor: '' })).toBe('缺验收人');
    expect(taskRoleIssue({ ...task, pm: '陈然（本人）', acceptor: '陈然' })).toBe('验收人与负责人相同');
    expect(taskRoleIssue({ ...task, pm: '陈然', acceptor: '林静' })).toBe('');
  });

  it('只检查已定稿战役，且每项任务只出现一次', () => {
    const [health, travel] = seedStore().campaigns;
    const missing = missingRoleTasks(health);
    expect(missing.map((m) => m.task.title)).toContain('改为每周三天骑车通勤');
    expect(new Set(missing.map((m) => m.task.id)).size).toBe(missing.length);
    expect(missingRoleTasks(travel)).toEqual([]);
  });
});

describe('acceptance rules', () => {
  const user = (name: string, role: 'admin' | 'bp' | 'owner' | 'member') => ({ id: name, email: `${name}@x`, name, role, department: '' });
  const health = () => seedStore().campaigns[0];
  const accept = (model: ReturnType<typeof health>, taskId: string, by: string, verdict: 'passed' | 'failed' | 'conditional', kind: 'accept' | 'review' = 'accept') => {
    const next = clone(model);
    const rec = next.execution!.tasks[taskId] || {};
    const list = rec.acceptances || [];
    next.execution!.tasks[taskId] = {
      ...rec,
      status: verdict === 'failed' ? 'failed' : 'passed',
      result: '意见',
      acceptances: [...list, { id: `a${list.length}`, kind, round: 1, verdict, opinion: '意见', by, byRole: '', at: '2027-04-15' }],
    };
    return next;
  };

  it('finds the upper-level owner from the parent task or the strategy', () => {
    const snap = health().release!.snapshot!;
    expect(taskAuthority(snap, 'task-1-2')?.upper).toBe('陈然（本人）'); // 子任务 → 上级任务负责人
    expect(taskAuthority(snap, 'task-1-2')?.upperFrom).toBe('上级任务');
    expect(taskAuthority(snap, 'task-4')?.upper).toBe('陈然（本人）'); // S 下的任务 → S 负责人
    expect(taskAuthority(snap, 'task-h2-1')?.upper).toBe('王磊（跑团教练）'); // 下级 S 下的任务 → 下级 S 负责人
  });

  it('never lets anyone accept a task they own, commander included', () => {
    const auth = taskAuthority(health().release!.snapshot!, 'task-4')!;
    expect(acceptRolesOf(auth, '陈然', 'admin')).toEqual([]);
    expect(acceptRolesOf(auth, '王磊', 'member')).toEqual(['acceptor']);
    expect(acceptRolesOf(auth, '小周', 'bp')).toEqual(['bp']);
    expect(eligibleAcceptors(auth).map((item) => item.name)).toEqual(['王磊（跑团教练）']);
  });

  it('validates acceptance changes on the server side', () => {
    const base = health();
    // 指定验收人可以验收已交付的任务
    expect(authorizeCampaignUpdate(user('王磊', 'member'), base, accept(base, 'task-h2-1', '王磊', 'passed')).ok).toBe(false); // 王磊是负责人
    expect(authorizeCampaignUpdate(user('陈然', 'owner'), base, accept(base, 'task-h2-1', '陈然', 'passed')).ok).toBe(true);
    // 上一层负责人可以验收子任务
    expect(authorizeCampaignUpdate(user('陈然', 'owner'), base, accept(base, 'task-1-2-1', '陈然', 'passed')).ok).toBe(true);
    // 不在范围内的人不行；记录必须是本人
    expect(authorizeCampaignUpdate(user('小王', 'member'), base, accept(base, 'task-5', '小王', 'passed')).ok).toBe(false);
    expect(authorizeCampaignUpdate(user('小周', 'bp'), base, accept(base, 'task-5', '王磊', 'passed')).ok).toBe(false);
    expect(authorizeCampaignUpdate(user('小周', 'bp'), base, accept(base, 'task-5', '小周', 'passed')).ok).toBe(true);
    // 绕过验收直接把状态改成通过，拒绝
    const direct = clone(base);
    direct.execution!.tasks['task-5'] = { ...direct.execution!.tasks['task-5'], status: 'passed' };
    expect(authorizeCampaignUpdate(user('小周', 'bp'), base, direct).ok).toBe(false);
    // 复核只能主帅或 BP
    const accepted = accept(base, 'task-5', '小周', 'passed');
    expect(authorizeCampaignUpdate(user('王磊', 'member'), accepted, accept(accepted, 'task-5', '王磊', 'failed', 'review')).ok).toBe(false);
    expect(authorizeCampaignUpdate(user('小周', 'bp'), accepted, accept(accepted, 'task-5', '小周', 'failed', 'review')).ok).toBe(true);
    // 已通过的任务不能被负责人改回进行中
    const undo = clone(accepted);
    undo.execution!.tasks['task-5'] = { ...undo.execution!.tasks['task-5'], status: 'doing' };
    expect(authorizeCampaignUpdate(user('小王', 'member'), accepted, undo).ok).toBe(false);
    // 记录只能追加
    const erased = clone(accepted);
    erased.execution!.tasks['task-5'] = { ...erased.execution!.tasks['task-5'], acceptances: [] };
    expect(authorizeCampaignUpdate(user('小周', 'bp'), accepted, erased).ok).toBe(false);
  });
});
