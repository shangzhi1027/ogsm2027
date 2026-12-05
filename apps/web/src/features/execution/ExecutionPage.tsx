import React, { useEffect, useMemo } from 'react';
import {
  execIndexOf,
  flatExecEntries,
  formatDate,
  goalPace,
  goalProgress,
  HANDOFF_STATUS,
  MEASURE_JUDGE,
  problemsOf,
  problemText,
  refDate,
  rowsOf,
  statsOf,
  TASK_STATUS,
  taskState,
  unitText,
  acceptanceRounds,
  acceptRolesOf,
  canReviewAs,
  latestAcceptance,
  taskAuthority,
} from '@ogsmt/domain';
import type { ExecBattleNode, ExecLowerNode, ExecStats, ExecTaskRow, Goal, TaskExecutionRecord } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { Chip, NodeTag, OrText } from '../../components/ui';
import './ExecutionPage.css';

export function ExecutionPage() {
  const store = useCampaignStore((s) => s.store);
  const focus = useCampaignStore((s) => s.focus);
  const feedbackHighlightKey = useCampaignStore((s) => s.feedbackHighlightKey);
  const setMode = useCampaignStore((s) => s.setMode);
  const setFocus = useCampaignStore((s) => s.setFocus);
  const setReviewDate = useCampaignStore((s) => s.setReviewDate);
  const openDrawer = useCampaignStore((s) => s.openDrawer);
  const currentUser = useCampaignStore((s) => s.currentUser);

  const model = store.campaigns[store.active];
  const idx = useMemo(() => execIndexOf(model), [model]);

  useEffect(() => {
    if (!feedbackHighlightKey) return;
    const el = document.querySelector(`[data-focus="${CSS.escape(feedbackHighlightKey)}"]`);
    if (el) {
      el.classList.add('is-focus', 'is-flash');
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [feedbackHighlightKey, focus]);

  if (!idx || !model.release?.snapshot) {
    return (
      <div className="view-wrap exec-wrap">
        <header className="exec-view-head">
          <div className="exec-view-title">
            <h1><NodeTag text="O" /> {model.campaign.title || '未命名战役'}</h1>
          </div>
        </header>
        <div className="exec-empty">
          <p>战役定稿后即可回填执行进度和验收结果。</p>
          <button type="button" className="button primary small" onClick={() => setMode('decode')}>
            前往战役解码
          </button>
        </div>
      </div>
    );
  }

  const r = model.release;
  const { snap, top, nodes } = idx;
  const exec = model.execution || { reviewDate: '', goals: {}, measures: {}, tasks: {} };
  // 复核按钮只给主帅和战略 BP；离线模式不区分身份
  const canReview = (taskId: string) => {
    if (!currentUser) return true;
    const auth = taskAuthority(snap, taskId);
    return Boolean(auth) && canReviewAs(acceptRolesOf(auth!, currentUser.name, currentUser.role));
  };

  const StatTiles = ({ s, scope }: { s: ExecStats; scope: string }) => (
    <div className="exec-stats">
      <div className="exec-stat">
        <span>关键任务 T</span>
        <b>{s.total}</b>
        <small>{scope}</small>
      </div>
      <div className="exec-stat" data-tone="blue">
        <span>已交付</span>
        <b>{s.delivered}</b>
        <small>{s.pending ? `其中 ${s.pending} 项待验收` : '交付后等验收'}</small>
      </div>
      <div className="exec-stat" data-tone="green">
        <span>验收通过</span>
        <b>{s.passed}</b>
        <small>{s.total ? `占 ${Math.round((s.passed / s.total) * 100)}%` : '—'}</small>
      </div>
      <div className="exec-stat" data-tone={s.late ? 'red' : undefined}>
        <span>逾期未交</span>
        <b>{s.late}</b>
        <small>截至 {formatDate(refDate(model))}</small>
      </div>
      <div className="exec-stat" data-tone={s.failed ? 'red' : undefined}>
        <span>验收未通过</span>
        <b>{s.failed}</b>
        <small>{s.failed ? '需要整改或调整' : '暂无不通过'}</small>
      </div>
    </div>
  );

  const GoalCard = ({ goal, code }: { goal: Goal; code: string }) => {
    const rec = exec.goals[goal.id] || {};
    const progress = goalProgress(goal, rec);
    const pace = goalPace(goal, model, progress);
    return (
      <article className="exec-goal-card" data-focus={`goal:${goal.id}`}>
        <div className="exec-goal-card-head exec-goal-card-row">
          <span className="node-tag exec-tag-goal">{code}</span>
          <strong>{goal.title}</strong>
          {pace && (
            <Chip
              text={pace.behind ? '落后进度' : '进度正常'}
              tone={pace.behind ? 'red' : 'green'}
            />
          )}
          <button
            type="button"
            className="button quiet small"
            onClick={() => openDrawer({ type: 'exec-edit', kind: 'goal', id: goal.id })}
          >
            回填
          </button>
        </div>
        <div className="exec-goal-figures exec-goal-card-row">
          <span>
            <small>实际 </small>
            <span className="exec-actual">
              {rec.actual ? unitText(rec.actual, goal.unit) : <span className="muted">待回填</span>}
            </span>
          </span>
          <span>
            <small>基线 → 目标 </small>
            {unitText(goal.baseline, goal.unit) || '—'} → {unitText(goal.target, goal.unit) || '—'}
          </span>
        </div>
        <div
          className={`exec-goal-progress exec-goal-card-row${progress === null ? ' is-empty' : ''}`}
          aria-hidden={progress === null ? true : undefined}
        >
          {progress !== null && (
            <div className="exec-bar" role="img" aria-label={`达成进度 ${Math.round(progress * 100)}%`}>
              <i style={{ width: `${(progress * 100).toFixed(1)}%` }} />
            </div>
          )}
        </div>
        <div className="exec-goal-foot exec-goal-card-row">
          <span>
            {progress !== null
              ? `达成进度 ${Math.round(progress * 100)}%${pace ? `（按时间应达 ${Math.round(pace.expected * 100)}%）` : ''} · `
              : ''}
            {rec.date ? `${formatDate(rec.date)} 出数` : '暂无出数记录'}
          </span>
          <span>
            出数人 <OrText value={goal.dataOwner} placeholder="待定" /> · 期限{' '}
            {formatDate(goal.deadline)}
          </span>
        </div>
        {rec.note ? (
          <p className="exec-note exec-goal-card-note exec-goal-card-row">
            <span>说明</span>
            {rec.note}
          </p>
        ) : (
          <div className="exec-goal-card-note exec-goal-card-note-empty exec-goal-card-row" aria-hidden="true" />
        )}
      </article>
    );
  };

  const GoalLine = ({ goal, code, prefix = '' }: { goal: Goal; code: string; prefix?: string }) => {
    const rec = exec.goals[goal.id] || {};
    const progress = goalProgress(goal, rec);
    const pace = goalPace(goal, model, progress);
    return (
      <div className="exec-goal-line" data-focus={`goal:${goal.id}`}>
        <span className="node-tag exec-tag-goal">{prefix + code}</span>
        <strong>{goal.title}</strong>
        {pace && (
          <Chip text={pace.behind ? '落后进度' : '进度正常'} tone={pace.behind ? 'red' : 'green'} />
        )}
        <span className="exec-kv">
          <small>基线 → 目标</small>
          {unitText(goal.baseline, goal.unit) || '—'} → {unitText(goal.target, goal.unit) || '—'}
        </span>
        <span className="exec-kv">
          <small>实际值</small>
          <b>{rec.actual ? unitText(rec.actual, goal.unit) : <span className="muted">待回填</span>}</b>
          {rec.date && <small>{formatDate(rec.date)}</small>}
        </span>
        {progress !== null && (
          <span className="exec-kv">
            <small>达成进度</small>
            {Math.round(progress * 100)}%
            {pace && <small>按时间应达 {Math.round(pace.expected * 100)}%</small>}
          </span>
        )}
        <button
          type="button"
          className="button quiet small"
          onClick={() => openDrawer({ type: 'exec-edit', kind: 'goal', id: goal.id })}
        >
          回填 G
        </button>
        {rec.note && (
          <p className="exec-note">
            <span>说明</span>
            {rec.note}
          </p>
        )}
      </div>
    );
  };

  const TaskBar = ({ s }: { s: ExecStats }) => {
    if (!s.total) return <span className="muted">没有任务</span>;
    const pct = (n: number) => ((n / s.total) * 100).toFixed(1);
    const delivered = Math.max(0, s.delivered - s.passed - s.failed);
    return (
      <>
        <span
          className="exec-taskbar"
          role="img"
          aria-label={`通过 ${s.passed}，待验收 ${delivered}，未通过 ${s.failed}，共 ${s.total}`}
        >
          <i className="ok" style={{ width: `${pct(s.passed)}%` }} />
          <i className="wait" style={{ width: `${pct(delivered)}%` }} />
          <i className="bad" style={{ width: `${pct(s.failed)}%` }} />
        </span>
        <small>
          通过 {s.passed} / {s.total}
          {delivered ? ` · 待验收 ${delivered}` : ''}
        </small>
      </>
    );
  };

  const Scorecard = ({
    entries,
  }: {
    entries: Array<{ node: ExecBattleNode; depth: number; org: ExecLowerNode['handoff'] | null }>;
  }) => {
    if (!entries.length) return <p className="empty-state">暂无策略。</p>;
    return (
      <div className="exec-table-wrap">
        <table className="exec-table exec-scorecard exec-fixed">
          <colgroup>
            <col style={{ width: '28%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '24%' }} />
            <col style={{ width: '9%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '12%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>策略 S</th>
              <th>负责人</th>
              <th>M 实际 / 目标</th>
              <th>判断</th>
              <th>任务进度</th>
              <th>需要关注</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(({ node, depth, org }) => {
              const m = exec.measures[node.battle.id] || {};
              const judge = m.judge ? MEASURE_JUDGE[m.judge] : undefined;
              const p = problemsOf(model, node);
              const own = statsOf(model, rowsOf(node));
              const problemItems = p.count ? problemText(p).split(' · ') : [];
              return (
                <tr key={node.battle.id}>
                  <td style={{ paddingLeft: 10 + depth * 20 }}>
                    <button
                      type="button"
                      className="button text-link exec-s-link"
                      onClick={() => setFocus('battle', node.battle.id)}
                    >
                      <span className="node-tag exec-tag-s">{node.code}</span>
                      {node.battle.title}
                    </button>
                    {m.note && (
                      <span className="exec-note-mark" title={`M 说明：${m.note}`}>
                        有说明
                      </span>
                    )}
                    {org && <small>{org.team} · 下级</small>}
                  </td>
                  <td className="nowrap">
                    <OrText value={node.battle.owner} placeholder="待定" />
                  </td>
                  <td>
                    <strong>{m.actual || <span className="muted">待回填</span>}</strong>
                    <small>
                      {node.battle.measure || ''}
                      {node.battle.threshold ? ` · 目标 ${node.battle.threshold}` : ''}
                    </small>
                  </td>
                  <td>
                    {judge ? <Chip text={judge[0]} tone={judge[1]} /> : <span className="muted">—</span>}
                  </td>
                  <td className="exec-progress-cell">
                    <TaskBar s={own} />
                  </td>
                  <td>
                    {problemItems.length ? (
                      problemItems.map((item, idx) => (
                        <span className="exec-problems" key={idx}>
                          {item}
                        </span>
                      ))
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  const TaskTable = ({ rows }: { rows: ExecTaskRow[] }) => {
    if (!rows.length) {
      return (
        <>
          <p className="exec-sub">关键任务 T</p>
          <p className="empty-state">该策略暂无本级任务。</p>
        </>
      );
    }
    return (
      <>
        <p className="exec-sub">关键任务 T</p>
        <div className="exec-table-wrap">
          <table className="exec-table exec-fixed exec-task-table">
            <colgroup>
              <col style={{ width: 52 }} />
              <col style={{ width: '20%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '10%' }} />
              <col />
              <col style={{ width: '15%' }} />
              <col style={{ width: 112 }} />
            </colgroup>
            <thead>
              <tr>
                <th>编号</th>
                <th>任务</th>
                <th>负责人</th>
                <th>交付时间</th>
                <th>状态</th>
                <th>验收结果</th>
                <th>证据 / 说明</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ task, code, depth }) => {
                const { rec, status, late, lateDone } = taskState(model, task);
                const [label, tone] = TASK_STATUS[status];
                return (
                  <tr
                    key={task.id}
                    data-late={late > 0 ? 'true' : 'false'}
                    data-focus={`task:${task.id}`}
                  >
                    <td className="exec-code" style={{ paddingLeft: 10 + depth * 12 }}>
                      {code}
                    </td>
                    <td>
                      <strong>{task.title}</strong>
                      {task.deliverable && <small>交付物：{task.deliverable}</small>}
                    </td>
                    <td className="nowrap">
                      <OrText value={task.pm} placeholder="待定" />
                    </td>
                    <td className="nowrap">
                      {formatDate(task.due)}
                      {rec.doneDate && (
                        <small>
                          实际 {formatDate(rec.doneDate)}
                          {lateDone > 0 ? ` · 晚 ${lateDone} 天` : ''}
                        </small>
                      )}
                    </td>
                    <td>
                      <span className="exec-status">
                        <Chip text={label} tone={tone} />
                        {late > 0 && <Chip text={`逾期 ${late} 天`} tone="red" />}
                      </span>
                    </td>
                    <td>
                      <AcceptanceCell rec={rec} status={status} acceptor={task.acceptor} />
                    </td>
                    <td>
                      {rec.evidence ? (
                        /^https?:\/\//.test(rec.evidence) ? (
                          <a href={rec.evidence} target="_blank" rel="noopener noreferrer">
                            {rec.evidence}
                          </a>
                        ) : (
                          rec.evidence
                        )
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="exec-act">
                      <span className="acc-actions">
                        {status !== 'passed' && (
                          <button
                            type="button"
                            className="button quiet small"
                            onClick={() => openDrawer({ type: 'exec-edit', kind: 'task', id: task.id })}
                          >
                            回填
                          </button>
                        )}
                        {status === 'delivered' && (
                          <button
                            type="button"
                            className="button small"
                            onClick={() => openDrawer({ type: 'exec-edit', kind: 'task', id: task.id, intent: 'acceptance' })}
                          >
                            验收
                          </button>
                        )}
                        {(status === 'passed' || status === 'failed') && canReview(task.id) && (
                          <button
                            type="button"
                            className="button quiet small"
                            onClick={() => openDrawer({ type: 'exec-edit', kind: 'task', id: task.id, intent: 'review' })}
                          >
                            复核
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </>
    );
  };

  const StrategyBlock = ({ node, main = false }: { node: ExecBattleNode; main?: boolean }) => {
    const { battle, code, tasks, lowers } = node;
    const m = exec.measures[battle.id] || {};
    const judge = m.judge ? MEASURE_JUDGE[m.judge] : undefined;
    return (
      <article className={`exec-strategy${main ? ' exec-strategy-main' : ''}`}>
        {!main && (
          <header>
            <span className="node-tag exec-tag-s">{code}</span>
            <h3>{battle.title}</h3>
            <span className="work-note">
              负责人 <OrText value={battle.owner} placeholder="待定" />
            </span>
          </header>
        )}

        <p className="exec-sub">衡量 M</p>
        <div className="exec-table-wrap" data-focus={`measure:${battle.id}`}>
          <table className="exec-table exec-fixed">
            <thead>
              <tr>
                <th>指标</th>
                <th>现状 → 目标</th>
                <th>实际值</th>
                <th>观察日期</th>
                <th>判断</th>
                <th>说明</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>
                    <OrText value={battle.measure} placeholder="效果指标待填写" />
                  </strong>
                  <small>效果指标</small>
                </td>
                <td className="nowrap">
                  <OrText value={battle.threshold} placeholder="—" />
                </td>
                <td className="nowrap">
                  <strong>{m.actual || <span className="muted">待回填</span>}</strong>
                </td>
                <td className="nowrap" rowSpan={battle.process ? 2 : 1}>
                  {m.date ? formatDate(m.date) : <span className="muted">—</span>}
                </td>
                <td rowSpan={battle.process ? 2 : 1}>
                  {judge ? <Chip text={judge[0]} tone={judge[1]} /> : <span className="muted">—</span>}
                </td>
                <td rowSpan={battle.process ? 2 : 1}>
                  {m.note || <span className="muted">—</span>}
                </td>
                <td className="exec-act" rowSpan={battle.process ? 2 : 1}>
                  <button
                    type="button"
                    className="button quiet small"
                    onClick={() => openDrawer({ type: 'exec-edit', kind: 'measure', id: battle.id })}
                  >
                    回填 M
                  </button>
                </td>
              </tr>
              {battle.process && (
                <tr>
                  <td>
                    {battle.process}
                    <small>过程指标</small>
                  </td>
                  <td className="nowrap">—</td>
                  <td className="nowrap">
                    <strong>{m.processActual || <span className="muted">待回填</span>}</strong>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <TaskTable rows={tasks} />

        {lowers.map((lower) => (
          <div className="exec-lower" key={lower.handoff.id}>
            <p className="exec-lower-title">
              下级 · {lower.handoff.team} · 承接自 {code}
              <span className="work-note">
                承接人 <OrText value={lower.handoff.owner} placeholder="待定" />
              </span>
              {lower.handoff.status !== 'confirmed' && (
                <Chip text={HANDOFF_STATUS[lower.handoff.status]} tone="amber" />
              )}
            </p>
            {lower.groups.map(({ goal, code: gCode, battles }) => (
              <React.Fragment key={goal.id}>
                <GoalLine goal={goal} code={gCode} prefix={`${lower.handoff.team} · `} />
                {battles.map((b) => (
                  <StrategyBlock key={b.battle.id} node={b} />
                ))}
              </React.Fragment>
            ))}
            {lower.loose.map((b) => (
              <StrategyBlock key={b.battle.id} node={b} />
            ))}
          </div>
        ))}
      </article>
    );
  };

  const ReviewPicker = () => (
    <label className="exec-review">
      <span>检视日期</span>
      <input
        type="date"
        value={refDate(model)}
        onChange={(e) => setReviewDate(e.target.value)}
      />
      <small>逾期按这一天算</small>
    </label>
  );

  // Battle detail view
  if (focus.kind === 'battle' && nodes.has(focus.id)) {
    const entry = nodes.get(focus.id)!;
    const { node, group, trail, org } = entry;
    const topGroup = trail.length ? nodes.get(trail[0].battle.id)?.group : group;
    const s = statsOf(model, rowsOf(node));
    return (
      <div className="view-wrap exec-wrap">
        <header className="exec-view-head">
          <div className="exec-view-title">
            <p className="work-path">
              <button type="button" className="button text-link exec-crumb" onClick={() => setFocus('o')}>
                {snap.campaign.title || '战役'}
              </button>
              {topGroup && (
                <>
                  <span className="exec-crumb-sep">/</span>
                  <button
                    type="button"
                    className="button text-link exec-crumb"
                    onClick={() => setFocus('goal', topGroup.goal.id)}
                  >
                    {topGroup.code} {topGroup.goal.title}
                  </button>
                </>
              )}
              {trail.map((item) => (
                <React.Fragment key={item.battle.id}>
                  <span className="exec-crumb-sep">/</span>
                  <button
                    type="button"
                    className="button text-link exec-crumb"
                    onClick={() => setFocus('battle', item.battle.id)}
                  >
                    {item.code} {item.battle.title}
                  </button>
                </React.Fragment>
              ))}
            </p>
            <h1>
              <span className="node-tag exec-tag-s">{node.code}</span> {node.battle.title}
            </h1>
            <p className="exec-view-meta">
              负责人 <OrText value={node.battle.owner} placeholder="待定" />
              {org && <span>{org.team} · 下级</span>}
              {node.battle.description && (
                <span className="exec-view-desc">{node.battle.description}</span>
              )}
            </p>
          </div>
          <div className="header-actions">
            <ReviewPicker />
          </div>
        </header>

        {group && (
          <section className="exec-block">
            <h3 className="exec-block-title">服务的目标</h3>
            <GoalLine goal={group.goal} code={group.code} prefix={org ? `${org.team} · ` : ''} />
          </section>
        )}

        <StatTiles s={s} scope={node.lowers.length ? '含子任务和下级' : '含子任务'} />
        <StrategyBlock node={node} main />
      </div>
    );
  }

  // Goal view
  if (focus.kind === 'goal') {
    const group = top.groups.find((g) => g.goal.id === focus.id);
    if (group) {
      const s = statsOf(model, group.battles.flatMap(rowsOf));
      return (
        <div className="view-wrap exec-wrap">
          <header className="exec-view-head">
            <div className="exec-view-title">
              <p className="work-path">
                <button type="button" className="button text-link exec-crumb" onClick={() => setFocus('o')}>
                  {snap.campaign.title || '战役'}
                </button>
              </p>
              <h1>
                <span className="node-tag exec-tag-goal">{group.code}</span> {group.goal.title}
              </h1>
              <p className="exec-view-meta">
                口径 <OrText value={group.goal.method} />
                <span>
                  出数人 <OrText value={group.goal.dataOwner} placeholder="待定" />
                </span>
                <span>期限 {formatDate(group.goal.deadline)}</span>
              </p>
            </div>
            <div className="header-actions">
              <ReviewPicker />
            </div>
          </header>
          <div className="exec-goal-cards exec-goal-single">
            <GoalCard goal={group.goal} code={group.code} />
          </div>
          <StatTiles s={s} scope="这个 G 下的策略" />
          <section className="exec-block">
            <h3 className="exec-block-title">
              支撑这个目标的策略
            </h3>
            <Scorecard entries={flatExecEntries(group.battles)} />
          </section>
        </div>
      );
    }
  }

  // O overview
  const topNodes = [...top.groups.flatMap((g) => g.battles), ...top.loose];
  const allStats = statsOf(model, topNodes.flatMap(rowsOf));

  return (
    <div className="view-wrap exec-wrap">
      <header className="exec-view-head">
        <div className="exec-view-title">
          <h1>
            <NodeTag text="O" /> {snap.campaign.title || '未命名战役'}
          </h1>
          <p className="exec-view-meta">
            主帅 <OrText value={snap.campaign.owner} placeholder="待定" />
            <span>截止 {formatDate(snap.campaign.deadline)}</span>
            <span>
              按 v{r.version} 跟进（{formatDate(r.date)} 定稿）
              {r.status === 'revising' ? ' · 解码修订中，新版定稿后切换' : ''}
            </span>
          </p>
        </div>
        <div className="header-actions">
          <ReviewPicker />
        </div>
      </header>

      <StatTiles s={allStats} scope="含子任务和下级" />

      <section className="exec-block">
        <h3 className="exec-block-title">
          目标达成 G <span>共 {top.groups.length} 个 G</span>
        </h3>
        <div className="exec-goal-cards">
          {top.groups.length ? (
            top.groups.map(({ goal, code }) => <GoalCard key={goal.id} goal={goal} code={code} />)
          ) : (
            <p className="empty-state">当前定稿版本暂无目标。</p>
          )}
        </div>
      </section>

      <section className="exec-block">
        <h3 className="exec-block-title">
          策略达成一览
        </h3>
        {top.groups.map((group) => (
          <React.Fragment key={group.goal.id}>
            <p className="exec-group-label">
              <span className="node-tag exec-tag-goal">{group.code}</span>
              {group.goal.title}
            </p>
            <Scorecard entries={flatExecEntries(group.battles)} />
          </React.Fragment>
        ))}
        {top.loose.length > 0 && (
          <>
            <p className="exec-group-label">未挂 G 的策略</p>
            <Scorecard entries={flatExecEntries(top.loose)} />
          </>
        )}
      </section>
    </div>
  );
}

function AcceptanceCell({ rec, status, acceptor }: { rec: TaskExecutionRecord; status: string; acceptor?: string }) {
  const last = latestAcceptance(rec);
  if (status === 'delivered') {
    const rounds = acceptanceRounds(rec);
    return (
      <span className="muted">
        待 {acceptor || '验收人'} 验收{rounds > 0 ? `（第 ${rounds + 1} 轮）` : ''}
      </span>
    );
  }
  if (status !== 'passed' && status !== 'failed') {
    if (last?.verdict === 'failed') {
      return (
        <span className="acc-cell">
          <span className="muted">上轮未通过，整改中</span>
          <small>{last.by} · {formatDate(last.at)}</small>
        </span>
      );
    }
    return <span className="muted">—</span>;
  }
  if (!last) {
    return (
      <span className="acc-cell">
        {rec.result || <span className="muted">未填写验收意见</span>}
        <small>历史记录 · 未留验收人</small>
      </span>
    );
  }
  return (
    <span className="acc-cell">
      <span>
        {last.verdict === 'conditional' && <Chip text="有条件" tone="green" />} {last.opinion || <span className="muted">无意见</span>}
      </span>
      <small>
        {last.kind === 'review' ? '复核' : `第 ${last.round} 轮`} · {last.by} · {formatDate(last.at)}
      </small>
    </span>
  );
}
