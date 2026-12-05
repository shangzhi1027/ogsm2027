import React, { useMemo } from 'react';
import {
  battlesOfGoal,
  battleTrail,
  canEditDecode,
  destination,
  formatDate,
  goalCode,
  goalComparison,
  HANDOFF_STATUS,
  handoffTarget,
  indexTree,
  levelName,
  measureValue,
  orderedBattles,
  ROLE_NAMES,
  scopeId,
  supportingGoal,
  unassignedBattles,
} from '@ogsmt/domain';
import type { Battle, Goal, Handoff, RoleKey, Task } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { Chip, OrText } from '../../components/ui';

export function WorkspaceView() {
  const store = useCampaignStore((s) => s.store);
  const outlineTarget = useCampaignStore((s) => s.outlineTarget);
  const selectNode = useCampaignStore((s) => s.selectNode);
  const openDrawer = useCampaignStore((s) => s.openDrawer);
  const moveNode = useCampaignStore((s) => s.moveNode);
  const removeGap = useCampaignStore((s) => s.removeGap);
  const setGuarantee = useCampaignStore((s) => s.setGuarantee);

  const backendMode = useCampaignStore((s) => s.backendMode);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const data = store.campaigns[store.active];
  const tree = useMemo(() => indexTree(data), [data]);
  const locked =
    data.release?.status === 'final' || !canEditDecode(backendMode === 'online' ? currentUser : null);

  const MoveButtons = ({
    kind,
    id,
    siblings,
  }: {
    kind: 'goal' | 'battle' | 'task' | 'handoff';
    id: string;
    siblings: Array<{ id: string }>;
  }) => {
    if (locked || siblings.length < 2) return null;
    const pos = siblings.findIndex((s) => s.id === id);
    return (
      <span className="move-group" role="group" aria-label="调整顺序">
        <button
          type="button"
          className={`button quiet small${pos === 0 ? ' is-disabled' : ''}`}
          disabled={pos === 0}
          onClick={() => moveNode(kind, id, -1)}
        >
          上移
        </button>
        <button
          type="button"
          className={`button quiet small${pos === siblings.length - 1 ? ' is-disabled' : ''}`}
          disabled={pos === siblings.length - 1}
          onClick={() => moveNode(kind, id, 1)}
        >
          下移
        </button>
      </span>
    );
  };

  const HandoffStatusChip = ({ handoff }: { handoff: Handoff }) => (
    <Chip
      text={HANDOFF_STATUS[handoff.status]}
      tone={handoff.status === 'confirmed' ? 'green' : handoff.status === 'draft' ? 'neutral' : 'amber'}
    />
  );

  const WorkPanel = ({
    title,
    tone,
    note,
    actions,
    children,
  }: {
    title?: string;
    tone?: 'goal' | 'measure' | 'handoff';
    note?: string;
    actions?: React.ReactNode;
    children: React.ReactNode;
  }) => (
    <section className="work-panel" data-tone={tone}>
      {(title || note || actions) && (
        <div className="work-section-head">
          <div>
            {title && <h3>{title}</h3>}
            {note && <p className="work-note">{note}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );

  const BattleTable = ({ battles, showGoal = true }: { battles: Battle[]; showGoal?: boolean }) => {
    if (!battles.length) return <p className="work-empty">暂无策略。</p>;
    return (
      <div className="work-table-wrap">
        <table className="work-table" aria-label="策略与落地分工">
          <thead>
            <tr>
              <th scope="col">策略 S</th>
              {showGoal && <th scope="col">所属 G</th>}
              <th scope="col">M 衡量</th>
              <th scope="col">去向</th>
              <th scope="col">关键任务 T</th>
              <th scope="col" className="work-col-lower">下级承接</th>
            </tr>
          </thead>
          <tbody>
            {battles.map((battle) => {
              const branch = tree.battle.get(battle.id);
              if (!branch) return null;
              const goal = supportingGoal(branch, data, tree);
              const assigned = battle.tasks.filter((t) => t.pm).length;
              return (
                <tr key={battle.id}>
                  <th scope="row">
                    <div className="work-s-cell">
                      <span className="node-tag">{branch.code}</span>
                      <button
                        type="button"
                        className="button text-link outline-jump"
                        onClick={() => selectNode(battle.id, true)}
                      >
                        {battle.title}
                      </button>
                    </div>
                  </th>
                  {showGoal && (
                    <td>
                      <OrText value={goal ? `${goal.code} ${goal.title}` : ''} placeholder="未关联目标" />
                    </td>
                  )}
                  <td>
                    <OrText value={measureValue(battle)} placeholder="待补 M" />
                  </td>
                  <td>
                    <OrText value={destination(battle)} placeholder="待定去向" />
                    {battle.handoffs.length > 0 && (
                      <span className="work-lower-inline">
                        {battle.handoffs.map((h) => h.team).join('、')}
                      </span>
                    )}
                  </td>
                  <td>
                    {battle.tasks.length ? (
                      `${assigned}/${battle.tasks.length} 项已定负责人`
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className="work-col-lower">
                    {battle.handoffs.length ? (
                      battle.handoffs.map((h) => (
                        <div className="work-item-meta" key={h.id}>
                          <span>{h.team}</span>
                          <HandoffStatusChip handoff={h} />
                        </div>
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

  const TaskList = ({ tasks }: { tasks: Task[] }) => {
    if (!tasks.length) return <p className="work-empty">暂无关键任务。</p>;
    return (
      <ul className="work-item-list">
        {tasks.map((task) => {
          const entry = tree.task.get(task.id);
          if (!entry) return null;
          return (
            <li className="work-item" key={task.id}>
              <div className="work-item-title">
                <span className="node-tag">{entry.code}</span>
                <button
                  type="button"
                  className="button text-link outline-jump"
                  onClick={() => selectNode(task.id, true)}
                >
                  {task.title}
                </button>
              </div>
              <div className="work-item-meta">
                <span>负责人 <OrText value={task.pm} placeholder="待定" /></span>
                <span>交付 {formatDate(task.due)}</span>
                <span>验收人 <OrText value={task.acceptor} placeholder="待定" /></span>
              </div>
              <p className="work-note">
                <OrText value={task.deliverable} placeholder="交付物待明确" />
              </p>
            </li>
          );
        })}
      </ul>
    );
  };

  const HandoffList = ({ handoffs }: { handoffs: Handoff[] }) => {
    if (!handoffs.length) return <p className="work-empty">暂无下级承接。</p>;
    return (
      <ul className="work-item-list">
        {handoffs.map((h) => (
          <li className="work-item" key={h.id}>
            <div className="work-item-title">
              <button
                type="button"
                className="button item-trigger"
                onClick={() => selectNode(handoffTarget(h), true)}
              >
                {h.team}
              </button>
              <HandoffStatusChip handoff={h} />
            </div>
            <div className="work-item-meta">
              承接人 <OrText value={h.owner} placeholder="待定" />
            </div>
            <p className="work-note">
              <OrText value={h.scope} placeholder="承接范围待明确" />
            </p>
          </li>
        ))}
      </ul>
    );
  };

  const GoalSummaryCard = ({ goal }: { goal: Goal }) => {
    const code = goalCode(goal.id, data, tree);
    const count = battlesOfGoal(goal.id, data, tree).length;
    const ownerHandoffId = tree.goal.get(goal.id)?.handoff?.handoff.id || '';
    return (
      <div className="work-goal">
        <div className="goal-indicator">
          <h4>
            <button
              type="button"
              className="button text-link outline-jump"
              onClick={() => selectNode(goal.id, true)}
            >
              {code} {goal.title}
            </button>
          </h4>
          {!locked && (
            <button
              type="button"
              className="button quiet small"
              onClick={() => openDrawer({ type: 'edit', kind: 'goal', id: goal.id, parent: ownerHandoffId })}
            >
              编辑 {code}
            </button>
          )}
        </div>
        <p className="work-value">{goalComparison(goal)}</p>
        <p className="work-note">
          <OrText value={goal.method} placeholder="口径待明确" />
        </p>
        <p className="work-note">
          期限 {formatDate(goal.deadline)} · 出数人 <OrText value={goal.dataOwner} placeholder="待定" /> · {count} 条策略
        </p>
      </div>
    );
  };

  const WorkFrame = ({
    code,
    title,
    path = [],
    intro = '',
    actions,
    children,
  }: {
    code?: string;
    title: string;
    path?: string[];
    intro?: string;
    actions?: React.ReactNode;
    children: React.ReactNode;
  }) => {
    const kind = code
      ? /^G/.test(code)
        ? 'goal'
        : /^S/.test(code)
          ? 'battle'
          : /^T/.test(code)
            ? 'task'
            : ''
      : '';
    return (
      <section className="decode-workspace" aria-labelledby="workspace-current">
        {path.length > 0 && (
          <p className="work-path" aria-label="当前节点路径">
            {path.join(' / ')}
          </p>
        )}
        <header className="work-head">
          <div>
            <div className="work-title">
              {code && (
                <span className="node-tag" data-kind={kind}>
                  {code}
                </span>
              )}
              <h2 id="workspace-current" tabIndex={-1}>
                {title}
              </h2>
            </div>
            {intro && <p className="work-intro">{intro}</p>}
          </div>
          {actions && <div className="work-actions">{actions}</div>}
        </header>
        <div className="work-body">{children}</div>
      </section>
    );
  };

  const battleBranch = tree.battle.get(outlineTarget);
  const taskEntry = tree.task.get(outlineTarget);
  const goalEntry = tree.goal.get(outlineTarget);
  const handoffEntry =
    tree.handoff.get(outlineTarget) ||
    Array.from(tree.handoff.values()).find(({ handoff }) => scopeId(handoff) === outlineTarget);

  if (battleBranch) {
    const { battle, code, source } = battleBranch;
    const goal = supportingGoal(battleBranch, data, tree);
    const parentList = source ? source.handoff.battles : data.battles;
    const siblings = parentList.filter((b) => b.goalId === battle.goalId);
    const openGaps = battle.gaps.filter((g) => !g.taskId).length;

    return (
      <WorkFrame
        code={code}
        title={battle.title || '未命名策略'}
        path={battleTrail(battleBranch, tree).slice(0, -1)}
        intro={battle.description}
        actions={
          !locked && (
            <>
              <MoveButtons kind="battle" id={battle.id} siblings={siblings} />
              <button
                type="button"
                className="button quiet small danger-link"
                onClick={() => openDrawer({ type: 'delete-node', kind: 'battle', id: battle.id })}
              >
                删除
              </button>
              <button
                type="button"
                className="button primary small"
                onClick={() =>
                  openDrawer({
                    type: 'edit',
                    kind: 'battle',
                    id: battle.id,
                    parent: source?.handoff.id || '',
                  })
                }
              >
                编辑策略
              </button>
            </>
          )
        }
      >
        <dl className="work-facts">
          <div>
            <dt>策略负责人</dt>
            <dd><OrText value={battle.owner} placeholder="待定" /></dd>
          </div>
          <div>
            <dt>去向</dt>
            <dd><OrText value={destination(battle)} placeholder="待定" /></dd>
          </div>
          {source && (
            <div>
              <dt>上级策略</dt>
              <dd>{source.branch.code} {source.branch.battle.title}</dd>
            </div>
          )}
        </dl>

        <div className="work-grid">
          <WorkPanel title="M · 衡量" tone="measure">
            <p className="work-sentence">
              <OrText value={battle.measure} placeholder="待补效果指标" />
            </p>
            {battle.threshold ? (
              <p className="work-value">{battle.threshold}</p>
            ) : (
              <p className="work-note">目标待定</p>
            )}
            <p className="work-note">
              过程指标　<OrText value={battle.process} placeholder="按需，可不填" />
            </p>
          </WorkPanel>

          <WorkPanel title="所属 G" tone="goal">
            {goal ? (
              <>
                <p className="work-sentence">
                  {goal.code} {goal.title}
                </p>
                {!source && <p className="work-value">{goalComparison(goal)}</p>}
              </>
            ) : (
              <p className="work-empty">还没挂到 G 下。</p>
            )}
          </WorkPanel>
        </div>

        <WorkPanel
          title="资源保障与协同任务"
          note={
            battle.gaps.length
              ? `${battle.gaps.length} 项 · ${openGaps} 项待转成任务`
              : undefined
          }
          actions={
            !locked && (
              <button
                type="button"
                className="button quiet small"
                onClick={() => openDrawer({ type: 'edit', kind: 'gap', id: '', battle: battle.id })}
              >
                新增保障事项
              </button>
            )
          }
        >
          {battle.gaps.length ? (
            <ul className="work-item-list">
              {battle.gaps.map((gap) => {
                const linkedTask = gap.taskId ? tree.task.get(gap.taskId) : null;
                return (
                  <li className="work-item gap-item" data-converted={Boolean(linkedTask)} key={gap.id}>
                    <div className="work-item-title">
                      <Chip text={gap.type || '保障事项'} tone="neutral" />
                      <strong>{gap.text}</strong>
                    </div>
                    <div className="work-item-meta">
                      <span>需要配合 <OrText value={gap.owner} placeholder="无" /></span>
                      {gap.owner &&
                        (gap.agreed === 'yes' ? (
                          <span className="gap-ok">对方已答应</span>
                        ) : (
                          <span className="gap-open">对方还没答应</span>
                        ))}
                      {linkedTask ? (
                        <span>
                          已转成 {linkedTask.code} {linkedTask.task.title}
                        </span>
                      ) : (
                        <span className="gap-open">还没转成任务</span>
                      )}
                    </div>
                    {!locked && (
                      <div className="node-actions">
                        {!linkedTask && (
                          <button
                            type="button"
                            className="button quiet small"
                            onClick={() =>
                              openDrawer({
                                type: 'edit',
                                kind: 'task',
                                id: '',
                                battle: battle.id,
                                gap: gap.id,
                              })
                            }
                          >
                            转成任务
                          </button>
                        )}
                        <button
                          type="button"
                          className="button quiet small"
                          onClick={() =>
                            openDrawer({ type: 'edit', kind: 'gap', id: gap.id, battle: battle.id })
                          }
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="button quiet small"
                          onClick={() => removeGap(battle.id, gap.id)}
                        >
                          删除
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : battle.guarantee === 'clear' ? (
            <p className="work-empty">
              已对齐：前提、能力、资源、权责都不缺。
              {!locked && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="button text-link"
                    onClick={() => setGuarantee(battle.id, '')}
                  >
                    撤销
                  </button>
                </>
              )}
            </p>
          ) : (
            <>
              <p className="work-empty">
                保障待确认。检查前提、能力、资源和权责，按需新增保障事项。
              </p>
              {!locked && (
                <div className="node-actions">
                  <button
                    type="button"
                    className="button quiet small"
                    onClick={() => setGuarantee(battle.id, 'clear')}
                  >
                    已对齐，无需保障
                  </button>
                </div>
              )}
            </>
          )}
        </WorkPanel>

        <div className="work-grid">
          <WorkPanel
            title="关键任务 T"
            note={`${battle.tasks.length} 项任务`}
            actions={
              !locked && (
                <button
                  type="button"
                  className="button quiet small"
                  onClick={() => openDrawer({ type: 'edit', kind: 'task', id: '', battle: battle.id })}
                >
                  新增任务
                </button>
              )
            }
          >
            <TaskList tasks={battle.tasks} />
          </WorkPanel>

          <WorkPanel
            title="下级承接"
            tone="handoff"
            note={`${battle.handoffs.length} 个承接组织`}
            actions={
              !locked && (
                <button
                  type="button"
                  className="button quiet small"
                  onClick={() => openDrawer({ type: 'edit', kind: 'handoff', id: '', battle: battle.id })}
                >
                  新增承接
                </button>
              )
            }
          >
            <HandoffList handoffs={battle.handoffs} />
          </WorkPanel>
        </div>
      </WorkFrame>
    );
  }

  if (taskEntry) {
    const { task, branch, parent, path, code } = taskEntry;
    const subtasks = task.subtasks || [];
    const siblings = parent ? parent.task.subtasks : branch.battle.tasks;
    const samePerson = Boolean(task.pm && task.pm === task.acceptor);

    return (
      <WorkFrame
        code={code}
        title={task.title || '未命名任务'}
        path={[...battleTrail(branch, tree), ...path.slice(0, -1)]}
        actions={
          <>
            {!locked && <MoveButtons kind="task" id={task.id} siblings={siblings} />}
            {!locked && (
              <button
                type="button"
                className="button quiet small danger-link"
                onClick={() => openDrawer({ type: 'delete-node', kind: 'task', id: task.id })}
              >
                删除
              </button>
            )}
            <button
              type="button"
              className="button quiet small"
              onClick={() => openDrawer({ type: 'read-task', id: task.id, battle: branch.battle.id })}
            >
              分工说明
            </button>
            {!locked && (
              <button
                type="button"
                className="button primary small"
                onClick={() =>
                  openDrawer({
                    type: 'edit',
                    kind: 'task',
                    id: task.id,
                    battle: branch.battle.id,
                    parent: parent?.task.id || '',
                  })
                }
              >
                编辑任务
              </button>
            )}
          </>
        }
      >
        <div className="work-grid">
          <WorkPanel title="交付">
            <p className="work-sentence">
              <OrText value={task.deliverable} placeholder="交付物待明确" />
            </p>
            <dl className="work-facts">
              <div>
                <dt>交付时间</dt>
                <dd>{formatDate(task.due)}</dd>
              </div>
              <div>
                <dt>负责人</dt>
                <dd><OrText value={task.pm} placeholder="待定" /></dd>
              </div>
            </dl>
          </WorkPanel>

          <WorkPanel title="验收标准" tone="measure">
            <p className="work-sentence">
              <OrText value={task.acceptance} placeholder="验收标准待明确" />
            </p>
            <dl className="work-facts">
              <div>
                <dt>验收人</dt>
                <dd><OrText value={task.acceptor} placeholder="待定" /></dd>
              </div>
            </dl>
            {samePerson && <p className="work-warning">验收人不能是负责人</p>}
          </WorkPanel>
        </div>

        <WorkPanel title="任务分工">
          <div className="work-role-grid">
            <div className="work-role">
              <h4>负责人（PM）</h4>
              <p><OrText value={task.pm} placeholder="待定" /></p>
            </div>
            {(['stakeholders', 'collaborators', 'support'] as RoleKey[]).map((key) => (
              <div className="work-role" key={key}>
                <h4>{ROLE_NAMES[key]}</h4>
                <p>
                  {task[key].length ? (
                    task[key].map((p) => p.name).join('、')
                  ) : (
                    <span className="muted">未填写</span>
                  )}
                </p>
              </div>
            ))}
          </div>
        </WorkPanel>

        <WorkPanel
          title="子任务"
          note={`${subtasks.length} 项子任务`}
          actions={
            !locked && (
              <button
                type="button"
                className="button quiet small"
                onClick={() =>
                  openDrawer({
                    type: 'edit',
                    kind: 'task',
                    id: '',
                    battle: branch.battle.id,
                    parent: task.id,
                  })
                }
              >
                新增子任务
              </button>
            )
          }
        >
          {subtasks.length ? (
            <TaskList tasks={subtasks} />
          ) : (
            <p className="work-empty">此任务暂无进一步拆解。</p>
          )}
        </WorkPanel>
      </WorkFrame>
    );
  }

  if (goalEntry) {
    const { goal, code, handoff } = goalEntry;
    const owner = handoff?.handoff;
    const siblings = owner ? owner.goals : data.goals;
    const battles = battlesOfGoal(goal.id, data, tree);
    const path = handoff
      ? [...battleTrail(handoff.branch, tree), handoff.handoff.team, handoff.handoff.objective || '本层 O']
      : [data.campaign.title || '战役'];

    return (
      <WorkFrame
        code={code}
        title={goal.title || 'G 待命名'}
        path={path}
        actions={
          !locked && (
            <>
              <MoveButtons kind="goal" id={goal.id} siblings={siblings} />
              <button
                type="button"
                className="button quiet small danger-link"
                onClick={() => openDrawer({ type: 'delete-node', kind: 'goal', id: goal.id })}
              >
                删除
              </button>
              <button
                type="button"
                className="button primary small"
                onClick={() =>
                  openDrawer({ type: 'edit', kind: 'goal', id: goal.id, parent: owner?.id || '' })
                }
              >
                编辑 {code}
              </button>
            </>
          )
        }
      >
        <div className="work-grid">
          <WorkPanel title="现状 → 目标" tone="goal">
            <p className="work-value">{goalComparison(goal)}</p>
            <p className="work-note">期限 {formatDate(goal.deadline)}</p>
          </WorkPanel>
          <WorkPanel title="口径与出数">
            <dl className="work-facts">
              <div>
                <dt>口径</dt>
                <dd><OrText value={goal.method} /></dd>
              </div>
              <div>
                <dt>出数人</dt>
                <dd><OrText value={goal.dataOwner} placeholder="待定" /></dd>
              </div>
            </dl>
          </WorkPanel>
        </div>

        <WorkPanel
          title={`${code} 下的策略 S`}
          note={battles.length ? `${battles.length} 条策略` : undefined}
          actions={
            !locked && (
              <button
                type="button"
                className="button quiet small"
                onClick={() =>
                  openDrawer({
                    type: 'edit',
                    kind: 'battle',
                    id: '',
                    parent: owner?.id || '',
                    goal: goal.id,
                  })
                }
              >
                新增策略
              </button>
            )
          }
        >
          <BattleTable battles={battles} showGoal={false} />
        </WorkPanel>
      </WorkFrame>
    );
  }

  if (outlineTarget === 'unassigned' && unassignedBattles(data).length > 0) {
    return (
      <WorkFrame code="G?" title="未关联目标的策略" path={[data.campaign.title || '战役']}>
        <WorkPanel title="这些 S 还没挂到任何 G 下" note="打开策略，在「所属 G」里选择">
          <BattleTable battles={unassignedBattles(data)} />
        </WorkPanel>
      </WorkFrame>
    );
  }

  if (handoffEntry) {
    const { handoff, branch } = handoffEntry;
    const loose = unassignedBattles(data, handoff);
    return (
      <WorkFrame
        code="O"
        title={handoff.objective || '本层 O 待编制'}
        path={battleTrail(branch, tree)}
        actions={
          <>
            {!locked && <MoveButtons kind="handoff" id={handoff.id} siblings={branch.battle.handoffs} />}
            {!locked && (
              <button
                type="button"
                className="button quiet small danger-link"
                onClick={() => openDrawer({ type: 'delete-node', kind: 'handoff', id: handoff.id })}
              >
                删除
              </button>
            )}
            <button
              type="button"
              className="button quiet small"
              onClick={() => openDrawer({ type: 'read-handoff', id: handoff.id, battle: branch.battle.id })}
            >
              承接详情
            </button>
            {!locked && (
              <button
                type="button"
                className="button primary small"
                onClick={() =>
                  openDrawer({ type: 'edit', kind: 'handoff', id: handoff.id, battle: branch.battle.id })
                }
              >
                编辑本层 O
              </button>
            )}
          </>
        }
      >
        <WorkPanel
          title="G · 本层目标"
          tone="goal"
          note={`来源策略的 M：${measureValue(branch.battle) || '未填写'}（作为本层 G 的参考）`}
          actions={
            !locked && (
              <button
                type="button"
                className="button quiet small"
                onClick={() => openDrawer({ type: 'edit', kind: 'goal', id: '', parent: handoff.id })}
              >
                新增本层 G
              </button>
            )
          }
        >
          {handoff.goals.length ? (
            <div className="work-goals">
              {handoff.goals.map((g) => (
                <GoalSummaryCard key={g.id} goal={g} />
              ))}
            </div>
          ) : (
            <p className="work-empty">暂无本级目标。</p>
          )}
        </WorkPanel>

        <WorkPanel title="承接关系">
          <div className="work-item-meta">
            <HandoffStatusChip handoff={handoff} />
            <span>{levelName(branch.layer + 1)}</span>
          </div>
          <dl className="work-facts">
            <div><dt>承接组织</dt><dd>{handoff.team}</dd></div>
            <div><dt>承接人</dt><dd><OrText value={handoff.owner} placeholder="待定" /></dd></div>
            <div><dt>来源策略</dt><dd>{branch.code} {branch.battle.title}</dd></div>
            <div><dt>承接范围</dt><dd><OrText value={handoff.scope} /></dd></div>
          </dl>
        </WorkPanel>

        <WorkPanel
          title="S · 本层策略"
          note={loose.length ? `${loose.length} 条还没挂到本层 G 下` : undefined}
          actions={
            !locked && (
              <button
                type="button"
                className="button quiet small"
                onClick={() => openDrawer({ type: 'edit', kind: 'battle', id: '', parent: handoff.id })}
              >
                新增下级策略
              </button>
            )
          }
        >
          <BattleTable battles={orderedBattles(handoff.battles, handoff.goals)} />
        </WorkPanel>
      </WorkFrame>
    );
  }

  // 默认：战役根工作区（O 与 G 已在页头固顶总览）
  return (
    <WorkFrame title="S 策略">
      <WorkPanel
        note={`本层 ${data.battles.length} 条策略 · 全战役含下级共 ${tree.battle.size} 条 S、${tree.task.size} 项关键任务、${tree.handoff.size} 项下级承接`}
        actions={
          !locked && (
            <button
              type="button"
              className="button quiet small"
              onClick={() => openDrawer({ type: 'edit', kind: 'battle', id: '' })}
            >
              新增策略
            </button>
          )
        }
      >
        <BattleTable battles={orderedBattles(data.battles, data.goals)} />
      </WorkPanel>
    </WorkFrame>
  );
}
