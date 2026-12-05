import React, { useMemo, useRef, useState } from 'react';
import {
  battlesOfGoal,
  canCreateCampaign,
  canDeleteCampaign,
  canManageCampaignOrder,
  computeFeedbackItems,
  countSubtree,
  ctxCountsForBattle,
  ctxIndexOf,
  execIndexOf,
  formatDate,
  goalActualText,
  goalCode,
  goalComparison,
  indexTree,
  measureValue,
  outlineAnchor,
  problemsOf,
  problemText,
  rowsOf,
  shortName,
  skeletonOpenCounts,
  statsOf,
  unassignedBattles,
} from '@ogsmt/domain';
import type { Battle, CampaignModel, Goal } from '@ogsmt/domain';
import { useCampaignStore } from '../store/useCampaignStore';

type OrderDrop = { id: string; position: 'before' | 'after' } | null;
type OrderDrag = { id: string; pointerId: number; startY: number; moved: boolean };

type OrderedCampaign = {
  item: CampaignModel;
  index: number;
};

export function Sidebar({ data }: { data: CampaignModel }) {
  const store = useCampaignStore((s) => s.store);
  const mode = useCampaignStore((s) => s.mode);
  const focus = useCampaignStore((s) => s.focus);
  const outlineTarget = useCampaignStore((s) => s.outlineTarget);
  const execSignalOn = useCampaignStore((s) => s.execSignalOn);
  const ctxLower = useCampaignStore((s) => s.ctxLower);
  const feedbackOpen = useCampaignStore((s) => s.feedbackOpen);
  const mobileOutlineOpen = useCampaignStore((s) => s.mobileOutlineOpen);
  const backendMode = useCampaignStore((s) => s.backendMode);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const orderSaving = useCampaignStore((s) => s.orderSaving);

  const selectNode = useCampaignStore((s) => s.selectNode);
  const setFocus = useCampaignStore((s) => s.setFocus);
  const setMode = useCampaignStore((s) => s.setMode);
  const switchCampaign = useCampaignStore((s) => s.switchCampaign);
  const addCampaign = useCampaignStore((s) => s.addCampaign);
  const openDrawer = useCampaignStore((s) => s.openDrawer);
  const setFeedbackOpen = useCampaignStore((s) => s.setFeedbackOpen);
  const setMobileOutlineOpen = useCampaignStore((s) => s.setMobileOutlineOpen);
  const moveCampaign = useCampaignStore((s) => s.moveCampaign);
  const setCampaignPinned = useCampaignStore((s) => s.setCampaignPinned);

  const onlineUser = backendMode === 'online' ? currentUser : null;
  const allowCreate = canCreateCampaign(onlineUser);
  const allowDelete = canDeleteCampaign(onlineUser);
  const allowOrder = canManageCampaignOrder(onlineUser);

  const [draggedCampaignId, setDraggedCampaignId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<OrderDrop>(null);
  const orderDrag = useRef<OrderDrag | null>(null);

  const tree = useMemo(() => indexTree(data), [data]);
  const counts = useMemo(() => skeletonOpenCounts(data, tree), [data, tree]);
  const execIdx = useMemo(() => execIndexOf(data), [data]);
  const signalIdx = execSignalOn ? execIdx : null;
  const ctxIdx = useMemo(() => (mode === 'context' ? ctxIndexOf(data) : null), [data, mode]);
  const feedbackInfo = useMemo(() => {
    if (!signalIdx) return null;
    const { items } = computeFeedbackItems(data);
    const open = items.filter((i) => !i.closed).length;
    return { total: items.length, open };
  }, [data, signalIdx]);

  const anchor = outlineAnchor(outlineTarget, tree);
  const loose = unassignedBattles(data);
  const isCurrentO = mode === 'decode' ? outlineTarget === 'brief' : focus.kind === 'o';
  const isCurrentGoal = (goalId: string) =>
    mode === 'decode' ? outlineTarget === goalId : focus.kind === 'goal' && focus.id === goalId;
  const isCurrentBattle = (battleId: string) =>
    mode === 'decode'
      ? anchor === battleId
      : focus.kind === 'battle' && (focus.id === battleId || outlineAnchor(focus.id, tree) === battleId);

  const ensureCampaignMode = () => {
    if (mode === 'my' || mode === 'dashboard') setMode('decode');
  };

  const handleSelectO = () => {
    if (mode === 'my' || mode === 'dashboard') {
      setMode('decode');
      selectNode('brief');
    } else if (mode === 'decode') {
      selectNode('brief');
    } else {
      setFocus('o', '');
    }
  };

  const handleSelectGoal = (goalId: string) => {
    if (mode === 'my' || mode === 'dashboard') {
      setMode('decode');
      selectNode(goalId);
    } else if (mode === 'decode') {
      selectNode(goalId);
    } else {
      setFocus('goal', goalId);
    }
  };

  const handleSelectBattle = (battleId: string) => {
    if (mode === 'my' || mode === 'dashboard') {
      setMode('decode');
      selectNode(battleId);
    } else if (mode === 'decode') {
      selectNode(battleId);
    } else {
      setFocus('battle', battleId);
    }
  };

  const handleSwitchCampaign = (index: number) => {
    ensureCampaignMode();
    switchCampaign(index);
  };

  const orderedCampaigns = useMemo<OrderedCampaign[]>(
    () => store.campaigns.map((item, index) => ({ item, index })),
    [store.campaigns],
  );

  const activeCampaignId = store.campaigns[store.active]?.id;

  const campaignTitle = (item: CampaignModel) => item.campaign.title || '战役目的待填写';

  const sameOrderGroup = (sourceId: string, targetId: string) => {
    const source = orderedCampaigns.find(({ item }) => item.id === sourceId)?.item;
    const target = orderedCampaigns.find(({ item }) => item.id === targetId)?.item;
    return Boolean(source && target && Boolean(source.pinned) === Boolean(target.pinned));
  };

  const commitCampaignMove = async (
    campaignId: string,
    targetId: string,
    position: 'before' | 'after',
  ) => {
    if (!allowOrder || orderSaving || campaignId === targetId || !sameOrderGroup(campaignId, targetId)) return;
    try {
      await moveCampaign(campaignId, targetId, position);
    } catch {
      // The store owns persistence errors and user-facing notices.
    }
  };

  const findDropTarget = (event: React.PointerEvent, sourceId: string): OrderDrop => {
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.campaign-order-row');
    const id = row?.dataset.campaignId;
    if (!row || !id || id === sourceId || !sameOrderGroup(sourceId, id)) return null;
    const rect = row.getBoundingClientRect();
    return { id, position: event.clientY < rect.top + rect.height / 2 ? 'before' : 'after' };
  };

  const handleDragStart = (event: React.PointerEvent<HTMLButtonElement>, campaignId: string) => {
    if (!allowOrder || orderSaving || event.button !== 0 || orderDrag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    orderDrag.current = { id: campaignId, pointerId: event.pointerId, startY: event.clientY, moved: false };
  };

  const clearDrag = () => {
    orderDrag.current = null;
    setDraggedCampaignId(null);
    setDropTarget(null);
  };

  const handleDragMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = orderDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved) {
      if (Math.abs(event.clientY - drag.startY) < 4) return;
      drag.moved = true;
      setDraggedCampaignId(drag.id);
    }
    const target = findDropTarget(event, drag.id);
    setDropTarget((current) =>
      current?.id === target?.id && current?.position === target?.position ? current : target,
    );
  };

  const handleDragEnd = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = orderDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const target = drag.moved ? findDropTarget(event, drag.id) : null;
    clearDrag();
    if (target) void commitCampaignMove(drag.id, target.id, target.position);
  };

  const handleOrderHandleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, campaignId: string) => {
    if (!allowOrder || orderSaving || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    const current = orderedCampaigns.find(({ item }) => item.id === campaignId);
    if (!current) return;
    const peers = orderedCampaigns.filter(
      ({ item }) => Boolean(item.pinned) === Boolean(current.item.pinned),
    );
    const currentIndex = peers.findIndex(({ item }) => item.id === campaignId);
    const nextIndex = event.key === 'ArrowUp' ? currentIndex - 1 : currentIndex + 1;
    const target = peers[nextIndex];
    if (!target) return;
    event.preventDefault();
    void commitCampaignMove(
      campaignId,
      target.item.id || '',
      event.key === 'ArrowUp' ? 'before' : 'after',
    );
  };

  const renderCampaignOrderActions = (item: CampaignModel) => {
    if (!allowOrder || !item.id) return null;
    const title = campaignTitle(item);
    const pinned = Boolean(item.pinned);
    return (
      <>
        <button
          type="button"
          className="campaign-drag-handle"
          aria-label={`拖动「${title}」调整顺序；也可按上下箭头移动`}
          aria-keyshortcuts="ArrowUp ArrowDown"
          aria-disabled={orderSaving}
          title="拖动排序；聚焦后按 ↑/↓ 移动"
          onPointerDown={(event) => handleDragStart(event, item.id!)}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={clearDrag}
          onLostPointerCapture={clearDrag}
          onKeyDown={(event) => handleOrderHandleKeyDown(event, item.id || '')}
        >
          <span aria-hidden="true">⋮⋮</span>
        </button>
        <button
          type="button"
          className="campaign-pin-button"
          aria-label={pinned ? `取消置顶「${title}」` : `置顶「${title}」`}
          aria-pressed={pinned}
          aria-disabled={orderSaving}
          title={pinned ? '取消置顶' : '置顶战役'}
          onClick={() => {
            if (!orderSaving) void setCampaignPinned(item.id || '', !pinned).catch(() => undefined);
          }}
        >
          <span className="campaign-pin-icon" aria-hidden="true" />
        </button>
      </>
    );
  };

  const renderCampaignOrderRow = (item: CampaignModel, index: number, active: boolean) => {
    const campaignId = item.id || '';
    const pinned = Boolean(item.pinned);
    const title = campaignTitle(item);
    const dropPosition = dropTarget?.id === campaignId ? dropTarget.position : undefined;
    return (
      <div
        className="campaign-order-row"
        data-campaign-id={campaignId || undefined}
        data-active={active ? 'true' : 'false'}
        data-pinned={pinned ? 'true' : 'false'}
        data-orderable={allowOrder && Boolean(campaignId) ? 'true' : 'false'}
        data-dragging={draggedCampaignId === campaignId ? 'true' : undefined}
        data-drop-position={dropPosition}
      >
        {active ? (
          <button
            type="button"
            className="outline-link side-o"
            aria-current={isCurrentO ? 'location' : undefined}
            onClick={handleSelectO}
          >
            <span className="side-o-tag">{index + 1}</span>
            <span className="side-o-text">
              <span className="side-o-title" title={data.campaign.title || ''}>
                {data.campaign.title || '战役目的待填写'}
              </span>
              <span className="side-o-meta">{renderCampaignMeta()}</span>
            </span>
          </button>
        ) : (
          <button
            type="button"
            className="side-o side-o-other"
            onClick={() => handleSwitchCampaign(index)}
          >
            <span className="side-o-tag">{index + 1}</span>
            <span className="side-o-title" title={item.campaign.title || ''}>
              {title}
            </span>
            <span className="side-o-count">{otherCount(item)}</span>
          </button>
        )}
        {renderCampaignOrderActions(item)}
      </div>
    );
  };

  const renderCampaignMeta = () => {
    if (mode === 'exec') {
      if (!execIdx) return '尚未定稿';
      const topRows = Array.from(execIdx.nodes.values())
        .filter(({ trail }) => !trail.length)
        .flatMap(({ node }) => rowsOf(node));
      const s = statsOf(data, topRows);
      return (
        <>
          按 v{data.release?.version} 跟进 · 通过 {s.passed}/{s.total}
          {s.late > 0 && (
            <>
              {' '}
              · <b className="exec-side-late">逾期 {s.late}</b>
            </>
          )}
        </>
      );
    }
    if (mode === 'context') {
      return `资料 ${data.knowledge?.docs.length || 0} 份`;
    }
    return `主帅 ${shortName(data.campaign.owner) || '待定'} · 截止 ${formatDate(data.campaign.deadline)}`;
  };

  const otherCount = (item: CampaignModel) => {
    if (mode === 'exec') {
      return item.release?.snapshot
        ? `v${item.release.version}${item.release.status === 'revising' ? ' · 修订中' : ''}`
        : '尚未定稿';
    }
    if (mode === 'context') {
      return String(item.knowledge?.docs.length || 0);
    }
    return item.goals.length || item.battles.length
      ? `${item.goals.length}G · ${item.battles.length}S`
      : '未开始';
  };

  const renderBadges = (battleId: string, open: number) => {
    if (mode === 'exec') {
      const entry = execIdx?.nodes.get(battleId);
      if (!entry) return null;
      const p = problemsOf(data, entry.node);
      return (
        <>
          {p.total > 0 && (
            <span className="exec-side-ratio" title="验收通过 / 任务总数（含子任务和下级）">
              {p.passed}/{p.total}
            </span>
          )}
          {p.count > 0 && (
            <span className="exec-side-flag" aria-label={`需要关注 ${p.count} 项`} title={problemText(p)}>
              {p.count}
            </span>
          )}
        </>
      );
    }
    if (mode === 'context' && ctxIdx) {
      const c = ctxCountsForBattle(data, ctxIdx, battleId, ctxLower);
      if (!c) return null;
      return (
        <>
          <span className="exec-side-ratio" title="资料数（含子任务和下级）">{c.count}</span>
          {c.open > 0 && (
            <span className="ctx-side-open" aria-label={`未解决卡点 ${c.open} 个`}>
              {c.open}
            </span>
          )}
        </>
      );
    }
    const execEntry = signalIdx?.nodes.get(battleId);
    let signalEl: React.ReactNode = null;
    if (execEntry) {
      const p = problemsOf(data, execEntry.node);
      const judge = data.execution?.measures?.[battleId]?.judge;
      if (p.count > 0) {
        signalEl = (
          <span className="exec-signal" data-tone="bad" title={problemText(p)}>
            需关注 {p.count}
          </span>
        );
      } else if (judge === 'met' && p.total > 0 && p.passed === p.total) {
        signalEl = (
          <span className="exec-signal" data-tone="ok" title="M 达标，任务全部验收通过">
            达标
          </span>
        );
      }
    }
    return (
      <>
        {signalEl}
        {open > 0 && (
          <span className="side-open" aria-label={`待补 ${open} 项`}>
            {open}
          </span>
        )}
      </>
    );
  };

  const renderStrategy = (battle: Battle) => {
    const branch = tree.battle.get(battle.id);
    if (!branch) return null;
    const open = counts.get(battle.id) || 0;
    const taskCount = countSubtree([{ tasks: battle.tasks, handoffs: [] }]).tasks;
    const facts = [
      taskCount ? `关键任务 ${battle.tasks.length} 项` : '还没有关键任务',
      battle.handoffs.length ? `下级承接 ${battle.handoffs.length}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const tip = [
      `${branch.code} ${battle.title}`,
      `M：${measureValue(battle) || '待补'}`,
      facts,
      open ? `待补 ${open} 项` : '信息齐全',
    ].join('\n');

    return (
      <li key={battle.id}>
        <button
          type="button"
          className="outline-link side-strategy"
          aria-current={isCurrentBattle(battle.id) ? 'location' : undefined}
          title={tip}
          onClick={() => handleSelectBattle(battle.id)}
        >
          <span className="side-s-tag">{branch.code}</span>
          <span className="side-s-title">{battle.title}</span>
          <span className="side-s-signals">{renderBadges(battle.id, open)}</span>
        </button>
      </li>
    );
  };

  const renderGoal = (goal: Goal) => {
    const battles = battlesOfGoal(goal.id, data, tree);
    const code = goalCode(goal.id, data, tree);
    const val =
      mode === 'exec' && execIdx?.snap.goals.some((g) => g.id === goal.id)
        ? goalActualText(goal, data)
        : goalComparison(goal);

    return (
      <section className="side-goal" key={goal.id}>
        <button
          type="button"
          className="outline-link side-goal-head"
          aria-current={isCurrentGoal(goal.id) ? 'location' : undefined}
          onClick={() => handleSelectGoal(goal.id)}
        >
          <span className="side-g-tag">{code}</span>
          <span className="side-g-title">{goal.title}</span>
          <span className="side-g-value">{val}</span>
        </button>
        {battles.length ? (
          <ul className="side-strategies" role="list">
            {battles.map(renderStrategy)}
          </ul>
        ) : (
          <p className="side-empty">还没有策略</p>
        )}
      </section>
    );
  };

  return (
    <aside
      className={`sidebar${mobileOutlineOpen ? ' mobile-tree-open' : ''}`}
      id="sidebar"
      aria-label="战役结构"
    >
      <button
        type="button"
        className="button outline-mobile-toggle"
        aria-controls="sidebar-content"
        aria-expanded={mobileOutlineOpen}
        onClick={() => setMobileOutlineOpen(!mobileOutlineOpen)}
      >
        战略骨架
      </button>

      <div className="side-content" id="sidebar-content">
        <nav
          className="side-skeleton"
          aria-label="战役列表"
          aria-busy={orderSaving}
        >
          <h2 className="side-title">
            关键战役 <span>{store.campaigns.length}</span>
          </h2>
          {orderedCampaigns.map(({ item, index }) => {
            const active = activeCampaignId
              ? item.id === activeCampaignId
              : index === store.active;
            return (
              <div
                className="side-campaign"
                data-active={active ? 'true' : undefined}
                data-pinned={item.pinned ? 'true' : 'false'}
                key={item.id || index}
              >
                {renderCampaignOrderRow(item, index, active)}
                {active && (
                  <>
                    {data.goals.length ? (
                      data.goals.map(renderGoal)
                    ) : (
                      <p className="side-empty">暂无目标，可在战役解码中新增。</p>
                    )}
                    {loose.length > 0 && (
                      <section className="side-goal">
                        <p className="side-loose">待挂 G 的策略</p>
                        <ul className="side-strategies" role="list">
                          {loose.map(renderStrategy)}
                        </ul>
                      </section>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </nav>

        <div className="side-campaign-tools">
          {feedbackInfo && (
            <button
              type="button"
              className="feedback-entry"
              aria-expanded={feedbackOpen}
              data-pending={feedbackInfo.open > 0 ? 'true' : 'false'}
              onClick={() => setFeedbackOpen(!feedbackOpen)}
            >
              <span className="feedback-entry-title">执行反馈</span>
              <span className="feedback-entry-count">
                {feedbackInfo.total
                  ? feedbackInfo.open
                    ? `待处理 ${feedbackInfo.open}`
                    : '全部已关闭'
                  : '暂无'}
              </span>
            </button>
          )}
          {allowCreate && (
            <button type="button" className="button quiet small" onClick={addCampaign}>
              ＋ 新增战役
            </button>
          )}
          {store.campaigns.length > 1 && allowDelete && (
            <button
              type="button"
              className="button quiet small side-delete-campaign"
              onClick={() => openDrawer({ type: 'delete-campaign', index: store.active })}
            >
              删除当前战役
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
