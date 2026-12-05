import React, { useEffect, useState } from 'react';
import {
  battlesOfGoal,
  battleTrail,
  blankBattle,
  blankGap,
  blankGoal,
  blankHandoff,
  blankTask,
  countSubtree,
  ENTITY_LABEL,
  formatDate,
  GAP_TYPES,
  goalCode,
  goalComparison,
  HANDOFF_NEXT,
  HANDOFF_STATUS,
  levelName,
  locateNode,
  measureValue,
  ROLE_HELP,
  ROLE_NAMES,
  scopeId,
  STEPS,
  stepState,
} from '@ogsmt/domain';
import type { Battle, CampaignModel, Gap, Goal, Handoff, PersonEntry, RoleKey, Task } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { Chip, OrText } from '../ui';
import type { DrawerViewResult, SharedDrawerProps } from './types';

function CampaignFields({
  values,
  focusTitle,
  disabled,
}: {
  values: Partial<CampaignModel['campaign']>;
  focusTitle?: boolean;
  disabled?: boolean;
}) {
  return (
    <>
      <label className="field wide">
        <span>战役名称（O：一句话说清要打赢什么） *</span>
        <input name="title" defaultValue={values.title} data-dialog-initial-focus={focusTitle || undefined} disabled={disabled} required />
      </label>
      <label className="field wide">
        <span>战役目的（为什么打这一仗）</span>
        <textarea name="purpose" rows={3} defaultValue={values.purpose} disabled={disabled} />
      </label>
      <label className="field wide">
        <span>是什么（这场战役包括什么）</span>
        <textarea name="scope" rows={2} defaultValue={values.scope} disabled={disabled} />
      </label>
      <label className="field wide">
        <span>不是什么（明确不做什么）</span>
        <textarea name="exclude" rows={2} defaultValue={values.exclude} disabled={disabled} />
      </label>
      <label className="field wide">
        <span>成功时的样子（打赢了是什么画面）</span>
        <textarea name="success" rows={2} defaultValue={values.success} disabled={disabled} />
      </label>
      <label className="field wide">
        <span>战役标签（如 2027·集团关键战役）</span>
        <input name="source" defaultValue={values.source} disabled={disabled} />
      </label>
      <label className="field">
        <span>主帅</span>
        <input name="owner" list="ogsm-people-list" defaultValue={values.owner} disabled={disabled} />
      </label>
      <label className="field">
        <span>截止日期</span>
        <input type="date" name="deadline" defaultValue={values.deadline} disabled={disabled} />
      </label>
    </>
  );
}

export function useDecodeDrawer({
  data,
  tree,
  locked,
  peopleDatalist,
  error,
  setError,
}: SharedDrawerProps): DrawerViewResult | null {
  const drawer = useCampaignStore((s) => s.drawer);
  const store = useCampaignStore((s) => s.store);
  const backendMode = useCampaignStore((s) => s.backendMode);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const creatingCampaign = useCampaignStore((s) => s.creatingCampaign);
  const closeDrawer = useCampaignStore((s) => s.closeDrawer);
  const openDrawer = useCampaignStore((s) => s.openDrawer);
  const selectNode = useCampaignStore((s) => s.selectNode);
  const saveEntity = useCampaignStore((s) => s.saveEntity);
  const submitNewCampaign = useCampaignStore((s) => s.submitNewCampaign);
  const deleteNode = useCampaignStore((s) => s.deleteNode);
  const deleteCampaign = useCampaignStore((s) => s.deleteCampaign);
  const advanceHandoff = useCampaignStore((s) => s.advanceHandoff);

  const [rolesState, setRolesState] = useState<Record<RoleKey, PersonEntry[]>>({
    stakeholders: [{ name: '', note: '' }],
    collaborators: [{ name: '', note: '' }],
    support: [{ name: '', note: '' }],
  });

  useEffect(() => {
    if (drawer?.type === 'edit' && drawer.kind === 'task') {
      const existing = drawer.id
        ? (locateNode(data, tree, 'task', drawer.id) as Task | undefined)
        : undefined;
      setRolesState({
        stakeholders: existing?.stakeholders?.length
          ? existing.stakeholders.map((p) => ({ ...p }))
          : [{ name: '', note: '' }],
        collaborators: existing?.collaborators?.length
          ? existing.collaborators.map((p) => ({ ...p }))
          : [{ name: '', note: '' }],
        support: existing?.support?.length
          ? existing.support.map((p) => ({ ...p }))
          : [{ name: '', note: '' }],
      });
    }
  }, [drawer, data, tree]);

  if (!drawer) return null;

  if (drawer.type === 'create-campaign') {
    async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
      event.preventDefault();
      if (creatingCampaign) return;
      setError('');
      const fields = new FormData(event.currentTarget);
      const read = (name: keyof CampaignModel['campaign']) => String(fields.get(name) ?? '').trim();
      const result = await submitNewCampaign({
        title: read('title'),
        purpose: read('purpose'),
        scope: read('scope'),
        exclude: read('exclude'),
        success: read('success'),
        source: read('source'),
        owner: read('owner'),
        deadline: read('deadline'),
      });
      if (!result.ok) setError(result.message);
    }

    return {
      title: '新增战役',
      context: '',
      body: (
        <>
          {peopleDatalist}
          <form id="create-campaign-form" className="form-grid" aria-busy={creatingCampaign} onSubmit={handleCreate}>
            {error && <div className="form-error" role="alert">{error}</div>}
            <CampaignFields
              values={{ owner: backendMode === 'online' ? currentUser?.name : undefined }}
              focusTitle
              disabled={creatingCampaign}
            />
          </form>
        </>
      ),
      foot: (
        <>
          <button type="button" className="button quiet" disabled={creatingCampaign} onClick={closeDrawer}>取消</button>
          <button type="submit" form="create-campaign-form" className="button primary" disabled={creatingCampaign}>
            {creatingCampaign ? '正在创建…' : '创建战役'}
          </button>
        </>
      ),
    };
  }

  // 1. Edit Entity Form
  if (drawer.type === 'edit') {
    const { kind, id, battle = '', parent = '', goal = '', gap = '' } = drawer;
    const scopeHandoff =
      kind === 'battle'
        ? id
          ? tree.battle.get(id)?.source?.handoff
          : (locateNode(data, tree, 'handoff', parent) as Handoff | undefined)
        : undefined;
    const existing =
      id || kind === 'campaign'
        ? (locateNode(data, tree, kind, id) as Record<string, unknown> | undefined)
        : undefined;
    const defaults: Record<string, unknown> =
      kind === 'campaign'
        ? { ...data.campaign }
        : kind === 'goal'
          ? { ...blankGoal() }
          : kind === 'battle'
            ? {
                ...blankBattle(),
                goalId: goal || (scopeHandoff?.goals.length === 1 ? scopeHandoff.goals[0].id : ''),
              }
            : kind === 'task'
              ? { ...blankTask() }
              : kind === 'handoff'
                ? { ...blankHandoff() }
                : { ...blankGap() };
    const item = existing ? { ...defaults, ...existing } : defaults;
    const gapObj = gap ? (locateNode(data, tree, 'gap', gap) as Gap | undefined) : undefined;
    const title = gapObj
      ? '把保障事项转成任务'
      : `${id || kind === 'campaign' ? '编辑' : '新增'}${ENTITY_LABEL[kind]}`;
    const context = data.campaign.title || '';

    const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setError('');
      const fd = new FormData(e.currentTarget);
      const values: Record<string, unknown> = {};
      for (const [k, v] of fd.entries()) values[k] = String(v).trim();
      if (kind === 'task') {
        if (values.pm && values.pm === values.acceptor) {
          setError('验收人不能是负责人，请换一位。');
          return;
        }
        for (const roleKey of ['stakeholders', 'collaborators', 'support'] as RoleKey[]) {
          const cleaned = rolesState[roleKey]
            .map((r) => ({ name: r.name.trim(), note: r.note.trim() }))
            .filter((r) => r.name || r.note);
          if (cleaned.some((r) => !r.name)) {
            setError(`请为「${ROLE_NAMES[roleKey]}」填写人员姓名或团队名称。`);
            return;
          }
          values[roleKey] = cleaned;
        }
      }
      saveEntity(kind, id, values, { battle, parent, gap });
    };

    const goalChoices = (scopeHandoff ? scopeHandoff.goals : data.goals).map((g) => [
      g.id,
      `${goalCode(g.id, data, tree)} ${g.title}`,
    ]);

    return {
      title,
      context,
      body: (
        <>
          {peopleDatalist}
          {gapObj && (
            <p className="field-help" role="status">
              {`保障事项「${gapObj.text}」将转为任务。任务名写成「动词 + 名词」，保存后标记为已转成任务。`}
            </p>
          )}
          <form id="edit-form" className="form-grid" onSubmit={handleSubmit}>
            {error && <div className="form-error">{error}</div>}

            {kind === 'campaign' && <CampaignFields values={data.campaign} />}

            {kind === 'goal' && (
              <>
                <label className="field wide">
                  <span>G · 指标名称 *</span>
                  <input name="title" defaultValue={String(item.title || '')} required />
                </label>
                <label className="field">
                  <span>基线（现状）</span>
                  <input name="baseline" defaultValue={String(item.baseline || '')} />
                </label>
                <label className="field">
                  <span>目标值</span>
                  <input name="target" defaultValue={String(item.target || '')} />
                </label>
                <label className="field">
                  <span>单位</span>
                  <input name="unit" defaultValue={String(item.unit || '')} />
                </label>
                <label className="field">
                  <span>期限</span>
                  <input type="date" name="deadline" defaultValue={String(item.deadline || '')} />
                </label>
                <label className="field">
                  <span>出数人</span>
                  <input name="dataOwner" list="ogsm-people-list" defaultValue={String(item.dataOwner || '')} />
                </label>
                <label className="field wide">
                  <span>口径（怎么算、从哪取数）</span>
                  <textarea name="method" rows={3} defaultValue={String(item.method || '')} />
                </label>
              </>
            )}

            {kind === 'battle' && (
              <>
                <label className="field wide">
                  <span>S · 策略名称 *</span>
                  <input name="title" defaultValue={String(item.title || '')} required />
                </label>
                <label className="field wide">
                  <span>策略描述（机会/卡点、做法、做与不做）</span>
                  <textarea name="description" rows={3} defaultValue={String(item.description || '')} />
                </label>
                <label className="field">
                  <span>所属 G</span>
                  <select name="goalId" defaultValue={String(item.goalId || '')}>
                    <option value="">待选择</option>
                    {goalChoices.map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>策略负责人</span>
                  <input name="owner" list="ogsm-people-list" defaultValue={String(item.owner || '')} />
                </label>
                <label className="field">
                  <span>M · 效果指标（必填）</span>
                  <input name="measure" defaultValue={String(item.measure || '')} />
                </label>
                <label className="field">
                  <span>M · 现状 → 目标</span>
                  <input name="threshold" defaultValue={String(item.threshold || '')} />
                </label>
                <label className="field wide">
                  <span>M · 过程指标（按需）</span>
                  <input name="process" defaultValue={String(item.process || '')} />
                </label>
              </>
            )}

            {kind === 'task' && (
              <>
                <label className="field wide">
                  <span>T · 任务名称（动词 + 名词） *</span>
                  <input name="title" defaultValue={String(item.title || '')} required />
                </label>
                <label className="field">
                  <span>负责人（PM，唯一一人）</span>
                  <input name="pm" list="ogsm-people-list" defaultValue={String(item.pm || '')} />
                </label>
                <label className="field">
                  <span>交付时间</span>
                  <input type="date" name="due" defaultValue={String(item.due || '')} />
                </label>
                <label className="field wide">
                  <span>交付物</span>
                  <textarea name="deliverable" rows={2} defaultValue={String(item.deliverable || '')} />
                </label>
                <label className="field wide">
                  <span>验收标准（标准 + 证据）</span>
                  <textarea name="acceptance" rows={2} defaultValue={String(item.acceptance || '')} />
                </label>
                <label className="field wide">
                  <span>验收人（不能是负责人）</span>
                  <input name="acceptor" list="ogsm-people-list" defaultValue={String(item.acceptor || '')} />
                </label>

                {(['stakeholders', 'collaborators', 'support'] as RoleKey[]).map((roleKey) => (
                  <fieldset className="role-fields wide" key={roleKey}>
                    <legend>{ROLE_NAMES[roleKey]}</legend>
                    <p className="field-help">{ROLE_HELP[roleKey]}</p>
                    {rolesState[roleKey].map((row, idx) => (
                      <div className="role-entry" key={idx}>
                        <input
                          list="ogsm-people-list"
                          placeholder="姓名或团队"
                          value={row.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRolesState((prev) => ({
                              ...prev,
                              [roleKey]: prev[roleKey].map((r, i) => (i === idx ? { ...r, name: val } : r)),
                            }));
                          }}
                        />
                        <input
                          placeholder="协同事项或提供资源"
                          value={row.note}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRolesState((prev) => ({
                              ...prev,
                              [roleKey]: prev[roleKey].map((r, i) => (i === idx ? { ...r, note: val } : r)),
                            }));
                          }}
                        />
                        <button
                          type="button"
                          className="button quiet small"
                          onClick={() =>
                            setRolesState((prev) => ({
                              ...prev,
                              [roleKey]:
                                prev[roleKey].length > 1
                                  ? prev[roleKey].filter((_, i) => i !== idx)
                                  : [{ name: '', note: '' }],
                            }))
                          }
                        >
                          移除
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="button quiet small"
                      onClick={() =>
                        setRolesState((prev) => ({
                          ...prev,
                          [roleKey]: [...prev[roleKey], { name: '', note: '' }],
                        }))
                      }
                    >
                      ＋ 添加一行
                    </button>
                  </fieldset>
                ))}
              </>
            )}

            {kind === 'handoff' && (
              <>
                <label className="field">
                  <span>承接组织 *</span>
                  <input name="team" defaultValue={String(item.team || '')} required />
                </label>
                <label className="field">
                  <span>承接人</span>
                  <input name="owner" list="ogsm-people-list" defaultValue={String(item.owner || '')} />
                </label>
                <label className="field wide">
                  <span>承接范围与要求</span>
                  <textarea name="scope" rows={2} defaultValue={String(item.scope || '')} />
                </label>
                <label className="field wide">
                  <span>下级 O · 承接后的目的</span>
                  <textarea name="objective" rows={2} defaultValue={String(item.objective || '')} />
                </label>
              </>
            )}

            {kind === 'gap' && (
              <>
                <label className="field">
                  <span>类型</span>
                  <select name="type" defaultValue={String(item.type || GAP_TYPES[0])}>
                    {GAP_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>需要谁配合</span>
                  <input name="owner" list="ogsm-people-list" defaultValue={String(item.owner || '')} />
                </label>
                <label className="field">
                  <span>对方是否已答应</span>
                  <select name="agreed" defaultValue={String(item.agreed || '')}>
                    <option value="">还没确认</option>
                    <option value="yes">已答应</option>
                  </select>
                </label>
                <label className="field wide">
                  <span>保障事项说明 *</span>
                  <textarea name="text" rows={3} defaultValue={String(item.text || '')} required />
                </label>
              </>
            )}
          </form>
        </>
      ),
      foot: (
        <>
          {id && (kind === 'goal' || kind === 'battle' || kind === 'task' || kind === 'handoff') && (
            <span className="foot-start">
              <button
                type="button"
                className="button quiet small danger-link"
                onClick={() => openDrawer({ type: 'delete-node', kind, id })}
              >
                删除
              </button>
            </span>
          )}
          <button type="button" className="button quiet" onClick={closeDrawer}>
            取消
          </button>
          <button type="submit" form="edit-form" className="button primary">
            保存
          </button>
        </>
      ),
    };
  }

  // 2. Read Task
  if (drawer.type === 'read-task') {
    const entry = tree.task.get(drawer.id);
    if (!entry) return null;
    const { task, branch, code, path, parent } = entry;
    const subtasks = task.subtasks || [];
    const trail = [data.campaign.title, ...battleTrail(branch, tree), ...path.slice(0, -1)].filter(
      Boolean,
    );
    const renderRoleList = (list: PersonEntry[]) => {
      if (!list.length) return <span className="muted">—</span>;
      return list.map((p, idx) => (
        <div className="person-entry" key={idx}>
          <span className="person-name">{p.name}</span>
          {p.note && <small>{p.note}</small>}
        </div>
      ));
    };

    return {
      title: `${code} ${task.title}`,
      context: trail.join(' / '),
      body: (
        <>
          <div className="detail-grid">
            <section className="detail-block">
              <h3>交付物</h3>
              <p><OrText value={task.deliverable} /></p>
            </section>
            <section className="detail-block">
              <h3>交付时间</h3>
              <p>{formatDate(task.due)}</p>
            </section>
            <section className="detail-block wide">
              <h3>验收标准</h3>
              <p><OrText value={task.acceptance} /></p>
            </section>
            <section className="detail-block">
              <h3>验收人</h3>
              <p><OrText value={task.acceptor} placeholder="待定" /></p>
            </section>
          </div>
          <section className="view-section">
            <h3>任务干系人与资源</h3>
            <div className="detail-grid">
              <section className="detail-block">
                <h3>负责人（PM）</h3>
                <p><OrText value={task.pm} placeholder="待定" /></p>
              </section>
              {(['stakeholders', 'collaborators', 'support'] as RoleKey[]).map((key) => (
                <section className="detail-block" key={key}>
                  <h3>{ROLE_NAMES[key]}</h3>
                  {renderRoleList(task[key])}
                </section>
              ))}
            </div>
          </section>
          {(parent || subtasks.length > 0) && (
            <section className="view-section">
              <h3>任务关系</h3>
              <div className="node-actions">
                {parent && (
                  <button
                    type="button"
                    className="button text-link"
                    onClick={() => selectNode(parent.task.id, true)}
                  >
                    上级任务 · {parent.code} {parent.task.title}
                  </button>
                )}
                {subtasks.length > 0 && (
                  <button
                    type="button"
                    className="button text-link"
                    onClick={() => selectNode(task.id, true)}
                  >
                    查看 {subtasks.length} 项子任务
                  </button>
                )}
              </div>
            </section>
          )}
        </>
      ),
      foot: (
        <>
          <button type="button" className="button quiet" onClick={closeDrawer}>
            关闭
          </button>
          {!locked && (
            <>
              <button
                type="button"
                className="button quiet"
                onClick={() =>
                  openDrawer({ type: 'edit', kind: 'task', id: '', battle: drawer.battle, parent: task.id })
                }
              >
                新增子任务
              </button>
              <button
                type="button"
                className="button quiet"
                onClick={() =>
                  openDrawer({ type: 'edit', kind: 'task', id: task.id, battle: drawer.battle })
                }
              >
                编辑任务
              </button>
            </>
          )}
          <button type="button" className="button primary" onClick={() => selectNode(task.id, true)}>
            在工作区打开
          </button>
        </>
      ),
    };
  }

  // 3. Read Handoff
  if (drawer.type === 'read-handoff') {
    const entry = tree.handoff.get(drawer.id);
    if (!entry) return null;
    const { handoff, branch } = entry;
    const nextAction = HANDOFF_NEXT[handoff.status];
    return {
      title: handoff.team,
      context: `${branch.battle.title} / 下级承接`,
      body: (
        <>
          <div className="detail-grid">
            <section className="detail-block">
              <h3>承接状态</h3>
              <p>
                <Chip
                  text={HANDOFF_STATUS[handoff.status]}
                  tone={handoff.status === 'confirmed' ? 'green' : 'amber'}
                />
              </p>
            </section>
            <section className="detail-block">
              <h3>承接人</h3>
              <p><OrText value={handoff.owner} placeholder="待定" /></p>
            </section>
            <section className="detail-block wide">
              <h3>上级范围与 M</h3>
              <p><OrText value={handoff.scope} /></p>
              <p><OrText value={measureValue(branch.battle)} /></p>
            </section>
            <section className="detail-block">
              <h3>下级 O · 目的</h3>
              <p><OrText value={handoff.objective} placeholder="待编制" /></p>
            </section>
            <section className="detail-block">
              <h3>下级 G · 目标</h3>
              <p>
                {handoff.goals.length ? (
                  handoff.goals
                    .map((g) => `${goalCode(g.id, data, tree)} ${g.title}（${goalComparison(g)}）`)
                    .join('；')
                ) : (
                  <span className="muted">待编制</span>
                )}
              </p>
            </section>
            {handoff.reason && (
              <section className="detail-block wide">
                <h3>{handoff.status === 'returned' ? '退回原因' : '承接说明'}</h3>
                <p>{handoff.reason}</p>
              </section>
            )}
          </div>
          <div className="node-actions">
            {handoff.battles.length > 0 && (
              <button
                type="button"
                className="button text-link"
                onClick={() => selectNode(scopeId(handoff), true)}
              >
                看{levelName(branch.layer + 1)}拆解
              </button>
            )}
            {!locked && (
              <button
                type="button"
                className="button text-link"
                onClick={() =>
                  openDrawer({ type: 'edit', kind: 'battle', id: '', parent: handoff.id })
                }
              >
                新增下级策略
              </button>
            )}
          </div>
        </>
      ),
      foot: (
        <>
          {!locked && (
            <button
              type="button"
              className="button quiet"
              onClick={() =>
                openDrawer({ type: 'edit', kind: 'handoff', id: handoff.id, battle: drawer.battle })
              }
            >
              编辑承接
            </button>
          )}
          {!locked && handoff.status === 'submitted' && (
            <button
              type="button"
              className="button quiet danger-link"
              onClick={() =>
                openDrawer({ type: 'return-handoff', id: handoff.id, battle: drawer.battle })
              }
            >
              退回修改
            </button>
          )}
          {!locked && nextAction && (
            <button
              type="button"
              className="button primary"
              onClick={() => advanceHandoff(handoff.id, drawer.battle)}
            >
              {nextAction[0]}
            </button>
          )}
          <button type="button" className="button quiet" onClick={closeDrawer}>
            关闭
          </button>
        </>
      ),
    };
  }

  // 4. Return Handoff
  if (drawer.type === 'return-handoff') {
    return {
      title: '退回承接',
      context: data.campaign.title,
      body: (
        <form
          id="return-form"
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            const reason = String(new FormData(e.currentTarget).get('reason') || '').trim();
            if (reason) advanceHandoff(drawer.id, drawer.battle, reason);
          }}
        >
          <label className="field wide">
            <span>退回原因 *</span>
            <textarea name="reason" rows={3} required />
          </label>
        </form>
      ),
      foot: (
        <>
          <button
            type="button"
            className="button quiet"
            onClick={() => openDrawer({ type: 'read-handoff', id: drawer.id, battle: drawer.battle })}
          >
            取消
          </button>
          <button type="submit" form="return-form" className="button primary">
            确认退回
          </button>
        </>
      ),
    };
  }

  // 5. Four-decision Step Checklist
  if (drawer.type === 'step') {
    const stepsToShow = drawer.step ? STEPS.filter((s) => s.no === drawer.step) : STEPS;
    return {
      title: drawer.step ? `第 ${drawer.step} 次决定` : '四次决定 · 待补清单',
      context: data.campaign.title,
      body: (
        <div>
          {stepsToShow.map((step) => {
            const st = stepState(data, step.no, tree);
            return (
              <section className="step-detail" key={step.no}>
                <header>
                  <span className="node-tag">{step.no}</span>
                  <div>
                    <h3>{step.name}</h3>
                    <p className="work-note">{step.question}</p>
                  </div>
                  <Chip
                    text={st.open.length ? `待补 ${st.open.length} 项` : '信息齐全'}
                    tone={st.open.length ? 'amber' : 'green'}
                  />
                </header>
                {st.open.length > 0 && (
                  <ul className="issue-list">
                    {st.open.map((iss, i) => (
                      <li key={i}>
                        <button
                          type="button"
                          className="button issue-link"
                          onClick={() => {
                            if (iss.jump) {
                              selectNode(iss.jump, true);
                            } else if (iss.convert && iss.battle && iss.id) {
                              openDrawer({ type: 'edit', kind: 'task', id: '', battle: iss.battle, gap: iss.id });
                            } else if (iss.read && iss.id && iss.battle) {
                              openDrawer({ type: 'read-handoff', id: iss.id, battle: iss.battle });
                            } else if (iss.kind) {
                              openDrawer({
                                type: 'edit',
                                kind: iss.kind,
                                id: iss.id || '',
                                battle: iss.battle || '',
                                parent: iss.parent || '',
                                goal: iss.goal || '',
                              });
                            }
                          }}
                        >
                          {iss.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {st.hints.length > 0 && (
                  <>
                    <p className="hint-title">结构建议（不阻塞定稿）</p>
                    <ul className="issue-list">
                      {st.hints.map((h, i) => (
                        <li key={i} data-hint="true">
                          <span className="muted">{h.label}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <div className="self-review">
                  <strong>过关自查</strong>
                  <ul>
                    {step.review.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </div>
              </section>
            );
          })}
        </div>
      ),
      foot: (
        <button type="button" className="button quiet" onClick={closeDrawer}>
          关闭
        </button>
      ),
    };
  }

  // 6. Delete Node
  if (drawer.type === 'delete-node') {
    const item = locateNode(data, tree, drawer.kind, drawer.id) as
      | Goal
      | Battle
      | Task
      | Handoff
      | undefined;
    if (!item) return null;
    let name = '';
    let detail = '';
    if (drawer.kind === 'goal') {
      const g = item as Goal;
      const attached = battlesOfGoal(g.id, data, tree).length;
      name = `${goalCode(g.id, data, tree)} ${g.title}`;
      detail = attached
        ? `挂在它下面的 ${attached} 条策略会保留，变成「待挂 G」，需要重新选择所属 G。`
        : '它下面没有策略。';
    } else if (drawer.kind === 'battle') {
      const b = item as Battle;
      const total = countSubtree([b]);
      name = `${tree.battle.get(b.id)?.code || 'S'} ${b.title}`;
      const parts = [
        total.tasks && `${total.tasks} 项任务`,
        total.handoffs && `${total.handoffs} 项下级承接`,
        total.battles > 1 && `下级的 ${total.battles - 1} 条策略`,
      ].filter(Boolean);
      detail = parts.length
        ? `连同下面的${parts.join('、')}一起删除；关联的上下文记录会自动回挂到父节点。`
        : '这条策略下面还没有任务和承接。';
    } else if (drawer.kind === 'task') {
      const t = item as Task;
      const sub = countSubtree([{ tasks: t.subtasks || [], handoffs: [] }]).tasks;
      name = `${tree.task.get(t.id)?.code || 'T'} ${t.title}`;
      detail = sub
        ? `连同 ${sub} 项子任务一起删除；关联的上下文记录会自动回挂到上级节点。`
        : '这项任务没有子任务。';
    } else {
      const h = item as Handoff;
      const total = countSubtree(h.battles);
      name = `下级承接 · ${h.team}`;
      const parts = [
        h.goals.length && `${h.goals.length} 个 G`,
        total.battles && `${total.battles} 条策略`,
        total.tasks && `${total.tasks} 项任务`,
      ].filter(Boolean);
      detail = parts.length ? `连同下级的${parts.join('、')}一起删除。` : '下级还没有开始解码。';
    }

    return {
      title: `删除${ENTITY_LABEL[drawer.kind]}`,
      context: data.campaign.title,
      body: (
        <>
          <p className="delete-name">{name}</p>
          <p>{detail}</p>
          <p className="work-note" style={{ marginTop: 8 }}>
            可从右下角提示撤销恢复。
          </p>
        </>
      ),
      foot: (
        <>
          <button type="button" className="button quiet" onClick={closeDrawer}>
            取消
          </button>
          <button
            type="button"
            className="button danger"
            onClick={() => deleteNode(drawer.kind, drawer.id)}
          >
            确认删除
          </button>
        </>
      ),
    };
  }

  // 7. Delete Campaign
  if (drawer.type === 'delete-campaign') {
    const target = store.campaigns[drawer.index];
    if (!target) return null;
    const total = countSubtree(target.battles);
    return {
      title: '删除战役',
      context: '',
      body: (
        <>
          <p className="delete-name">{target.campaign.title || '未命名战役'}</p>
          <p>
            将删除这场战役及其中的 {target.goals.length} 个 G、{total.battles} 条策略和 {total.tasks} 项任务。
          </p>
          <p className="work-note" style={{ marginTop: 8 }}>
            {backendMode === 'online' ? '可从回收站恢复。' : '可从右下角撤销。'}
          </p>
        </>
      ),
      foot: (
        <>
          <button type="button" className="button quiet" onClick={closeDrawer}>
            取消
          </button>
          <button
            type="button"
            className="button danger"
            onClick={() => deleteCampaign(drawer.index)}
          >
            确认删除
          </button>
        </>
      ),
    };
  }

  return null;
}
