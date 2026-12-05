import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  battlesOfGoal,
  formatDate,
  goalCode,
  goalComparison,
  HANDOFF_STATUS,
  indexTree,
  measureValue,
  shortName,
  unassignedBattles,
} from '@ogsmt/domain';
import type { Battle, Goal } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';

function houseMeasure(battle: Battle): { target: string; baseline: string } {
  const parts = String(battle.threshold || '')
    .split('→')
    .map((part) => part.trim())
    .filter(Boolean);
  return {
    target: parts[parts.length - 1] || '',
    baseline: parts.length > 1 ? parts[0] : '',
  };
}

export function HouseView() {
  const store = useCampaignStore((s) => s.store);
  const selectNode = useCampaignStore((s) => s.selectNode);
  const setTab = useCampaignStore((s) => s.setTab);
  const data = store.campaigns[store.active];
  const tree = useMemo(() => indexTree(data), [data]);
  const [full, setFull] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const houseRef = useRef<HTMLDivElement>(null);

  const fitHouse = useCallback(() => {
    const box = scrollRef.current;
    const house = houseRef.current;
    if (!house) return;
    if (!full || !box) {
      house.style.zoom = '';
      return;
    }
    house.style.zoom = '1';
    const scale = Math.min(
      box.clientWidth / (house.offsetWidth || 1),
      box.clientHeight / (house.offsetHeight || 1),
      1.6,
    );
    house.style.zoom = Math.max(scale, 0.5).toFixed(3);
  }, [full]);

  useEffect(() => {
    document.documentElement.classList.toggle('house-full', full);
    const raf = window.requestAnimationFrame(fitHouse);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && full) setFull(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', fitHouse);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', fitHouse);
      document.documentElement.classList.remove('house-full');
      if (houseRef.current) houseRef.current.style.zoom = '';
    };
  }, [full, fitHouse, store.active, data]);

  const { campaign } = data;
  const loose = unassignedBattles(data);
  const groups: Array<{ goal: Goal | null; battles: Battle[] }> = [
    ...data.goals.map((goal) => ({ goal, battles: battlesOfGoal(goal.id, data, tree) })),
    ...(loose.length ? [{ goal: null, battles: loose }] : []),
  ];
  const columns = groups.flatMap(({ battles }) => (battles.length ? battles : [null]));
  const n = Math.max(columns.length, 1);
  const gaps = data.battles.flatMap((battle) =>
    battle.gaps.map((gap) => ({ gap, code: tree.battle.get(battle.id)?.code || 'S' })),
  );
  const taskTotal = data.battles.reduce((sum, b) => sum + b.tasks.length, 0);

  if (!data.goals.length && !data.battles.length) {
    return (
      <section className="house-wrap">
        <p className="empty-state">
          暂无目标或策略。{' '}
          <button type="button" className="button text-link" onClick={() => setTab('work')}>
            解码工作区
          </button>
        </p>
      </section>
    );
  }

  return (
    <section className="house-wrap" aria-label="战略屋">
      {full ? (
        <div className="map-full-bar house-full-bar" role="toolbar" aria-label="战略屋投屏">
          <strong className="map-full-title">{campaign.title || '战略屋'}</strong>
          <button
            type="button"
            className="button small map-full-close"
            onClick={() => setFull(false)}
          >
            关闭全屏
          </button>
          <span className="muted">或按 Esc</span>
        </div>
      ) : (
        <div className="house-bar">
          <span>
            {data.goals.length} 个 G · {data.battles.length} 条策略 · {taskTotal} 项关键任务
          </span>
          <span className="house-actions">
            <button type="button" className="button quiet small" onClick={() => window.print()}>
              打印 / 存为 PDF
            </button>
            <button
              type="button"
              className="button small present-button"
              onClick={() => setFull(true)}
            >
              投屏
            </button>
          </span>
        </div>
      )}

      <div className="house-scroll" ref={scrollRef}>
        <div
          className="house"
          ref={houseRef}
          style={{ '--cols': n } as React.CSSProperties}
        >
          <div className="house-roof">
            <h2 className="house-o" title={campaign.title || ''}>
              {campaign.title || '战役名称待填写'}
            </h2>
            <p className="house-purpose" title={campaign.purpose || ''}>
              {campaign.purpose || <span className="house-warn">战役目的待填写</span>}
            </p>
            <p className="house-meta">
              主帅 {shortName(campaign.owner) || '待定'} · 截止 {formatDate(campaign.deadline)}
            </p>
          </div>

          <div className="house-grid">
            <div className="house-label">目标 G</div>
            {groups.map(({ goal, battles }, idx) => (
              <button
                key={goal?.id || `loose-${idx}`}
                type="button"
                className={`house-beam${goal ? '' : ' house-beam-loose'}`}
                style={{ gridColumn: `span ${Math.max(battles.length, 1)}` }}
                disabled={!goal}
                title={goal ? `看 ${goalCode(goal.id, data, tree)} 的完整拆解` : undefined}
                onClick={() => goal && selectNode(goal.id, true)}
              >
                {goal ? (
                  <>
                    <span className="house-beam-code">{goalCode(goal.id, data, tree)}</span>
                    <span className="house-beam-title">{goal.title}</span>
                    <strong className="house-beam-value">{goalComparison(goal)}</strong>
                  </>
                ) : (
                  <span className="house-beam-title">未关联目标的策略</span>
                )}
              </button>
            ))}

            <div className="house-label house-label-plain" />
            {columns.map((battle, i) => {
              if (!battle)
                return (
                  <div className="house-cell house-blank" key={`h-${i}`}>
                    暂无策略
                  </div>
                );
              const branch = tree.battle.get(battle.id)!;
              return (
                <div className="house-cell house-cell-head" key={`h-${battle.id}`}>
                  <button
                    type="button"
                    className="house-s-head"
                    title={`看 ${branch.code} 的完整拆解`}
                    onClick={() => selectNode(battle.id, true)}
                  >
                    <span className="node-tag">{branch.code}</span>
                    <span className="house-s-title">{battle.title}</span>
                    <span className="house-s-owner">
                      {battle.owner ? (
                        `${shortName(battle.owner)}负责`
                      ) : (
                        <span className="house-warn">负责人待定</span>
                      )}
                    </span>
                  </button>
                </div>
              );
            })}

            <div className="house-label">做法</div>
            {columns.map((battle, i) =>
              battle ? (
                <div className="house-cell" key={`how-${battle.id}`}>
                  <p className="house-how" title={battle.description || ''}>
                    {battle.description || <span className="house-warn">做法待补</span>}
                  </p>
                </div>
              ) : (
                <div className="house-cell house-blank" key={`how-${i}`} />
              ),
            )}

            <div className="house-label">衡量 M</div>
            {columns.map((battle, i) => {
              if (!battle) return <div className="house-cell house-blank" key={`m-${i}`} />;
              const branch = tree.battle.get(battle.id)!;
              const mCode = branch.code.replace(/^S/, 'M');
              const { target, baseline } = houseMeasure(battle);
              return (
                <div className="house-cell" key={`m-${battle.id}`}>
                  <div className="house-m">
                    <span className="house-m-code">{mCode}</span>
                    <strong className="house-m-value">
                      {target || <span className="house-warn">待补</span>}
                    </strong>
                    <span className="house-m-name" title={measureValue(battle)}>
                      {battle.measure || <span className="house-warn">指标待补</span>}
                      {baseline ? ` · 现状 ${baseline}` : ''}
                    </span>
                    {battle.process && (
                      <span className="house-m-process" title={battle.process}>
                        过程指标：{battle.process}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            <div className="house-label">关键任务 T</div>
            {columns.map((battle, i) => {
              if (!battle) return <div className="house-cell house-blank" key={`t-${i}`} />;
              const sortedTasks = battle.tasks
                .slice()
                .sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9')));
              return (
                <div className="house-cell" key={`t-${battle.id}`}>
                  {sortedTasks.map((task) => {
                    const entry = tree.task.get(task.id);
                    const tcode = entry?.code || 'T';
                    const missing = !task.pm
                      ? '缺负责人'
                      : !task.acceptor || task.acceptor === task.pm
                        ? '缺验收人'
                        : '';
                    const tip = [
                      `${tcode} ${task.title}`,
                      `负责人 ${task.pm || '待定'}`,
                      `验收人 ${task.acceptor || '待定'}`,
                      `交付 ${task.due ? formatDate(task.due) : '待定'}`,
                    ].join('\n');
                    return (
                      <button
                        type="button"
                        className="house-task"
                        key={task.id}
                        title={tip}
                        onClick={() => selectNode(task.id, true)}
                      >
                        <span className="house-task-due">
                          {task.due ? (
                            formatDate(task.due).slice(5)
                          ) : (
                            <span className="house-warn">待定</span>
                          )}
                        </span>
                        <span className="house-task-code">{tcode}</span>
                        <span className="house-task-title">
                          {task.title}
                          {missing && (
                            <>
                              {' '}
                              <span className="house-warn">{missing}</span>
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })}
                  {battle.handoffs.map((h) => (
                    <button
                      type="button"
                      className="house-handoff"
                      key={h.id}
                      title={`${h.team}：${h.objective || '下级 O 待编制'}`}
                      onClick={() => selectNode(h.id, true)}
                    >
                      <span className="house-task-due">交下级</span>
                      <span className="house-handoff-team">{h.team}</span>
                      {h.status !== 'confirmed' && (
                        <span className="house-warn">{HANDOFF_STATUS[h.status]}</span>
                      )}
                    </button>
                  ))}
                  {!sortedTasks.length && !battle.handoffs.length && (
                    <p className="house-empty">
                      <span className="house-warn">暂无关键任务</span>
                    </p>
                  )}
                </div>
              );
            })}

            <div className="house-label">资源保障</div>
            <div className="house-ground" style={{ gridColumn: `span ${n}` }}>
              {gaps.length ? (
                gaps.map(({ gap, code }) => (
                  <span className="house-gap" key={gap.id} title={`${gap.type}　${gap.text}`}>
                    <b>{code}</b>
                    {gap.owner ? `${gap.owner} · ` : ''}
                    {gap.text}{' '}
                    {gap.taskId ? (
                      <span className="house-ok">已转任务</span>
                    ) : gap.owner && gap.agreed !== 'yes' ? (
                      <span className="house-warn">待答应</span>
                    ) : (
                      <span className="house-warn">待转成任务</span>
                    )}
                  </span>
                ))
              ) : (
                <span className="house-none">暂无资源保障或协同任务。</span>
              )}
            </div>
          </div>

          <div className="house-plinth" />
        </div>
      </div>
    </section>
  );
}
