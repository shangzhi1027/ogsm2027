import React, { useEffect, useMemo, useState } from 'react';
import {
  battlesOfGoal,
  formatDate,
  goalCode,
  goalComparison,
  HANDOFF_STATUS,
  indexTree,
  levelName,
  outlineAnchor,
  ROLE_NAMES,
  scopeId,
  unassignedBattles,
} from '@ogsmt/domain';
import type { Battle, Goal, Handoff, RoleKey, Task } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { Chip, NodeTag, OrText } from '../../components/ui';

export function OverviewView() {
  const store = useCampaignStore((s) => s.store);
  const outlineTarget = useCampaignStore((s) => s.outlineTarget);
  const selectNode = useCampaignStore((s) => s.selectNode);
  const openDrawer = useCampaignStore((s) => s.openDrawer);
  const data = store.campaigns[store.active];
  const tree = useMemo(() => indexTree(data), [data]);
  const loose = useMemo(() => unassignedBattles(data), [data]);

  const [activeGoalKey, setActiveGoalKey] = useState<string>('');
  const sections: Array<{ key: string; goal: Goal | null; battles: Battle[] }> = [
    ...data.goals.map((goal) => ({
      key: goal.id,
      goal,
      battles: battlesOfGoal(goal.id, data, tree),
    })),
    ...(loose.length ? [{ key: 'unassigned', goal: null, battles: loose }] : []),
  ];

  const tabbed = sections.length >= 2;
  const effectiveGoalKey =
    activeGoalKey && sections.some((s) => s.key === activeGoalKey)
      ? activeGoalKey
      : sections[0]?.key || '';

  // 当从左侧骨架或总览 G 卡片点击跳转时，自动切换到对应 G 页签并滚动定位
  useEffect(() => {
    if (!outlineTarget || outlineTarget === 'brief') return;
    const anchor = outlineAnchor(outlineTarget, tree);
    let nextKey = '';
    if (data.goals.some((g) => g.id === outlineTarget)) {
      nextKey = outlineTarget;
    } else if (anchor) {
      const topBattle = tree.battle.get(anchor)?.battle;
      if (topBattle) {
        nextKey = data.goals.some((g) => g.id === topBattle.goalId) ? topBattle.goalId : 'unassigned';
      }
    }
    if (nextKey && sections.some((s) => s.key === nextKey)) {
      setActiveGoalKey(nextKey);
      window.requestAnimationFrame(() => {
        document.getElementById(outlineTarget)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
    }
  }, [outlineTarget, data, tree]);

  const GoalCard = ({ goal }: { goal: Goal }) => {
    const owner = tree.goal.get(goal.id)?.handoff?.handoff;
    const renderVal = (val: string) => (val === '' ? '待定' : `${val}${goal.unit}`);
    return (
      <article className="goal-card" id={goal.id}>
        <div className="goal-indicator">
          {owner && <span className="goal-owner">{owner.team}</span>}
          <NodeTag text={goalCode(goal.id, data, tree)} />
          <h3>{goal.title}</h3>
        </div>
        <div className="goal-value">
          <span>{renderVal(goal.baseline)}</span>
          <span aria-label="到"> → </span>
          <strong>{renderVal(goal.target)}</strong>
        </div>
        <p><OrText value={goal.method} placeholder="口径待明确" /></p>
        <span className="muted">
          期限 {formatDate(goal.deadline)} · 出数人 <OrText value={goal.dataOwner} placeholder="待定" />
        </span>
      </article>
    );
  };

  const TaskTile = ({ task, battleId }: { task: Task; battleId: string }) => {
    const entry = tree.task.get(task.id);
    if (!entry) return null;
    const subtasks = task.subtasks || [];
    return (
      <div className="task-node">
        <article className="task-tile" id={task.id}>
          <div className="task-title">
            <span className="node-tag">{entry.code}</span>
            <button
              type="button"
              className="button item-trigger"
              onClick={() => openDrawer({ type: 'read-task', id: task.id, battle: battleId })}
            >
              {task.title}
            </button>
          </div>
          <p className="task-meta">
            <OrText value={task.deliverable} placeholder="交付物待明确" />{' '}
            <span>交付 {formatDate(task.due)}</span>
          </p>
          <div className="task-roles">
            <div className="role-preview">
              <span>负责人</span>
              <strong><OrText value={task.pm} placeholder="待定" /></strong>
            </div>
            <div className="role-preview">
              <span>验收人</span>
              <strong><OrText value={task.acceptor} placeholder="待定" /></strong>
            </div>
            {(['stakeholders', 'collaborators', 'support'] as RoleKey[]).map((key) => (
              <div className="role-preview" key={key}>
                <span>{ROLE_NAMES[key]}</span>
                <strong>
                  {task[key].length ? task[key].map((p) => p.name).join('、') : <span className="muted">未填写</span>}
                </strong>
              </div>
            ))}
          </div>
        </article>
        {subtasks.length > 0 && (
          <details className="subtask-list" data-indented={entry.path.length < 3 ? 'true' : 'false'} open>
            <summary>
              子任务 <span>{subtasks.length} 项</span>
            </summary>
            <div className="item-list">
              {subtasks.map((child) => (
                <TaskTile key={child.id} task={child} battleId={battleId} />
              ))}
            </div>
          </details>
        )}
      </div>
    );
  };

  const HandoffTile = ({ handoff, battle }: { handoff: Handoff; battle: Battle }) => {
    const tone = handoff.status === 'confirmed' ? 'green' : handoff.status === 'draft' ? 'neutral' : 'amber';
    const layer = (tree.battle.get(battle.id)?.layer || 1) + 1;
    return (
      <article className="handoff-tile" id={handoff.id}>
        <div className="task-title">
          <button
            type="button"
            className="button item-trigger"
            onClick={() => openDrawer({ type: 'read-handoff', id: handoff.id, battle: battle.id })}
          >
            {handoff.team}
          </button>
          <Chip text={HANDOFF_STATUS[handoff.status]} tone={tone} />
        </div>
        <p className="task-meta">承接人 <OrText value={handoff.owner} placeholder="待定" /></p>
        <p className="handoff-scope"><OrText value={handoff.scope} placeholder="承接范围待明确" /></p>
        {handoff.objective || handoff.goals.length ? (
          <div className="handoff-result">
            <div><NodeTag text="O" /> <OrText value={handoff.objective} /></div>
            {handoff.goals.length ? (
              handoff.goals.map((g) => (
                <div key={g.id}>
                  <NodeTag text={goalCode(g.id, data, tree)} /> {g.title}　
                  <span className="muted">{goalComparison(g)}</span>
                </div>
              ))
            ) : (
              <div><NodeTag text="G" /> <span className="muted">待编制</span></div>
            )}
          </div>
        ) : (
          <p className="handoff-scope muted">下级 O 和 G 待编制</p>
        )}
        {handoff.battles.length > 0 && (
          <div className="node-actions">
            <button
              type="button"
              className="button text-link"
              onClick={() => document.getElementById(scopeId(handoff))?.scrollIntoView({ behavior: 'smooth' })}
            >
              看{levelName(layer)}拆解
            </button>
          </div>
        )}
      </article>
    );
  };

  const ScopeBranch = ({ handoff, branchCode, layer }: { handoff: Handoff; branchCode: string; layer: number }) => {
    const lowerLoose = unassignedBattles(data, handoff);
    return (
      <details
        className="scope-branch"
        id={scopeId(handoff)}
        data-indented={layer <= 3 ? 'true' : 'false'}
        open
      >
        <summary>
          <NodeTag text="O" /> <strong>{handoff.objective || '本层 O 待编制'}</strong>
          <span className="scope-origin">
            {handoff.team} · {levelName(layer)} · 承接 {branchCode}
          </span>
        </summary>
        <div className="scope-body">
          <header className="scope-context">
            <span className="muted">
              本层 {handoff.goals.length} 个 G · {handoff.battles.length} 条策略
            </span>
            <button
              type="button"
              className="button quiet small"
              onClick={() => selectNode(scopeId(handoff), true)}
            >
              在工作区编辑
            </button>
          </header>
          {handoff.goals.map((g) => (
            <div className="scope-goal" key={g.id}>
              <GoalCard goal={g} />
              <div className="battle-list">
                {battlesOfGoal(g.id, data, tree).map((b) => (
                  <BattleBlock key={b.id} battle={b} />
                ))}
              </div>
            </div>
          ))}
          {lowerLoose.length > 0 && (
            <div className="battle-list">
              {lowerLoose.map((b) => (
                <BattleBlock key={b.id} battle={b} />
              ))}
            </div>
          )}
        </div>
      </details>
    );
  };

  const BattleBlock = ({ battle }: { battle: Battle }) => {
    const branch = tree.battle.get(battle.id);
    if (!branch) return null;
    const openGaps = battle.gaps.filter((g) => !g.taskId).length;
    return (
      <>
        <article className="battle-card" id={battle.id}>
          <header className="battle-head">
            <div>
              <NodeTag text={branch.code} />
              <div>
                <h3>{battle.title}</h3>
                {battle.description && <p>{battle.description}</p>}
              </div>
            </div>
            <button
              type="button"
              className="button quiet small read-only-only"
              onClick={() => selectNode(battle.id, true)}
            >
              在工作区编辑
            </button>
          </header>
          <div className="battle-body">
            <div className="measure-line">
              <div>
                <span className="node-label">M · 衡量</span>
                <strong><OrText value={battle.measure} placeholder="待补效果指标" /></strong>
                {battle.threshold && <span className="measure-threshold">{battle.threshold}</span>}
                {battle.process && <small className="measure-process">过程指标：{battle.process}</small>}
              </div>
              <div>
                <span className="node-label">策略负责人</span>
                <strong><OrText value={battle.owner} /></strong>
              </div>
              <div>
                <span className="node-label">资源保障与协同任务</span>
                <strong>
                  {battle.gaps.length ? (
                    `${battle.gaps.length} 项${openGaps ? ` · ${openGaps} 项待转成任务` : ' · 均已转成任务'}`
                  ) : (
                    <span className="muted">未记录</span>
                  )}
                </strong>
              </div>
            </div>

            <div className="branch-columns">
              <section className="branch">
                <header className="branch-title">
                  <h4>关键任务 T <span>{battle.tasks.length}</span></h4>
                </header>
                <div className="item-list">
                  {battle.tasks.length ? (
                    battle.tasks.map((t) => <TaskTile key={t.id} task={t} battleId={battle.id} />)
                  ) : (
                    <p className="empty-state">暂无关键任务</p>
                  )}
                </div>
              </section>

              <section className="branch">
                <header className="branch-title">
                  <h4>下级承接 <span>{battle.handoffs.length}</span></h4>
                </header>
                <div className="item-list">
                  {battle.handoffs.length ? (
                    battle.handoffs.map((h) => <HandoffTile key={h.id} handoff={h} battle={battle} />)
                  ) : (
                    <p className="empty-state">暂无下级承接</p>
                  )}
                </div>
              </section>
            </div>
          </div>
        </article>
        {battle.handoffs
          .filter((h) => h.battles.length || h.goals.length)
          .map((h) => (
            <ScopeBranch key={h.id} handoff={h} branchCode={branch.code} layer={branch.layer + 1} />
          ))}
      </>
    );
  };

  if (!sections.length) {
    return (
      <section className="view-section">
        <p className="empty-state">
          暂无目标。可在「解码工作区」添加目标、策略和任务。
        </p>
      </section>
    );
  }

  return (
    <div className="readthrough">
      {tabbed && (
        <div className="goal-tabs">
          <div className="goal-tab-list" role="tablist" aria-label="按 G 查看拆解">
            {sections.map(({ key, goal, battles }) => (
              <button
                key={key}
                type="button"
                className="goal-tab"
                role="tab"
                aria-selected={effectiveGoalKey === key}
                onClick={() => setActiveGoalKey(key)}
              >
                {goal ? (
                  <>
                    <span className="goal-tab-code">{goalCode(goal.id, data, tree)}</span>
                    <span className="goal-tab-title">{goal.title}</span>
                    <span className="goal-tab-value">{goalComparison(goal)}</span>
                    <span className="goal-tab-count">{battles.length} 条策略</span>
                  </>
                ) : (
                  <>
                    <span className="goal-tab-title">未关联目标的策略</span>
                    <span className="goal-tab-count">{battles.length} 条</span>
                  </>
                )}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="button quiet small goal-tabs-edit"
            onClick={() =>
              selectNode(effectiveGoalKey === 'unassigned' ? 'brief' : effectiveGoalKey, true)
            }
          >
            在工作区编辑
          </button>
        </div>
      )}

      {sections.map(({ key, goal, battles }) => (
        <section
          key={key}
          className="view-section goal-section"
          data-goal={key}
          hidden={tabbed && effectiveGoalKey !== key}
        >
          {!tabbed && goal && (
            <header className="goal-group" id={goal.id}>
              <NodeTag text={goalCode(goal.id, data, tree)} />
              <h2>{goal.title}</h2>
              <strong className="goal-group-value">{goalComparison(goal)}</strong>
              <span className="goal-group-count">{battles.length} 条策略</span>
              <span className="goal-group-actions">
                <button
                  type="button"
                  className="button quiet small read-only-only"
                  onClick={() => selectNode(goal.id, true)}
                >
                  在工作区编辑
                </button>
              </span>
            </header>
          )}
          <div className="battle-list">
            {battles.length ? (
              battles.map((b) => <BattleBlock key={b.id} battle={b} />)
            ) : (
              <p className="empty-state">暂无策略。</p>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
