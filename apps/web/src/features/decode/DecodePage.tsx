import React, { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import {
  canEditDecode,
  canReleaseCampaign,
  execIndexOf,
  formatDate,
  goalCode,
  goalComparison,
  goalProgress,
  indexTree,
  issues,
  TAB_LIST,
  unitText,
} from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { Chip, NodeTag, OrText } from '../../components/ui';
import { MapView } from './MapView';
import { WorkspaceView } from './WorkspaceView';
import { OverviewView } from './OverviewView';
import { PeopleView } from './PeopleView';

const DraftView = lazy(() => import('./DraftView').then((m) => ({ default: m.DraftView })));
const HouseView = lazy(() => import('./HouseView').then((m) => ({ default: m.HouseView })));

export function DecodePage() {
  const store = useCampaignStore((s) => s.store);
  const tab = useCampaignStore((s) => s.tab);
  const briefCollapsed = useCampaignStore((s) => s.briefCollapsed);
  const execSignalOn = useCampaignStore((s) => s.execSignalOn);
  const backendMode = useCampaignStore((s) => s.backendMode);
  const currentUser = useCampaignStore((s) => s.currentUser);

  const setTab = useCampaignStore((s) => s.setTab);
  const selectNode = useCampaignStore((s) => s.selectNode);
  const setMode = useCampaignStore((s) => s.setMode);
  const setFocus = useCampaignStore((s) => s.setFocus);
  const toggleBriefCollapsed = useCampaignStore((s) => s.toggleBriefCollapsed);
  const toggleExecSignal = useCampaignStore((s) => s.toggleExecSignal);
  const openDrawer = useCampaignStore((s) => s.openDrawer);
  const reviseRelease = useCampaignStore((s) => s.reviseRelease);

  const headRef = useRef<HTMLDivElement>(null);
  const data = store.campaigns[store.active];
  const tree = useMemo(() => indexTree(data), [data]);
  const openList = useMemo(() => issues(data, tree), [data, tree]);
  const execIdx = useMemo(() => execIndexOf(data), [data]);
  const signalIdx = execSignalOn ? execIdx : null;

  const r = data.release || { status: 'draft', version: 0, date: '', history: [], snapshot: null };
  const onlineUser = backendMode === 'online' ? currentUser : null;
  const allowDecodeEdit = canEditDecode(onlineUser);
  const allowRelease = canReleaseCampaign(onlineUser, data);
  const locked = r.status === 'final' || !allowDecodeEdit;
  const { campaign, goals } = data;
  const shownGoals = goals.length > 4 ? goals.slice(0, 3) : goals;

  // 同步 html.brief-collapsed 与滚动离开视野后的 html.brief-out（驱动顶部精简总览条）
  useEffect(() => {
    const updateBriefOut = () => {
      const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar')) || 52;
      const head = headRef.current;
      const out = briefCollapsed || !head || head.getBoundingClientRect().bottom < top + 8;
      document.documentElement.classList.toggle('brief-collapsed', briefCollapsed);
      document.documentElement.classList.toggle('brief-out', out);
    };
    updateBriefOut();
    window.addEventListener('scroll', updateBriefOut, { passive: true });
    window.addEventListener('resize', updateBriefOut);
    return () => {
      window.removeEventListener('scroll', updateBriefOut);
      window.removeEventListener('resize', updateBriefOut);
      document.documentElement.classList.remove('brief-collapsed', 'brief-out');
    };
  }, [briefCollapsed, tab, data.id]);

  const handleExpandBrief = () => {
    toggleBriefCollapsed(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="view-wrap">
      {/* 固顶精简总览栏：滚出视野或点「收起总览」后滑出 */}
      <div className="o-compact-wrap">
        <div className="o-compact" role="region" aria-label="战役总览（精简）">
          <button
            type="button"
            className="oc-main"
            title="回到完整战役总览"
            onClick={handleExpandBrief}
          >
            <NodeTag text="O" />
            <strong className="oc-title">{campaign.title || '战役名称待填写'}</strong>
            <span className="oc-purpose">{campaign.purpose || '战役目的待填写'}</span>
          </button>
          <span className="oc-goals" aria-label="衡量指标">
            {goals.length ? (
              goals.map((goal) => (
                <button
                  key={goal.id}
                  type="button"
                  className="oc-goal"
                  title={goal.title}
                  onClick={() => selectNode(goal.id, tab === 'work')}
                >
                  <b>{goalCode(goal.id, data, tree)}</b>
                  <span className="oc-goal-name">{goal.title}</span>
                  <strong>{goalComparison(goal)}</strong>
                </button>
              ))
            ) : (
              <span className="oc-goal oc-goal-empty">暂无衡量指标</span>
            )}
          </span>
          {openList.length > 0 && (
            <button
              type="button"
              className="button quiet small oc-issues"
              onClick={() => openDrawer({ type: 'step', step: 0 })}
            >
              待补 {openList.length}
            </button>
          )}
          <button
            type="button"
            className="button small oc-toggle"
            onClick={handleExpandBrief}
          >
            展开总览
          </button>
        </div>
      </div>

      <div className="o-head" ref={headRef}>
        <header className="page-header">
          <div className="page-intro">
            <h1 className="page-heading">
              <NodeTag text="O" />{' '}
              <span className="page-heading-text" title={campaign.title || ''}>
                {campaign.title || '战役名称待填写'}
              </span>
            </h1>
            <p className="page-meta">
              主帅 <OrText value={campaign.owner} placeholder="待定" />
              <span>截止 {formatDate(campaign.deadline)}</span>
              <span>
                战役标签{' '}
                {campaign.source ? <b className="o-tagline">{campaign.source}</b> : '待填写'}
              </span>
            </p>
          </div>

          <div className="header-actions">
            {r.snapshot && (
              <button
                type="button"
                className="signal-toggle"
                role="switch"
                aria-checked={execSignalOn}
                title="在 G 卡片和左侧策略上显示执行结果（只读）；投屏讲解时可关闭"
                onClick={toggleExecSignal}
              >
                <span className="signal-switch" aria-hidden="true" />
                执行情况
              </button>
            )}

            <div className="release-box">
              {r.status === 'final' ? (
                <>
                  <Chip text={`已定稿 v${r.version} · ${formatDate(r.date)}`} tone="green" />
                  <button
                    type="button"
                    className="button quiet small"
                    onClick={() => openDrawer({ type: 'release-history' })}
                  >
                    定稿记录
                  </button>
                  {allowRelease && (
                    <button type="button" className="button small" onClick={reviseRelease}>
                      发起修订
                    </button>
                  )}
                </>
              ) : r.status === 'revising' ? (
                <>
                  <Chip text={`修订中 · 基于 v${r.version}`} tone="amber" />
                  {allowRelease && (
                    <>
                      <button
                        type="button"
                        className="button quiet small"
                        onClick={() => openDrawer({ type: 'release-discard' })}
                      >
                        放弃修订
                      </button>
                      <button
                        type="button"
                        className="button primary small"
                        onClick={() => openDrawer({ type: 'release-ask' })}
                      >
                        定稿 v{r.version + 1}
                      </button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <Chip text="草稿" tone="neutral" />
                  {allowRelease && (
                    <button
                      type="button"
                      className="button primary small"
                      onClick={() => openDrawer({ type: 'release-ask' })}
                    >
                      定稿
                    </button>
                  )}
                </>
              )}
            </div>

            <button
              type="button"
              className="button quiet header-issues"
              onClick={() => openDrawer({ type: 'step', step: 0 })}
            >
              {openList.length ? `待补 ${openList.length} 项` : '信息已填齐'}
            </button>

            <button
              type="button"
              className="button quiet small brief-collapse"
              aria-expanded={!briefCollapsed}
              aria-controls="brief"
              onClick={() => toggleBriefCollapsed()}
            >
              {briefCollapsed ? '展开总览' : '收起总览'}
            </button>
          </div>
        </header>

        <section className="o-brief" id="brief" aria-label="战役总览">
          <div className="ob-cell ob-purpose">
            <h2 className="ob-label">战役目的</h2>
            <p title={campaign.purpose || undefined}>
              {campaign.purpose || <span className="ob-missing">待填写：为什么打这一仗</span>}
            </p>
          </div>
          <div className="ob-cell ob-is">
            <h2>是什么</h2>
            <p title={campaign.scope || undefined}>
              {campaign.scope || <span className="ob-missing">待填写：这场战役包括什么</span>}
            </p>
          </div>
          <div className="ob-cell ob-not">
            <h2>不是什么</h2>
            <p title={campaign.exclude || undefined}>
              {campaign.exclude || <span className="ob-missing">待填写：明确不做什么</span>}
            </p>
          </div>
          <div className="ob-cell ob-success">
            <h2>成功时的样子</h2>
            <p title={campaign.success || undefined}>
              {campaign.success || <span className="ob-missing">待填写：打赢了是什么画面</span>}
            </p>
          </div>
          <div className="ob-cell ob-measure">
            <h2>
              衡量指标 <span>即战役目标 G</span>
            </h2>
            {goals.length ? (
              <ul className="ob-goals">
                {shownGoals.map((goal) => {
                  const rec = data.execution?.goals?.[goal.id] || {};
                  const knownInSnap = signalIdx?.snap.goals.some((g) => g.id === goal.id);
                  const progress = knownInSnap ? goalProgress(goal, rec) : null;
                  const signalText = rec.actual
                    ? `实际 ${unitText(rec.actual, goal.unit)}${progress === null ? '' : ` · ${Math.round(progress * 100)}%`}`
                    : '实际待回填';

                  return (
                    <li key={goal.id}>
                      <button
                        type="button"
                        className="ob-goal"
                        onClick={() => selectNode(goal.id, tab === 'work')}
                      >
                        <span className="ob-goal-head">
                          <span className="node-tag">{goalCode(goal.id, data, tree)}</span>
                          <span className="ob-goal-title">{goal.title}</span>
                          <span className="ob-goal-due">
                            {goal.deadline ? `${formatDate(goal.deadline)} 前` : ''}
                          </span>
                        </span>
                        <strong className="ob-goal-value">{goalComparison(goal)}</strong>
                      </button>
                      {knownInSnap && (
                        <>
                          <button
                            type="button"
                            className="ob-exec"
                            title="在执行评价中查看并回填"
                            onClick={() => {
                              setFocus('goal', goal.id);
                              setMode('exec');
                            }}
                          >
                            {signalText}
                          </button>
                          {progress !== null && (
                            <span className="ob-exec-bar" aria-hidden="true">
                              <i style={{ width: `${(progress * 100).toFixed(1)}%` }} />
                            </span>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
                {goals.length > shownGoals.length && (
                  <li>
                    <button
                      type="button"
                      className="button text-link ob-more"
                      onClick={() => setTab('overview')}
                    >
                      另有 {goals.length - shownGoals.length} 个 G，到完整拆解查看
                    </button>
                  </li>
                )}
              </ul>
            ) : (
              <div className="ob-measure-empty">
                <p>暂无衡量指标</p>
                {!locked && (
                  <button
                    type="button"
                    className="button small ob-add-goal"
                    onClick={() => openDrawer({ type: 'edit', kind: 'goal', id: '' })}
                  >
                    新增 G
                  </button>
                )}
              </div>
            )}
            {!locked && (
              <div className="ob-edit">
                {goals.length > 0 && (
                  <button
                    type="button"
                    className="button quiet small"
                    onClick={() => openDrawer({ type: 'edit', kind: 'goal', id: '' })}
                  >
                    新增 G
                  </button>
                )}
                <button
                  type="button"
                  className="button quiet small"
                  onClick={() => openDrawer({ type: 'edit', kind: 'campaign', id: '' })}
                >
                  编辑战役总览
                </button>
              </div>
            )}
          </div>
        </section>

        {r.status === 'final' && (
          <p className="release-banner" role="note">
            解码只读。{allowRelease && '需修改时发起修订。'}
          </p>
        )}
        {r.status === 'revising' && (
          <p className="release-banner" data-state="revising" role="note">
            修订中。执行仍按 v{r.version} 跟进，改动将在重新定稿后生效。
          </p>
        )}
      </div>

      <nav className="tabs" aria-label="工作台视图">
        {TAB_LIST.map(([key, title]) => (
          <button
            key={key}
            type="button"
            className={`button tab${tab === key ? ' active' : ''}`}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {title}
          </button>
        ))}
      </nav>

      {tab === 'map' && <MapView />}
      {tab === 'work' && <WorkspaceView />}
      {tab === 'overview' && <OverviewView />}
      {tab === 'people' && <PeopleView />}
      {tab === 'draft' && (
        <Suspense fallback={<p className="empty-state">正在加载解码稿…</p>}>
          <DraftView />
        </Suspense>
      )}
      {tab === 'house' && (
        <Suspense fallback={<p className="empty-state">正在加载战略屋…</p>}>
          <HouseView />
        </Suspense>
      )}
    </div>
  );
}
