import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  canEditContext,
  CTX_STAGES,
  ctxPeople,
  ctxIndexOf,
  ctxScope,
  ctxSummary,
  ctxTimeline,
  ctxWhere,
  formatDate,
  goalActualText,
  lowerNodes,
  taskState,
  unitText,
} from '@ogsmt/domain';
import type { ContextStage, TimelineItem } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { NodeTag, OrText } from '../../components/ui';
import { useCtxTask } from './ctxTaskStore';

export function ContextPage() {
  const store = useCampaignStore((s) => s.store);
  const focus = useCampaignStore((s) => s.focus);
  const ctxLower = useCampaignStore((s) => s.ctxLower);
  const setFocus = useCampaignStore((s) => s.setFocus);
  const setCtxLower = useCampaignStore((s) => s.setCtxLower);
  const openDrawer = useCampaignStore((s) => s.openDrawer);
  const notify = useCampaignStore((s) => s.notify);
  const backendMode = useCampaignStore((s) => s.backendMode);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const canEdit = canEditContext(backendMode === 'online' ? currentUser : null);
  const taskId = useCtxTask((s) => s.taskId);
  const setTaskId = useCtxTask((s) => s.setTaskId);

  const [stage, setStage] = useState<'' | ContextStage>('');
  const [openAccept, setOpenAccept] = useState<Record<string, boolean>>({});

  // 换了 O / G / S 就退出「只看一个 T」；首次打开（可能来自分享链接）不清
  const focusKey = `${store.active}:${focus.kind}:${focus.id}`;
  const lastFocus = useRef(focusKey);
  useEffect(() => {
    if (lastFocus.current !== focusKey) {
      lastFocus.current = focusKey;
      setTaskId('');
      setOpenAccept({});
    }
  }, [focusKey, setTaskId]);

  const model = store.campaigns[store.active];
  const idx = useMemo(() => ctxIndexOf(model), [model]);
  const scope = useMemo(() => ctxScope(idx, focus, ctxLower, taskId), [idx, focus, ctxLower, taskId]);
  const people = useMemo(
    () => ctxPeople(model, idx, scope, focus.kind === 'battle' ? focus.id : ''),
    [model, idx, scope, focus],
  );
  const taskRow = scope.taskId ? idx.tasks.get(scope.taskId) : undefined;
  const items = useMemo(() => ctxTimeline(model, idx, scope), [model, idx, scope]);
  const summary = useMemo(
    () => ctxSummary(model, idx, scope, items, focus),
    [model, idx, scope, items, focus],
  );
  const stages = CTX_STAGES.filter(([key]) => !stage || key === stage);

  const copyLink = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('task');
    if (scope.taskId) url.searchParams.set('task', scope.taskId);
    const text = url.toString();
    const done = () => notify('已复制本页链接，发给干系人打开就是这个范围');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => notify(`复制失败，请手动复制：${text}`));
    else notify(`请手动复制：${text}`);
  };

  const Actions = () => (
    <div className="header-actions ctx-actions">
      <button type="button" className="button small" onClick={copyLink}>
        复制本页链接
      </button>
      {canEdit && (
        <button
          type="button"
          className="button primary small"
          onClick={() => openDrawer({ type: 'ctx-doc' })}
        >
          添加资料
        </button>
      )}
    </div>
  );

  const renderHead = () => {
    if (taskRow && taskRow.battleId && idx.nodes.has(taskRow.battleId)) {
      const entry = idx.nodes.get(taskRow.battleId)!;
      const t = taskRow.task;
      const state = taskState(model, t);
      const label: Record<string, string> = { todo: '未开始', doing: '进行中', delivered: '已交付待验收', passed: '验收通过', failed: '验收未通过' };
      return (
        <header className="exec-view-head">
          <div className="exec-view-title">
            <p className="work-path">
              <button type="button" className="button text-link exec-crumb" onClick={() => setFocus('o')}>
                {model.campaign.title || '战役'}
              </button>
              <span className="exec-crumb-sep">/</span>
              <button type="button" className="button text-link exec-crumb" onClick={() => setTaskId('')}>
                {entry.org ? `${entry.org.team} · ` : ''}{entry.node.code} {entry.node.battle.title}
              </button>
            </p>
            <h1>
              <span className="node-tag exec-tag-t">{taskRow.code}</span> {t.title}
            </h1>
            <p className="exec-view-meta">
              负责人 <OrText value={t.pm} placeholder="待定" />
              <span>验收人 <OrText value={t.acceptor} placeholder="待定" /></span>
              <span>交付 {t.due ? formatDate(t.due) : '待定'}</span>
              <span>{label[state.status] || '进行中'}{state.late > 0 ? ` · 逾期 ${state.late} 天` : ''}</span>
            </p>
          </div>
          <Actions />
        </header>
      );
    }
    if (focus.kind === 'battle' && idx.nodes.has(focus.id)) {
      const { node, group, trail, org } = idx.nodes.get(focus.id)!;
      const topGroup = trail.length ? idx.nodes.get(trail[0].battle.id)?.group : group;
      const route =
        node.lowers.length && node.tasks.length
          ? '本级 + 下级'
          : node.lowers.length
            ? '交下级'
            : '本级做';
      const m = model.execution?.measures?.[node.battle.id];
      return (
        <header className="exec-view-head">
          <div className="exec-view-title">
            <p className="work-path">
              <button type="button" className="button text-link exec-crumb" onClick={() => setFocus('o')}>
                {model.campaign.title || '战役'}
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
              <span>{route}</span>
              <span>
                M <OrText value={node.battle.measure} placeholder="待填写" />
                {node.battle.threshold ? `（${node.battle.threshold}）` : ''}
                {m?.actual && (
                  <>
                    {' '}
                    · 实际 <b>{m.actual}</b>
                  </>
                )}
              </span>
            </p>
          </div>
          <Actions />
        </header>
      );
    }

    if (focus.kind === 'goal') {
      const group = idx.top.groups.find((g) => g.goal.id === focus.id);
      if (group) {
        return (
          <header className="exec-view-head">
            <div className="exec-view-title">
              <p className="work-path">
                <button type="button" className="button text-link exec-crumb" onClick={() => setFocus('o')}>
                  {model.campaign.title || '战役'}
                </button>
              </p>
              <h1>
                <span className="node-tag exec-tag-goal">{group.code}</span> {group.goal.title}
              </h1>
              <p className="exec-view-meta">
                {unitText(group.goal.baseline, group.goal.unit) || '—'} →{' '}
                {unitText(group.goal.target, group.goal.unit) || '—'}
                <span>
                  出数人 <OrText value={group.goal.dataOwner} placeholder="待定" />
                </span>
                <span>实际 {goalActualText(group.goal, model)}</span>
              </p>
            </div>
            <Actions />
          </header>
        );
      }
    }

    return (
      <header className="exec-view-head">
        <div className="exec-view-title">
          <h1>
            <NodeTag text="O" /> {model.campaign.title || '未命名战役'}
          </h1>
          <p className="exec-view-meta">
            主帅 <OrText value={model.campaign.owner} placeholder="待定" />
            <span>截止 {formatDate(model.campaign.deadline)}</span>
            {model.campaign.source && <span>{model.campaign.source}</span>}
          </p>
        </div>
        <Actions />
      </header>
    );
  };

  const renderTrace = () => {
    const upLinks: React.ReactNode[] = [];
    const downLinks: React.ReactNode[] = [];

    if (focus.kind === 'battle' && idx.nodes.has(focus.id)) {
      const { node, group, trail, org } = idx.nodes.get(focus.id)!;
      const topGroup = trail.length ? idx.nodes.get(trail[0].battle.id)?.group : group;
      upLinks.push(
        <li key="o">
          <button type="button" className="button text-link ctx-trace-link" onClick={() => setFocus('o')}>
            <NodeTag text="O" /> {model.campaign.title || '战役'}
          </button>
        </li>,
      );
      if (topGroup) {
        upLinks.push(
          <li key={topGroup.goal.id}>
            <button
              type="button"
              className="button text-link ctx-trace-link"
              onClick={() => setFocus('goal', topGroup.goal.id)}
            >
              <span className="node-tag exec-tag-goal">{topGroup.code}</span> {topGroup.goal.title}
            </button>
          </li>,
        );
      }
      trail.forEach((item) => {
        upLinks.push(
          <li key={item.battle.id}>
            <button
              type="button"
              className="button text-link ctx-trace-link"
              onClick={() => setFocus('battle', item.battle.id)}
            >
              <span className="node-tag exec-tag-s">{item.code}</span> {item.battle.title}
            </button>
          </li>,
        );
      });
      if (org && group) {
        upLinks.push(
          <li key="org-note" className="ctx-trace-note">
            {org.team} · {group.code} {group.goal.title}
          </li>,
        );
      }

      node.tasks.forEach(({ task, code, depth }) => {
        const status = taskState(model, task).status;
        const tone = status === 'passed' ? 'ok' : status === 'failed' ? 'bad' : status === 'todo' ? undefined : 'doing';
        downLinks.push(
          <li key={task.id} className="ctx-trace-task" style={{ paddingLeft: depth * 14 }}>
            <i className="ctx-dot" data-tone={tone} />
            <button
              type="button"
              className="button text-link ctx-trace-link ctx-task-link"
              aria-current={scope.taskId === task.id ? 'true' : undefined}
              title="只看这个任务的上下文"
              onClick={() => {
                setTaskId(task.id);
                window.scrollTo({ top: 0 });
              }}
            >
              <b>{code}</b> {task.title}
            </button>
          </li>,
        );
      });

      node.lowers.forEach((lower) => {
        downLinks.push(
          <li key={`note-${lower.handoff.id}`} className="ctx-trace-note">
            {lower.handoff.team} · 承接自 {node.code}
          </li>,
        );
        lowerNodes(lower).forEach((item) => {
          downLinks.push(
            <li key={item.battle.id}>
              <button
                type="button"
                className="button text-link ctx-trace-link"
                onClick={() => setFocus('battle', item.battle.id)}
              >
                <span className="node-tag exec-tag-s">{item.code}</span> {item.battle.title}
              </button>
            </li>,
          );
        });
      });
    } else if (focus.kind === 'goal') {
      const group = idx.top.groups.find((g) => g.goal.id === focus.id);
      upLinks.push(
        <li key="o">
          <button type="button" className="button text-link ctx-trace-link" onClick={() => setFocus('o')}>
            <NodeTag text="O" /> {model.campaign.title || '战役'}
          </button>
        </li>,
      );
      (group?.battles || []).forEach((item) => {
        downLinks.push(
          <li key={item.battle.id}>
            <button
              type="button"
              className="button text-link ctx-trace-link"
              onClick={() => setFocus('battle', item.battle.id)}
            >
              <span className="node-tag exec-tag-s">{item.code}</span> {item.battle.title}
            </button>
          </li>,
        );
      });
    } else {
      idx.top.groups.forEach((group) => {
        downLinks.push(
          <li key={group.goal.id}>
            <button
              type="button"
              className="button text-link ctx-trace-link"
              onClick={() => setFocus('goal', group.goal.id)}
            >
              <span className="node-tag exec-tag-goal">{group.code}</span> {group.goal.title}
            </button>
            <small>{group.battles.length} 条策略</small>
          </li>,
        );
      });
    }

    return (
      <aside className="ctx-side">
        <section className="ctx-card ctx-people">
          <h2 className="ctx-card-title">相关的人<span>{people.length} 人</span></h2>
          {people.length ? (
            <ul>
              {people.map((p) => (
                <li key={p.name}>
                  <strong>{p.name}</strong>
                  <span>{p.roles.join(' · ')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="work-note">还没有填写负责人。</p>
          )}
        </section>
        <section className="ctx-card ctx-trace">
          {upLinks.length > 0 && (
            <>
              <h2 className="ctx-card-title">上级关联</h2>
              <ul>{upLinks}</ul>
            </>
          )}
          <h2 className="ctx-card-title">下级关联</h2>
          {downLinks.length ? <ul>{downLinks}</ul> : <p className="work-note">暂无下级关联。</p>}
        </section>

        <section className="ctx-card">
          <h2 className="ctx-card-title">查看范围</h2>
          {scope.taskId && (
            <p className="work-note ctx-scope-task">
              正在只看 {taskRow?.code} 这个任务。{' '}
              <button type="button" className="button text-link" onClick={() => setTaskId('')}>
                看整条策略
              </button>
            </p>
          )}
          {!scope.taskId && (
          <label className="ctx-check">
            <input
              type="checkbox"
              checked={ctxLower}
              onChange={(e) => setCtxLower(e.target.checked)}
            />{' '}
            含下级承接
          </label>
          )}
          {!scope.taskId && (
          <p className="work-note">
            策略始终包含子任务。勾选后，同时汇总下级承接的策略和任务。
          </p>
          )}
        </section>
      </aside>
    );
  };

  return (
    <div className="view-wrap exec-wrap ctx-wrap">
      {renderHead()}

      <div className="ctx-layout">
        <div className="ctx-main">
          <section className="ctx-card ctx-summary">
            <h2 className="ctx-card-title">
              上下文摘要
              <button
                type="button"
                className="button quiet small"
                onClick={() => openDrawer({ type: 'ctx-prompt' })}
              >
                复制 AI 提示词
              </button>
            </h2>
            <dl>
              {summary.map(([label, text]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="ctx-card">
            <h2 className="ctx-card-title">
              战役时间轴<span>按阶段排列，阶段内从早到晚</span>
            </h2>
            <div className="ctx-filter" role="group" aria-label="按阶段筛选">
              <button
                type="button"
                className="ctx-chip"
                aria-pressed={stage === ''}
                onClick={() => setStage('')}
              >
                全部 {items.length}
              </button>
              {CTX_STAGES.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="ctx-chip"
                  aria-pressed={stage === key}
                  onClick={() => setStage(key)}
                >
                  {label} {items.filter((item) => item.stage === key).length}
                </button>
              ))}
            </div>

            <div className="ctx-axis">
              {stages.map(([key, label, hint]) => {
                const inStage = items.filter((item) => item.stage === key);
                return (
                  <section className="ctx-stage" key={key} data-empty={inStage.length === 0}>
                    <h3 className="ctx-stage-head">
                      <span className="ctx-stage-name">{label}</span>
                      <span className="ctx-stage-hint">{inStage.length ? `${inStage.length} 条` : `还没有材料 · 一般放${hint}`}</span>
                    </h3>
                    {inStage.length > 0 && (
                      <ol className="ctx-events">
                        {foldAccepted(inStage, Boolean(openAccept[key])).map((entry) =>
                          entry.kind === 'fold' ? (
                            <AcceptFoldRow
                              key={`fold-${key}`}
                              items={entry.items}
                              open={Boolean(openAccept[key])}
                              onToggle={() => setOpenAccept((prev) => ({ ...prev, [key]: !prev[key] }))}
                            />
                          ) : (
                            <TimelineRow
                              key={entry.item.id}
                              item={entry.item}
                              where={ctxWhere(entry.item, idx)}
                              canEdit={canEdit}
                              onEdit={() => openDrawer({ type: 'ctx-doc', id: entry.item.id })}
                            />
                          ),
                        )}
                      </ol>
                    )}
                  </section>
                );
              })}
            </div>
          </section>
        </div>

        {renderTrace()}
      </div>
    </div>
  );
}

type FoldEntry = { kind: 'item'; item: TimelineItem } | { kind: 'fold'; items: TimelineItem[] };

// 验收通过的记录合并成一行，放在第一条出现的位置；展开后原样排回时间顺序。未通过的始终单独显示。
function foldAccepted(items: TimelineItem[], open: boolean): FoldEntry[] {
  const passed = items.filter((item) => item.source === 'exec' && item.passed);
  if (passed.length < 2) return items.map((item) => ({ kind: 'item', item }));
  const out: FoldEntry[] = [];
  let placed = false;
  items.forEach((item) => {
    const isPassed = item.source === 'exec' && item.passed;
    if (isPassed && !placed) {
      out.push({ kind: 'fold', items: passed });
      placed = true;
    }
    if (!isPassed || open) out.push({ kind: 'item', item });
  });
  return out;
}

function AcceptFoldRow({ items, open, onToggle }: { items: TimelineItem[]; open: boolean; onToggle: () => void }) {
  const dates = items.map((item) => item.date).filter(Boolean).sort();
  const range = dates.length ? (dates[0] === dates[dates.length - 1] ? formatDate(dates[0]) : `${formatDate(dates[0])}–${formatDate(dates[dates.length - 1]).slice(5)}`) : '';
  return (
    <li className="ctx-event ctx-event-fold" data-tone="ok">
      <span className="ctx-event-date">{dates.length ? formatDate(dates[0]) : ''}</span>
      <i className="ctx-event-dot" aria-hidden="true" />
      <div className="ctx-event-body">
        <p className="ctx-event-title">
          <span className="ctx-event-type">验收结果</span>
          <strong>{items.length} 项任务验收通过</strong>
          <button type="button" className="button text-link ctx-fold-toggle" aria-expanded={open} onClick={onToggle}>
            {open ? '收起明细' : '展开明细'}
          </button>
        </p>
        <p className="ctx-event-meta">
          {range && <span>{range}</span>}
          <span>来自执行与评价</span>
        </p>
      </div>
    </li>
  );
}

function TimelineRow({ item, where, canEdit, onEdit }: { item: TimelineItem; where: string; canEdit: boolean; onEdit: () => void }) {
  const source = item.inherited
    ? '来自上级'
    : item.source === 'exec'
      ? '来自执行与评价'
      : item.source === 'release'
        ? '来自定稿记录'
        : '';
  const tone = item.source === 'exec' ? (item.passed ? 'ok' : 'bad') : item.source === 'release' ? 'release' : 'doc';
  return (
    <li className="ctx-event" data-tone={tone} data-inherited={item.inherited ? 'true' : undefined}>
      <span className="ctx-event-date">{item.date ? formatDate(item.date) : '日期待补'}</span>
      <i className="ctx-event-dot" aria-hidden="true" />
      <div className="ctx-event-body">
        <p className="ctx-event-title">
          <span className="ctx-event-type">{item.typeLabel}</span>
          {item.url ? (
            <a href={item.url} target="_blank" rel="noopener noreferrer">
              {item.title}
            </a>
          ) : (
            <strong>{item.title}</strong>
          )}
        </p>
        {item.note && <p className="ctx-event-note">{item.note}</p>}
        <p className="ctx-event-meta">
          <span>{where}</span>
          {item.by && <span>{item.source === 'exec' ? `验收人 ${item.by}` : item.by}</span>}
          {item.source === 'doc' && !item.url && <span>未附链接</span>}
          {source && <span>{source}</span>}
        </p>
      </div>
      {item.source === 'doc' && canEdit && !item.inherited && (
        <button type="button" className="button quiet small" onClick={onEdit}>
          编辑
        </button>
      )}
    </li>
  );
}
