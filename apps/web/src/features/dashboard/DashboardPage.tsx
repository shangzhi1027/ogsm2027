import React, { useEffect, useMemo, useState } from 'react';
import {
  MEASURE_JUDGE,
  buildPortfolioDashboard,
  canReleaseCampaign,
  computeFeedbackItems,
  ctxIndexOf,
  ensureKnowledge,
  execIndexOf,
  formatDate,
  goalPace,
  goalProgress,
  indexTree,
  issues,
  isoToday,
  missingRoleTasks,
  problemText,
  problemsOf,
  refDate,
  shortName,
  taskBattleId,
  taskState,
  unitText,
  type FocusTarget,
} from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { Chip, NodeTag, RingGauge } from '../../components/ui';
import './DashboardPage.css';

// 驾驶舱：以关键战役为基准。
// 上面一排对比所有战役；下面是选中战役的简报：执行情况、指标达成、需要拍板、策略与任务进展、人的现状。
// 选中的战役就是全站当前战役（左侧栏、执行评价、知识库同一个），所有数字都用这些页面共用的领域计算。

type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'blue';
type GoalState = 'ok' | 'behind' | 'done' | 'empty';
type PortfolioCard = ReturnType<typeof buildPortfolioDashboard>['cards'][number];

// 叫法与执行评价页一致
const GOAL_STATE: Record<GoalState, [string, Tone]> = {
  done: ['已达成', 'green'],
  ok: ['进度正常', 'green'],
  behind: ['落后进度', 'red'],
  empty: ['待回填', 'neutral'],
};
const FEEDBACK_RANK: Record<string, number> = { 'G 落后进度': 1, 验收未通过: 2, 已延期: 3, 'M 未达标': 4, 'M 待观察': 6 };

const pct = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`);

function stageOf(card: PortfolioCard): [string, Tone] {
  if (card.releaseStatus === 'revising') return [`v${card.releaseVersion} 修订中`, 'amber'];
  if (card.released) return [`执行中 · v${card.releaseVersion}`, card.health === 'risk' ? 'red' : 'green'];
  return ['解码中', 'neutral'];
}

interface Decision {
  key: string;
  rank: number;
  label: string;
  tone: Tone;
  code: string;
  title: string;
  text: string;
  kind: 'feedback' | 'blocker' | 'handoff';
  open: () => void;
}

interface Person {
  name: string;
  pm: number;
  open: number;
  late: number;
  acceptor: number;
  awaiting: number;
  battles: number;
}

export function DashboardPage() {
  const store = useCampaignStore((s) => s.store);
  const bootstrapReady = useCampaignStore((s) => s.bootstrapReady);
  const backendMode = useCampaignStore((s) => s.backendMode);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const switchCampaign = useCampaignStore((s) => s.switchCampaign);
  const jumpToCampaignNode = useCampaignStore((s) => s.jumpToCampaignNode);
  const openFeedbackInExec = useCampaignStore((s) => s.openFeedbackInExec);
  const openWorkbenchFor = useCampaignStore((s) => s.openWorkbenchFor);
  const setMode = useCampaignStore((s) => s.setMode);
  const [showAll, setShowAll] = useState(false);

  const onlineUser = backendMode === 'online' ? currentUser : null;

  // 当前账号能看的战役；index 是它在全部战役里的位置，切换和跳转都用它
  const portfolio = useMemo(() => {
    const visible = store.campaigns
      .map((model, index) => ({ model, index }))
      .filter(({ model }) => canReleaseCampaign(onlineUser, model))
      // 反馈计算会更新追踪标记，驾驶舱只在副本上计算。
      .map(({ model, index }) => ({ model: structuredClone(model), index }));
    const { cards } = buildPortfolioDashboard(visible.map(({ model }) => model));
    return visible.map(({ model, index }, i) => ({ model, index, card: cards[i] }));
  }, [onlineUser, store.campaigns]);

  const selected = portfolio.find(({ index }) => index === store.active) || portfolio[0];
  const ci = selected?.index ?? 0;
  useEffect(() => {
    if (bootstrapReady && selected && ci !== store.active) switchCampaign(ci);
  }, [bootstrapReady, selected, ci, store.active, switchCampaign]);

  const brief = useMemo(() => {
    if (!selected) return null;
    const { model } = selected;
    const exec = execIndexOf(model);
    const liveTree = indexTree(model);
    const openIssues = issues(model, liveTree);

    // 指标达成：G
    const goals = exec ? exec.top.groups.map(({ goal, code }) => {
      const rec = model.execution?.goals?.[goal.id] || {};
      const progress = goalProgress(goal, rec);
      const pace = goalPace(goal, model, progress);
      const state: GoalState = progress === null ? 'empty' : progress >= 1 ? 'done' : pace?.behind ? 'behind' : 'ok';
      return { goal, code, rec, progress, expected: pace?.expected ?? null, state };
    }) : [];

    // 策略与任务进展：第一层 S（含它的子任务和下级承接）
    const strategies = exec ? [...exec.top.groups.flatMap((g) => g.battles.map((node) => ({ node, goalCode: g.code }))), ...exec.top.loose.map((node) => ({ node, goalCode: '' }))]
      .map(({ node, goalCode }) => {
        const p = problemsOf(model, node);
        const m = model.execution?.measures?.[node.battle.id] || {};
        return { node, goalCode, p, m };
      }) : [];

    // 需要拍板：执行反馈（与侧边栏"执行反馈 · 待处理"同一个数）+ 卡点 + 待确认承接
    const decisions: Decision[] = [];
    if (exec) {
      computeFeedbackItems(model).items.filter((item) => !item.closed).forEach((item) => {
        const rank = FEEDBACK_RANK[item.source] ?? 7;
        decisions.push({
          key: item.key, rank, kind: 'feedback', label: item.source, tone: rank <= 4 ? 'red' : 'amber',
          code: item.code, title: item.title, text: item.note || item.text,
          open: () => { jumpToCampaignNode(ci, { mode: 'exec' }); openFeedbackInExec(item.key); },
        });
      });
      const ctx = ctxIndexOf(model);
      ensureKnowledge(model).records.filter((r) => r.type === 'blocker' && r.status === 'open').forEach((r) => {
        const battleId = r.kind === 'battle' ? r.target : r.kind === 'task' ? taskBattleId(exec, r.target) : '';
        const focus: FocusTarget = battleId ? { kind: 'battle', id: battleId } : { kind: 'o', id: '' };
        decisions.push({
          key: `ctx:${r.id}`, rank: 5, kind: 'blocker', label: '卡点待解决', tone: 'amber',
          code: battleId ? ctx.nodes.get(battleId)?.node.code || '' : '战役', title: r.text,
          text: r.impact ? `影响：${r.impact}` : `${formatDate(r.date)} 记录`,
          open: () => jumpToCampaignNode(ci, { mode: 'context', focus, node: battleId || 'brief' }),
        });
      });
    }
    for (const { handoff, branch } of liveTree.handoff.values()) {
      if (handoff.status !== 'submitted') continue;
      decisions.push({
        key: `handoff:${handoff.id}`, rank: 5, kind: 'handoff', label: '待确认承接', tone: 'amber',
        code: handoff.team, title: handoff.objective || '下级 O 待编制', text: `承接「${branch.battle.title}」，等待上级确认`,
        open: () => jumpToCampaignNode(ci, { mode: 'decode', tab: 'work', node: branch.battle.id, drawer: { type: 'read-handoff', id: handoff.id, battle: branch.battle.id } }),
      });
    }
    decisions.sort((a, b) => a.rank - b.rank);

    // 人的现状：这场战役里每个人身上的任务
    const people = new Map<string, Person>();
    const person = (raw?: string) => {
      const name = shortName(raw);
      if (!name) return null;
      if (!people.has(name)) people.set(name, { name, pm: 0, open: 0, late: 0, acceptor: 0, awaiting: 0, battles: 0 });
      return people.get(name)!;
    };
    const tree = exec ? indexTree(exec.snap) : liveTree;
    for (const { battle } of tree.battle.values()) { const p = person(battle.owner); if (p) p.battles += 1; }
    for (const { task } of tree.task.values()) {
      const st = exec ? taskState(model, task) : null;
      const pm = person(task.pm);
      if (pm) {
        pm.pm += 1;
        if (st && st.status !== 'passed') pm.open += 1;
        if (st && st.late > 0) pm.late += 1;
      }
      const acc = person(task.acceptor);
      if (acc) {
        acc.acceptor += 1;
        if (st?.status === 'delivered') acc.awaiting += 1;
      }
    }
    const peopleList = [...people.values()].sort((a, b) => b.late - a.late || b.awaiting - a.awaiting || b.open - a.open || b.pm - a.pm);

    // 执行中的任务缺负责人或验收人
    const missing = missingRoleTasks(model);

    return { model, exec, openIssues, goals, strategies, decisions, people: peopleList, missing, reviewDate: exec ? refDate(model) : '' };
  }, [selected, ci, jumpToCampaignNode, openFeedbackInExec]);

  if (!selected || !brief) {
    return (
      <div className="view-wrap dash-wrap">
        <header className="exec-view-head"><div className="exec-view-title"><h1>驾驶舱</h1></div></header>
        <p className="empty-state">当前账号没有可查看的关键战役。</p>
      </div>
    );
  }

  const { card, model } = { card: selected.card, model: brief.model };
  const released = card.released;
  const [stageText, stageTone] = stageOf(card);
  const feedback = brief.decisions.filter((d) => d.kind === 'feedback');
  const urgent = feedback.filter((d) => d.rank <= 4).length;
  const others = brief.decisions.length - feedback.length;
  const behind = brief.goals.filter((g) => g.state === 'behind').length;
  const onTrack = brief.goals.filter((g) => g.state === 'ok' || g.state === 'done').length;
  const passRate = card.stats.total ? Math.round((card.stats.passed / card.stats.total) * 100) : 0;
  const shown = showAll ? brief.decisions : brief.decisions.slice(0, 5);
  const maxLoad = Math.max(1, ...brief.people.map((p) => p.pm));
  const goalRate = brief.goals.length ? Math.round((onTrack / brief.goals.length) * 100) : null;
  const latePeople = brief.people.filter((p) => p.late).length;
  const peopleOkRate = brief.people.length ? Math.round(((brief.people.length - latePeople) / brief.people.length) * 100) : null;
  const goalKpiTone: Tone = !released ? 'neutral' : behind ? 'red' : brief.goals.length ? 'green' : 'neutral';
  const taskKpiTone: Tone = !released ? 'blue' : card.stats.late || card.stats.failed ? 'red' : 'green';
  const decideKpiTone: Tone = released
    ? (urgent ? 'red' : feedback.length || others ? 'amber' : 'green')
    : (brief.openIssues.length ? 'amber' : 'green');
  const peopleKpiTone: Tone = released ? (latePeople > 0 ? 'red' : brief.people.length ? 'green' : 'neutral') : 'neutral';
  const goExec = (focus: FocusTarget, node: string) => jumpToCampaignNode(ci, { mode: 'exec', focus, node });

  const verdict = released
    ? [
        brief.goals.length ? `${brief.goals.length} 个目标里 ${onTrack} 个进度正常${behind ? `，${behind} 个落后于时间进度` : ''}` : '还没有 G',
        `关键任务通过 ${card.stats.passed}/${card.stats.total}${card.stats.late ? `，逾期 ${card.stats.late}` : ''}${card.stats.failed ? `，未通过 ${card.stats.failed}` : ''}`,
        feedback.length ? `执行反馈待处理 ${feedback.length} 项${urgent ? `，其中 ${urgent} 项建议优先拍板` : ''}` : '执行反馈没有待处理的异常',
      ].join('；') + '。'
    : `还在解码，尚未定稿：已拆 ${card.stats.total} 项关键任务，还有 ${brief.openIssues.length} 项待补。定稿后开始回填执行数据。`;

  return (
    <div className="view-wrap dash-wrap ceo-dash">
      <header className="exec-view-head">
        <div className="exec-view-title">
          <h1>驾驶舱</h1>
          <p className="exec-view-meta"><span>关键战役 {portfolio.length} 场 · 点一场看它的完整简报</span></p>
        </div>
        <div className="header-actions">
          <button type="button" className="button small" onClick={() => setMode('my')}>我的工作台</button>
        </div>
      </header>

      {/* 战役对比：一场一张，选中即切换全站当前战役 */}
      <div className="ceo-strip" role="tablist" aria-label="关键战役">
        {portfolio.map(({ index, card: c }) => {
          const [st, tone] = stageOf(c);
          const flags = [c.stats.late && `逾期 ${c.stats.late}`, c.stats.failed && `未通过 ${c.stats.failed}`, c.goalSummaries.some((g) => g.behind) && 'G 落后'].filter(Boolean) as string[];
          return (
            <button key={c.id} type="button" role="tab" aria-selected={index === ci} className="ceo-tile" data-health={c.health} onClick={() => { switchCampaign(index); setShowAll(false); }}>
              <span className="ceo-tile-head">
                <NodeTag text="O" />
                <strong>{c.title}</strong>
                <span className="ceo-tile-health-dot" aria-hidden="true" />
              </span>
              <span className="ceo-tile-meta"><Chip text={st} tone={tone} /><small>主帅 {shortName(c.owner) || '待定'}</small></span>
              {c.released ? (
                <span className="ceo-tile-goals">
                  {c.goalSummaries.map((g) => (
                    <span key={g.id} className={g.behind ? 'is-behind' : ''}>{g.code} {g.progress !== null ? pct(g.progress) : '待回填'}</span>
                  ))}
                  <span>任务 {c.stats.passed}/{c.stats.total}</span>
                </span>
              ) : (
                <span className="ceo-tile-goals"><span>已拆 {c.stats.total} 项</span><span>待补 {c.openIssues}</span></span>
              )}
              <span className="ceo-tile-flags">{flags.length ? flags.map((f) => <b key={f}>{f}</b>) : <i>{c.released ? '无逾期、无未通过' : '解码中'}</i>}</span>
            </button>
          );
        })}
      </div>

      {/* 选中战役的简报 */}
      <section className="ceo-brief" data-health={card.health} aria-label={`${card.title} 简报`}>
        <header className="ceo-brief-head">
          <div className="ceo-brief-title">
            <NodeTag text="O" />
            <div>
              <h2>{card.title}</h2>
              <p>主帅 {shortName(card.owner) || '待定'} · 截止 {formatDate(card.deadline)}{brief.reviewDate ? ` · 数据截至 ${formatDate(brief.reviewDate)}` : ''}
                {brief.reviewDate && brief.reviewDate !== isoToday() && <span className="ceo-review-note" title="检视日在执行评价页修改；没有设置时按今天计算">检视日不是今天，逾期按检视日计算</span>}</p>
            </div>
            <Chip text={stageText} tone={stageTone} />
          </div>
          <div className="ceo-brief-links">
            {released && <button type="button" className="button primary small" onClick={() => goExec({ kind: 'o', id: '' }, 'brief')}>执行评价</button>}
            <button type="button" className={`button small ${released ? 'quiet' : 'primary'}`} onClick={() => jumpToCampaignNode(ci, { mode: 'decode', tab: released ? 'map' : 'work', node: 'brief' })}>战役解码</button>
            <button type="button" className="button quiet small" onClick={() => jumpToCampaignNode(ci, { mode: 'decode', tab: 'house', node: 'brief' })}>战略屋</button>
            <button type="button" className="button quiet small" onClick={() => jumpToCampaignNode(ci, { mode: 'context', focus: { kind: 'o', id: '' }, node: 'brief' })}>知识库</button>
          </div>
        </header>
        <p className="ceo-verdict-line" data-tone={card.health}>{verdict}</p>

        <div className="ceo-kpis">
          <div className="ceo-kpi" data-tone={goalKpiTone}>
            <div className="ceo-kpi-main">
              <span>指标达成</span>
              <b data-tone={!released ? '' : behind ? 'red' : 'green'}>{released ? <>{onTrack}<small> / {brief.goals.length} 个 G 正常</small></> : <>{model.goals.length}<small> 个 G 已定</small></>}</b>
              <em>{released ? (behind ? `落后 ${behind} 个` : '没有落后的目标') : '定稿后开始回填实际值'}</em>
            </div>
            <RingGauge
              percent={released ? goalRate : model.goals.length ? 100 : 0}
              label={released ? (goalRate !== null ? `${goalRate}%` : '—') : `${model.goals.length}G`}
              tone={goalKpiTone}
              size={50}
            />
          </div>
          <div className="ceo-kpi" data-tone={taskKpiTone}>
            <div className="ceo-kpi-main">
              <span>任务进展</span>
              <b data-tone={!released ? '' : card.stats.late || card.stats.failed ? 'red' : 'green'}>{released ? <>{passRate}%<small> · 通过 {card.stats.passed}/{card.stats.total}</small></> : <>{card.stats.total}<small> 项已拆</small></>}</b>
              <em>{released ? `逾期 ${card.stats.late} · 未通过 ${card.stats.failed} · 待验收 ${card.stats.pending}` : `待补 ${brief.openIssues.length} 项`}</em>
            </div>
            <RingGauge
              percent={released ? passRate : card.stats.total ? 100 : 0}
              label={released ? `${passRate}%` : `${card.stats.total}`}
              tone={taskKpiTone}
              size={50}
            />
          </div>
          {released ? (
            <div className="ceo-kpi" data-tone={decideKpiTone}>
              <div className="ceo-kpi-main">
                <span>需要拍板</span>
                <b data-tone={urgent ? 'red' : feedback.length || others ? 'amber' : 'green'}>{feedback.length}<small> 项待处理</small></b>
                <em>{urgent ? `优先 ${urgent} 项` : '没有紧急事项'}{others ? ` · 另有卡点/承接 ${others}` : ''}</em>
              </div>
              <RingGauge
                percent={feedback.length === 0 ? 100 : Math.max(12, Math.min(92, Math.round((1 - urgent / Math.max(1, feedback.length + others)) * 100)))}
                label={feedback.length === 0 ? '清零' : `${feedback.length}`}
                tone={decideKpiTone}
                size={50}
              />
            </div>
          ) : (
            <div className="ceo-kpi" data-tone={decideKpiTone}>
              <div className="ceo-kpi-main">
                <span>解码待补</span>
                <b data-tone={brief.openIssues.length ? 'amber' : 'green'}>{brief.openIssues.length}<small> 项</small></b>
                <em>{brief.openIssues.length ? '补齐后才能定稿' : '可以定稿'}</em>
              </div>
              <RingGauge
                percent={brief.openIssues.length === 0 ? 100 : 45}
                label={brief.openIssues.length === 0 ? '就绪' : `${brief.openIssues.length}`}
                tone={decideKpiTone}
                size={50}
              />
            </div>
          )}
          <div className="ceo-kpi" data-tone={peopleKpiTone}>
            <div className="ceo-kpi-main">
              <span>人的现状</span>
              <b data-tone={latePeople ? 'red' : ''}>{brief.people.length}<small> 人参与</small></b>
              <em>{(() => { const wait = brief.people.reduce((s, p) => s + p.awaiting, 0); return released ? `${latePeople} 人有逾期 · 待验收 ${wait} 项${brief.missing.length ? ` · 缺人 ${brief.missing.length} 项` : ''}` : `负责策略 ${brief.people.filter((p) => p.battles).length} 人`; })()}</em>
            </div>
            <RingGauge
              percent={released ? peopleOkRate : brief.people.length ? 100 : 0}
              label={released ? (peopleOkRate !== null ? `${peopleOkRate}%` : '—') : `${brief.people.length}人`}
              tone={peopleKpiTone}
              size={50}
            />
          </div>
        </div>

        <div className="ceo-main">
          <div className="ceo-col">
          <section className="ceo-panel">
            <h3 className="exec-block-title">指标达成 <span>{released ? '竖线是按时间应达的位置，点击看执行评价' : '解码中，显示目标值'}</span></h3>
            {released ? (
              brief.goals.length ? (
                <ul className="ceo-goals">
                  {brief.goals.map((g) => {
                    const [label, tone] = GOAL_STATE[g.state];
                    return (
                      <li key={g.goal.id}>
                        <button type="button" className="ceo-goal" data-state={g.state} onClick={() => goExec({ kind: 'goal', id: g.goal.id }, g.goal.id)}>
                          <span className="ceo-goal-name"><span className="node-tag exec-tag-goal">{g.code}</span><strong>{g.goal.title}</strong></span>
                          <span className="ceo-goal-figure"><b>{g.rec.actual ? unitText(g.rec.actual, g.goal.unit) : '待回填'}</b><small>{unitText(g.goal.baseline, g.goal.unit)} → {unitText(g.goal.target, g.goal.unit)}</small></span>
                          <span className="ceo-goal-bar">
                            <span className="ceo-track">
                              {g.progress !== null && <i style={{ width: `${(g.progress * 100).toFixed(1)}%` }} />}
                              {g.expected !== null && <em style={{ left: `${(g.expected * 100).toFixed(1)}%` }} aria-hidden="true" />}
                            </span>
                            <small>达成 {pct(g.progress)} · 应达 {pct(g.expected)}</small>
                          </span>
                          <Chip text={label} tone={tone} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="empty-state">还没有 G。</p>
            ) : (
              model.goals.length ? (
                <ul className="ceo-goals">
                  {model.goals.map((goal, i) => (
                    <li key={goal.id}>
                      <button type="button" className="ceo-goal" data-state="empty" onClick={() => jumpToCampaignNode(ci, { mode: 'decode', tab: 'work', node: goal.id })}>
                        <span className="ceo-goal-name"><span className="node-tag exec-tag-goal">G{i + 1}</span><strong>{goal.title}</strong></span>
                        <span className="ceo-goal-figure"><b>{unitText(goal.target, goal.unit) || '目标待定'}</b><small>基线 {unitText(goal.baseline, goal.unit) || '待定'}</small></span>
                        <span className="ceo-goal-bar"><small>期限 {formatDate(goal.deadline)} · 出数 {shortName(goal.dataOwner) || '待定'}</small></span>
                        <Chip text="解码中" tone="neutral" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="empty-state">还没有 G，先到解码工作区定衡量指标。</p>
            )}
          </section>
        {released && (
          <section className="ceo-panel ceo-flat">
            <h3 className="exec-block-title">策略与任务进展 <span>每条 S 含子任务和下级承接；点击看这条策略的执行</span></h3>
            <div className="exec-table-wrap">
              <table className="exec-table ceo-table">
                <thead><tr><th>策略 S</th><th>负责人</th><th>M 实际 / 目标</th><th>任务进展</th><th>需关注</th></tr></thead>
                <tbody>
                  {brief.strategies.map(({ node, goalCode, p, m }) => {
                    const judge = m.judge ? MEASURE_JUDGE[m.judge] : null;
                    const total = p.total || 1;
                    return (
                      <tr key={node.battle.id} data-risk={p.count > 0 || undefined}>
                        <td>
                          <button type="button" className="button text-link ceo-campaign" onClick={() => goExec({ kind: 'battle', id: node.battle.id }, node.battle.id)}>
                            <span className="node-tag exec-tag-s">{node.code}</span>{node.battle.title}
                          </button>
                          <small>{goalCode ? `支撑 ${goalCode}` : '待挂 G'}{node.lowers.length ? ` · 下级承接 ${node.lowers.length}` : ''}</small>
                        </td>
                        <td className="nowrap">{shortName(node.battle.owner) || '待定'}</td>
                        <td>
                          <span className="ceo-m"><b>{m.actual || '待回填'}</b>{judge && <Chip text={judge[0]} tone={judge[1]} />}</span>
                          <small>{node.battle.measure} · {node.battle.threshold}</small>
                        </td>
                        <td className="ceo-task-cell">
                          <span>通过 {p.passed}/{p.total}{p.pending ? ` · 待验收 ${p.pending}` : ''}</span>
                          <span className="exec-taskbar">
                            <i className="ok" style={{ width: `${((p.passed / total) * 100).toFixed(1)}%` }} />
                            <i className="wait" style={{ width: `${((p.pending / total) * 100).toFixed(1)}%` }} />
                            <i className="bad" style={{ width: `${((p.failed / total) * 100).toFixed(1)}%` }} />
                          </span>
                        </td>
                        <td>
                          {problemText(p).split(' · ').filter(Boolean).map((t) => <span className="exec-problems ceo-flag" key={t}>{t}</span>)}
                          {(() => { const n = brief.missing.filter((m) => m.battleId === node.battle.id || node.lowers.some((l) => [...l.groups.flatMap((g) => g.battles), ...l.loose].some((b) => b.battle.id === m.battleId))).length; return n ? <span className="ceo-flag ceo-flag-soft">缺人 {n}</span> : null; })()}
                          {!p.count && !brief.missing.some((m) => m.battleId === node.battle.id) && <span className="muted">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
          </div>

          <section className="ceo-panel ceo-decide">
            <h3 className="exec-block-title">{released ? '需要拍板' : '解码待补'} <span>{released ? `执行反馈待处理 ${feedback.length} 项${others ? `，卡点/承接 ${others} 项` : ''}` : `解码待补 ${brief.openIssues.length} 项`}</span></h3>
            {released || brief.decisions.length ? (
              brief.decisions.length ? (
                <>
                  <ol className="ceo-decisions">
                    {shown.map((d) => (
                      <li key={d.key}>
                        <button type="button" className="ceo-decision" data-rank={d.rank <= 4 ? 'high' : 'normal'} onClick={d.open}>
                          <span className="ceo-decision-head"><Chip text={d.label} tone={d.tone} /></span>
                          <strong>{d.code && <span className="ceo-decision-code">{d.code}</span>}{d.title}</strong>
                          <small>{d.text}</small>
                        </button>
                      </li>
                    ))}
                  </ol>
                  {brief.decisions.length > 5 && (
                    <button type="button" className="button quiet small ceo-more" onClick={() => setShowAll(!showAll)}>{showAll ? '收起' : `显示全部 ${brief.decisions.length} 项`}</button>
                  )}
                </>
              ) : <p className="empty-state">没有待拍板的事项。</p>
            ) : (
              <ol className="ceo-decisions">
                {brief.openIssues.slice(0, 5).map((item, i) => (
                  <li key={`${item.step}-${i}`}>
                    <button type="button" className="ceo-decision" onClick={() => jumpToCampaignNode(ci, { mode: 'decode', tab: 'work', node: item.battle || item.goal || 'brief' })}>
                      <span className="ceo-decision-head"><Chip text={`第 ${item.step} 次决定`} tone="amber" /></span>
                      <strong>{item.label}</strong>
                    </button>
                  </li>
                ))}
                {brief.openIssues.length > 5 && <li className="ceo-note">还有 {brief.openIssues.length - 5} 项，到解码工作区查看</li>}
              </ol>
            )}
          </section>
        </div>

        <section className="ceo-panel ceo-flat">
          <h3 className="exec-block-title">人的现状 <span>这场战役里每个人身上的事，按逾期、待验收排序；点击看此人的工作台</span></h3>
          {brief.missing.length > 0 && (
            <div className="ceo-missing">
              <strong>{brief.missing.length} 项执行中的任务缺人</strong>
              {brief.missing.map((m) => (
                <button key={m.task.id} type="button" className="ceo-missing-item" onClick={() => jumpToCampaignNode(ci, { mode: 'decode', tab: 'work', node: m.task.id })} title="到解码工作区补上负责人或验收人（已定稿的战役需要先发起修订）">
                  <Chip text={m.issue} tone="amber" />
                  <span>{m.sCode} › {m.code} {m.task.title}</span>
                </button>
              ))}
            </div>
          )}
          {brief.people.length ? (
            <ul className="ceo-loads">
              {brief.people.map((p) => (
                <li key={p.name}>
                  <button type="button" className="ceo-load" onClick={() => openWorkbenchFor(p.name)}>
                    <span className="ceo-load-name"><strong>{p.name}</strong><small>负责策略 {p.battles} 条 · 验收 {p.acceptor} 项</small></span>
                    <span className="ceo-load-bar">
                      <span className="ceo-track"><i data-heavy={p.pm >= 6 || undefined} style={{ width: `${((p.pm / maxLoad) * 100).toFixed(1)}%` }} /></span>
                      <small>负责 {p.pm} 项{released ? ` · 未完成 ${p.open}` : ''}</small>
                    </span>
                    <span className="ceo-load-state">
                      {p.late > 0 && <Chip text={`逾期 ${p.late}`} tone="red" />}
                      {p.awaiting > 0 && <Chip text={`待他验收 ${p.awaiting}`} tone="blue" />}
                      {!p.late && !p.awaiting && <span className="muted">{p.pm >= 6 ? '负荷偏高' : '正常'}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="empty-state">还没有分配到人。</p>}
        </section>
      </section>
    </div>
  );
}
