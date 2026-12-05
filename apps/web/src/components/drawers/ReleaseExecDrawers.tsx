import React from 'react';
import {
  ACCEPT_VERDICT,
  ACCEPTOR_ROLE_LABEL,
  acceptanceList,
  acceptRolesOf,
  canReviewAs,
  eligibleAcceptors,
  execIndexOf,
  flatten,
  formatDate,
  issues,
  MEASURE_JUDGE,
  releaseChanges,
  samePerson,
  snapshotOf,
  TASK_STATUS,
  taskAuthority,
  unitText,
} from '@ogsmt/domain';
import type { AcceptanceVerdict, TaskExecStatus } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { OrText } from '../ui';
import type { DrawerViewResult, SharedDrawerProps } from './types';

export function useReleaseExecDrawer({
  data,
  tree,
  error,
  setError,
}: SharedDrawerProps): DrawerViewResult | null {
  const drawer = useCampaignStore((s) => s.drawer);
  const closeDrawer = useCampaignStore((s) => s.closeDrawer);
  const doRelease = useCampaignStore((s) => s.doRelease);
  const confirmDiscardRevision = useCampaignStore((s) => s.confirmDiscardRevision);
  const saveExecutionEntry = useCampaignStore((s) => s.saveExecutionEntry);
  const saveAcceptance = useCampaignStore((s) => s.saveAcceptance);
  const currentUser = useCampaignStore((s) => s.currentUser);

  if (!drawer) return null;

  if (drawer.type === 'release-ask') {
    const r = data.release || { status: 'draft', version: 0, date: '', history: [], snapshot: null };
    const next = r.version + 1;
    const openCount = issues(data, tree).length;
    const all = flatten(data);
    const changes = r.snapshot ? releaseChanges(r.snapshot, snapshotOf(data)) : [];
    return {
      title: `定稿 v${next}`,
      context: data.campaign.title,
      body: (
        <>
          <p>
            定稿后解码只读。「执行评价」按 v{next} 跟进进度和结果。需修改时发起修订，完成后重新定稿。
          </p>
          <dl className="work-facts release-section">
            <div>
              <dt>本次定稿内容</dt>
              <dd>
                {all.goal.size} 个 G · {all.battle.size} 条 S · {all.task.size} 项 T（含下级和子任务）
              </dd>
            </div>
          </dl>
          {openCount > 0 && (
            <p className="release-warn">还有 {openCount} 项待补，可先定稿，后续修订补齐。</p>
          )}
          {r.snapshot && (
            <section className="release-section">
              <h3>和 v{r.version} 相比</h3>
              {changes.length ? (
                <ul className="release-changes">
                  {changes.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p className="work-note">没有发现结构和关键字段的改动。</p>
              )}
            </section>
          )}
          <form
            id="release-form"
            className="form-grid release-section"
            onSubmit={(e) => {
              e.preventDefault();
              const note = String(new FormData(e.currentTarget).get('note') || '').trim();
              if (r.snapshot && !note) {
                setError('请写明这次修订改了什么、为什么改。');
                return;
              }
              doRelease(note);
            }}
          >
            {error && <div className="form-error">{error}</div>}
            <label className="field wide">
              <span>{r.snapshot ? '这次修订改了什么、为什么改 *' : '定稿说明（选填）'}</span>
              <textarea name="note" rows={3} required={Boolean(r.snapshot)} />
            </label>
          </form>
        </>
      ),
      foot: (
        <>
          <button type="button" className="button quiet" onClick={closeDrawer}>
            取消
          </button>
          <button type="submit" form="release-form" className="button primary">
            确认定稿
          </button>
        </>
      ),
    };
  }

  if (drawer.type === 'release-history') {
    const history = [...(data.release?.history || [])].reverse();
    return {
      title: '定稿记录',
      context: data.campaign.title,
      body: (
        <div className="release-history">
          {history.length ? (
            history.map((entry) => (
              <section key={entry.version}>
                <h3>
                  v{entry.version} · {formatDate(entry.date)}
                </h3>
                <p>{entry.note || <span className="muted">没有填写说明</span>}</p>
                {entry.changes?.length > 0 && (
                  <ul className="release-changes">
                    {entry.changes.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))
          ) : (
            <p className="empty-state">还没有定稿记录。</p>
          )}
        </div>
      ),
      foot: (
        <button type="button" className="button quiet" onClick={closeDrawer}>
          关闭
        </button>
      ),
    };
  }

  if (drawer.type === 'release-discard') {
    const r = data.release!;
    const changes = r.snapshot ? releaseChanges(r.snapshot, snapshotOf(data)) : [];
    return {
      title: '放弃修订',
      context: data.campaign.title,
      body: (
        <>
          <p>解码将恢复为 v{r.version} 定稿版本，本次修订改动会丢失。</p>
          {changes.length ? (
            <section className="release-section">
              <h3>会丢掉的改动</h3>
              <ul className="release-changes">
                {changes.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </section>
          ) : (
            <p className="work-note">这次修订还没有改动。</p>
          )}
        </>
      ),
      foot: (
        <>
          <button type="button" className="button quiet" onClick={closeDrawer}>
            取消
          </button>
          <button type="button" className="button danger" onClick={confirmDiscardRevision}>
            确认放弃
          </button>
        </>
      ),
    };
  }

  if (drawer.type === 'exec-edit') {
    const unavailable = drawer.campaignId === undefined ? null : {
      title: '事项已更新',
      context: data.campaign.title,
      body: <p>该事项在当前定稿中已不可用。</p>,
      foot: null,
    };
    const idx = execIndexOf(data);
    const snap = data.release?.snapshot;
    if (!idx || !snap) return unavailable;
    const flatSnap = flatten(snap);
    const exec = data.execution || { reviewDate: '', goals: {}, measures: {}, tasks: {} };
    const context = snap.campaign.title;

    const handleExecSubmit = (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setError('');
      const form = e.currentTarget;
      const fd = new FormData(form);
      const values: Record<string, string> = {};
      for (const [k, v] of fd.entries()) values[k] = String(v).trim();
      const raiseInput = form.elements.namedItem('raise') as HTMLInputElement | null;
      values.raise = raiseInput?.checked ? '1' : '';
      saveExecutionEntry(drawer.kind, drawer.id, values, drawer.campaignId);
    };

    const foot = (
      <>
        <button type="button" className="button quiet" onClick={closeDrawer}>
          取消
        </button>
        <button type="submit" form="exec-form" className="button primary">
          保存
        </button>
      </>
    );

    if (drawer.kind === 'task') {
      const row = idx.all.find(({ task }) => task.id === drawer.id);
      if (!row) return unavailable;
      const rec = exec.tasks[drawer.id] || {};
      const status: TaskExecStatus = rec.status || 'todo';
      const auth = taskAuthority(snap, drawer.id);
      const history = acceptanceList(rec);
      const mode = drawer.intent === 'review' ? 'review' : drawer.intent === 'acceptance' ? 'accept' : 'fill';
      const titleCore = `${row.sCode} › ${row.code} ${row.task.title}`;
      const facts = (
        <dl className="work-facts">
          <div><dt>负责人</dt><dd><OrText value={row.task.pm} placeholder="待定" /></dd></div>
          <div><dt>计划交付</dt><dd>{formatDate(row.task.due)}</dd></div>
          <div><dt>验收人</dt><dd><OrText value={row.task.acceptor} placeholder="待定" /></dd></div>
          {auth?.upper && <div><dt>{auth.upperFrom}负责人</dt><dd>{auth.upper}</dd></div>}
          <div><dt>验收标准</dt><dd><OrText value={row.task.acceptance} /></dd></div>
        </dl>
      );
      const historyBlock = history.length > 0 && (
        <section className="acc-history">
          <h3>验收记录</h3>
          <ol>
            {history.map((a) => {
              const [label, tone] = ACCEPT_VERDICT[a.verdict];
              return (
                <li key={a.id}>
                  <div className="acc-history-head">
                    <span className={`chip ${tone}`}>{a.kind === 'review' ? `复核改为${label}` : label}</span>
                    <span>第 {a.round} 轮{a.kind === 'review' ? ' · 复核' : ''}</span>
                    <span>{a.by} · {a.byRole}</span>
                    <span className="muted">{formatDate(a.at)}</span>
                  </div>
                  {a.opinion && <p>{a.opinion}</p>}
                </li>
              );
            })}
          </ol>
        </section>
      );
      const cancel = (label = '取消') => (
        <button type="button" className="button quiet" onClick={closeDrawer}>{label}</button>
      );

      if (mode === 'fill') {
        if (status === 'passed') {
          return {
            title: `回填 · ${titleCore}`,
            context,
            body: (
              <>
                {facts}
                <p className="work-note acc-lock">已验收通过，交付记录锁定。若结论需要改，请主帅或战略 BP 发起复核。</p>
                {historyBlock}
              </>
            ),
            foot: cancel('关闭'),
          };
        }
        const options: TaskExecStatus[] = ['todo', 'doing', 'delivered'];
        return {
          title: `回填 · ${titleCore}`,
          context,
          body: (
            <>
              {facts}
              {status === 'failed' && (
                <p className="release-warn">上一轮验收未通过。改完后把状态改为「已交付」，重新提交验收。</p>
              )}
              <form
                id="exec-form"
                className="form-grid"
                style={{ marginTop: 12 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  setError('');
                  const form = e.currentTarget;
                  const fd = new FormData(form);
                  const values: Record<string, string> = {};
                  for (const [k, v] of fd.entries()) values[k] = String(v).trim();
                  const raiseInput = form.elements.namedItem('raise') as HTMLInputElement | null;
                  values.raise = raiseInput?.checked ? '1' : '';
                  if (status === 'failed' && values.status !== 'delivered') {
                    values.status = 'failed';
                  }
                  if (values.status === 'delivered') {
                    if (!values.doneDate) { setError('提交验收前，请填写实际交付日期。'); return; }
                    if (!values.evidence) { setError('提交验收前，请写明交付物或证据，验收人要看。'); return; }
                  }
                  saveExecutionEntry('task', drawer.id, values, drawer.campaignId);
                }}
              >
                {error && <div className="form-error">{error}</div>}
                <label className="field">
                  <span>状态</span>
                  <select name="status" defaultValue={status === 'failed' ? 'failed' : status}>
                    {status === 'failed' && <option value="failed">验收未通过，整改中</option>}
                    {options.map((v) => (
                      <option key={v} value={v}>{v === 'delivered' ? '已交付，提交验收' : TASK_STATUS[v][0]}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>实际交付日期</span>
                  <input type="date" name="doneDate" defaultValue={rec.doneDate || ''} />
                </label>
                <label className="field wide">
                  <span>交付物与证据（提交验收时必填）</span>
                  <textarea name="evidence" rows={2} defaultValue={rec.evidence || ''} />
                </label>
                <label className="field wide raise-field">
                  <span>
                    <input type="checkbox" name="raise" value="1" defaultChecked={rec.raise === '1'} /> 提给执行反馈
                  </span>
                  <small>正常但需主帅知道或拍板时勾选。异常项自动进入。</small>
                </label>
              </form>
              {historyBlock}
            </>
          ),
          foot,
        };
      }

      // 验收 / 复核
      const isReview = mode === 'review';
      const ready = isReview ? status === 'passed' || status === 'failed' : status === 'delivered';
      const last = history[history.length - 1];
      const online = Boolean(currentUser);
      const myRoles = auth && currentUser ? acceptRolesOf(auth, currentUser.name, currentUser.role) : [];
      const allowed = isReview ? canReviewAs(myRoles) : myRoles.length > 0;
      const offlineChoices = auth
        ? eligibleAcceptors(auth).filter((c) => !isReview || c.role === 'commander')
        : [];
      const verb = isReview ? '复核' : '验收';
      let blocker = '';
      if (!ready) blocker = isReview ? '这项任务还没有验收结论，不需要复核。' : '负责人还没有提交交付，暂不能验收。';
      else if (online && samePerson(currentUser!.name, row.task.pm)) blocker = '你是这项任务的负责人，不能验收自己的任务。';
      else if (online && !allowed)
        blocker = isReview
          ? '复核只能由主帅或战略 BP 发起。'
          : `你不在这项任务的验收范围内。可验收：指定验收人、${auth?.upperFrom || '上一层'}负责人、主帅、战略 BP。`;

      return {
        title: `${verb} · ${titleCore}`,
        context,
        body: (
          <>
            {facts}
            <dl className="work-facts acc-delivery">
              <div><dt>交付日期</dt><dd>{rec.doneDate ? formatDate(rec.doneDate) : <span className="muted">未填</span>}</dd></div>
              <div><dt>交付物与证据</dt><dd><OrText value={rec.evidence} placeholder="负责人未填写" /></dd></div>
              {isReview && last && (
                <div><dt>当前结论</dt><dd>{ACCEPT_VERDICT[last.verdict][0]} · {last.by} · {formatDate(last.at)}</dd></div>
              )}
              {isReview && !last && rec.result && (
                <div><dt>当前结论</dt><dd>{TASK_STATUS[status][0]} · {rec.result}</dd></div>
              )}
            </dl>
            {blocker ? (
              <p className="release-warn">{blocker}</p>
            ) : (
              <form
                id="acc-form"
                className="form-grid"
                style={{ marginTop: 12 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  setError('');
                  const fd = new FormData(e.currentTarget);
                  const verdict = String(fd.get('verdict') || '') as AcceptanceVerdict;
                  const opinion = String(fd.get('opinion') || '').trim();
                  if (!verdict) { setError(`请选择${verb}结论。`); return; }
                  if (isReview && last && verdict === last.verdict) { setError('复核结论与当前结论相同，无需复核。'); return; }
                  if (!opinion && (isReview || verdict !== 'passed')) {
                    setError(isReview ? '请写明改判理由。' : verdict === 'failed' ? '请写明不通过的原因和整改要求。' : '请写明通过附带的条件。');
                    return;
                  }
                  let by = '';
                  let byRole = '';
                  if (online) {
                    by = currentUser!.name;
                    const role = isReview ? (myRoles.includes('commander') ? 'commander' : 'bp') : myRoles[0];
                    byRole = ACCEPTOR_ROLE_LABEL[role];
                  } else {
                    const pick = String(fd.get('by') || '');
                    if (pick === '__bp') {
                      by = String(fd.get('bpName') || '').trim();
                      byRole = ACCEPTOR_ROLE_LABEL.bp;
                      if (!by) { setError('请填写战略 BP 的姓名。'); return; }
                    } else {
                      const c = offlineChoices.find((x) => x.name === pick);
                      if (!c) { setError(`请选择${verb}人。`); return; }
                      by = c.name;
                      byRole = ACCEPTOR_ROLE_LABEL[c.role];
                    }
                    if (samePerson(by, row.task.pm)) { setError('负责人不能验收自己的任务。'); return; }
                  }
                  saveAcceptance(drawer.id, { kind: isReview ? 'review' : 'accept', verdict, opinion, by, byRole }, drawer.campaignId);
                }}
              >
                {error && <div className="form-error">{error}</div>}
                <fieldset className="field wide acc-verdicts">
                  <span>{verb}结论</span>
                  <div>
                    {(Object.keys(ACCEPT_VERDICT) as AcceptanceVerdict[]).map((v) => (
                      <label key={v} className={`acc-verdict ${ACCEPT_VERDICT[v][1]}`}>
                        <input type="radio" name="verdict" value={v} />
                        {ACCEPT_VERDICT[v][0]}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className="field wide">
                  <span>{isReview ? '改判理由 *' : '验收意见（不通过或有条件通过时必填）'}</span>
                  <textarea name="opinion" rows={3} placeholder={isReview ? '为什么改判，依据是什么' : '对照验收标准，说清达到了什么、差在哪里、要补什么'} />
                </label>
                {online ? (
                  <p className="work-note wide">
                    以 {currentUser!.name}（{myRoles.map((r) => ACCEPTOR_ROLE_LABEL[r]).join('、')}）身份{verb}，提交后进入记录，不能修改或删除。
                  </p>
                ) : (
                  <>
                    <label className="field">
                      <span>{verb}人</span>
                      <select name="by" defaultValue={offlineChoices[0]?.name || '__bp'}>
                        {offlineChoices.map((c) => (
                          <option key={c.name} value={c.name}>{c.name} · {ACCEPTOR_ROLE_LABEL[c.role]}</option>
                        ))}
                        <option value="__bp">战略 BP（填写姓名）</option>
                      </select>
                    </label>
                    <label className="field">
                      <span>战略 BP 姓名</span>
                      <input name="bpName" placeholder="选择战略 BP 时填写" />
                    </label>
                  </>
                )}
              </form>
            )}
            {historyBlock}
          </>
        ),
        foot: blocker ? cancel('关闭') : (
          <>
            {cancel()}
            <button type="submit" form="acc-form" className="button primary">
              提交{verb}结论
            </button>
          </>
        ),
      };
    }

    if (drawer.kind === 'measure') {
      const battle = flatSnap.battle.get(drawer.id);
      if (!battle) return unavailable;
      const rec = exec.measures[drawer.id] || {};
      return {
        title: `回填 · ${battle.title} · 衡量 M`,
        context,
        body: (
          <>
            <dl className="work-facts">
              <div><dt>效果指标</dt><dd><OrText value={battle.measure} /></dd></div>
              <div><dt>现状 → 目标</dt><dd><OrText value={battle.threshold} /></dd></div>
              {battle.process && <div><dt>过程指标</dt><dd>{battle.process}</dd></div>}
            </dl>
            <form id="exec-form" className="form-grid" style={{ marginTop: 12 }} onSubmit={handleExecSubmit}>
              <label className="field">
                <span>效果指标实际值</span>
                <input name="actual" defaultValue={rec.actual || ''} />
              </label>
              <label className="field">
                <span>观察日期</span>
                <input type="date" name="date" defaultValue={rec.date || ''} />
              </label>
              {battle.process && (
                <label className="field">
                  <span>过程指标实际值</span>
                  <input name="processActual" defaultValue={rec.processActual || ''} />
                </label>
              )}
              <label className="field">
                <span>判断</span>
                <select name="judge" defaultValue={rec.judge || ''}>
                  <option value="">暂不判断</option>
                  {Object.entries(MEASURE_JUDGE).map(([v, [label]]) => (
                    <option key={v} value={v}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="field wide">
                <span>说明（卡片与执行反馈原句）</span>
                <textarea name="note" rows={3} defaultValue={rec.note || ''} />
              </label>
              <label className="field wide raise-field">
                <span>
                  <input type="checkbox" name="raise" value="1" defaultChecked={rec.raise === '1'} /> 提给执行反馈
                </span>
                <small>正常但需主帅知道或拍板时勾选。未达标或待观察自动进入。</small>
              </label>
            </form>
          </>
        ),
        foot,
      };
    }

    const goal = flatSnap.goal.get(drawer.id);
    if (!goal) return unavailable;
    const rec = exec.goals[drawer.id] || {};
    return {
      title: `回填 · ${goal.title} · 目标 G`,
      context,
      body: (
        <>
          <dl className="work-facts">
            <div>
              <dt>基线 → 目标</dt>
              <dd>{unitText(goal.baseline, goal.unit) || '—'} → {unitText(goal.target, goal.unit) || '—'}</dd>
            </div>
            <div><dt>口径</dt><dd><OrText value={goal.method} /></dd></div>
            <div><dt>出数人</dt><dd><OrText value={goal.dataOwner} placeholder="待定" /></dd></div>
          </dl>
          <form id="exec-form" className="form-grid" style={{ marginTop: 12 }} onSubmit={handleExecSubmit}>
            <label className="field">
              <span>实际值{goal.unit ? `（${goal.unit}）` : ''}</span>
              <input name="actual" defaultValue={rec.actual || ''} />
            </label>
            <label className="field">
              <span>出数日期</span>
              <input type="date" name="date" defaultValue={rec.date || ''} />
            </label>
            <label className="field wide">
              <span>说明（卡片与执行反馈原句）</span>
              <textarea name="note" rows={3} defaultValue={rec.note || ''} />
            </label>
            <label className="field wide raise-field">
              <span>
                <input type="checkbox" name="raise" value="1" defaultChecked={rec.raise === '1'} /> 提给执行反馈
              </span>
              <small>正常但需主帅知道或拍板时勾选。落后进度自动进入。</small>
            </label>
          </form>
        </>
      ),
      foot,
    };
  }

  return null;
}
