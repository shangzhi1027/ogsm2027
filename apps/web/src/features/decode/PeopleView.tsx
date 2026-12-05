import React, { useMemo, useState } from 'react';
import {
  battleTrail,
  buildPeopleWorkloads,
  canEditDecode,
  formatDate,
  indexTree,
  levelName,
  ROLE_NAMES,
  taskState,
} from '@ogsmt/domain';
import type { PersonEntry, RoleKey } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { Chip, OrText } from '../../components/ui';

export function PeopleView() {
  const store = useCampaignStore((s) => s.store);
  const openDrawer = useCampaignStore((s) => s.openDrawer);
  const selectNode = useCampaignStore((s) => s.selectNode);
  const backendMode = useCampaignStore((s) => s.backendMode);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const data = store.campaigns[store.active];
  const tree = useMemo(() => indexTree(data), [data]);
  const locked =
    data.release?.status === 'final' || !canEditDecode(backendMode === 'online' ? currentUser : null);

  const [viewMode, setViewMode] = useState<'tasks' | 'workload'>('tasks');
  const [battleFilter, setBattleFilter] = useState('');
  const [query, setQuery] = useState('');

  const allTasks = useMemo(() => Array.from(tree.task.values()), [tree]);
  const allBattles = useMemo(() => Array.from(tree.battle.values()), [tree]);
  const workloads = useMemo(() => buildPeopleWorkloads(data, tree), [data, tree]);

  const supportEntries = useMemo(
    () =>
      allBattles.flatMap((branch) =>
        branch.battle.gaps.map((gap) => ({
          gap,
          branch,
          task: gap.taskId ? tree.task.get(gap.taskId) || null : null,
        })),
      ),
    [allBattles, tree],
  );

  const supportTaskIds = useMemo(
    () => new Set(supportEntries.map(({ gap }) => gap.taskId).filter(Boolean)),
    [supportEntries],
  );

  const decomposedTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allTasks
      .filter(({ task }) => !supportTaskIds.has(task.id))
      .filter(({ task, branch, code, path }) => {
        if (battleFilter && !branch.battlePath.includes(battleFilter)) return false;
        if (!q) return true;
        const terms = [
          `${branch.code} › ${code}`,
          ...battleTrail(branch, tree),
          ...path,
          task.pm,
          task.acceptor,
          ...(['stakeholders', 'collaborators', 'support'] as RoleKey[]).flatMap((key) =>
            task[key].flatMap(({ name, note }) => [name, note]),
          ),
        ];
        return terms.filter(Boolean).join(' ').toLowerCase().includes(q);
      });
  }, [allTasks, supportTaskIds, battleFilter, query, tree]);

  const filteredSupports = useMemo(() => {
    const q = query.trim().toLowerCase();
    return supportEntries.filter(({ gap, branch, task }) => {
      if (battleFilter && !branch.battlePath.includes(battleFilter)) return false;
      if (!q) return true;
      const terms = [
        branch.code,
        branch.battle.title,
        gap.type,
        gap.text,
        gap.owner,
        task ? `${task.code} ${task.task.title}` : '',
        task?.task.pm,
        task?.task.acceptor,
      ];
      return terms.filter(Boolean).join(' ').toLowerCase().includes(q);
    });
  }, [supportEntries, battleFilter, query]);

  const pendingSupports = useMemo(
    () => filteredSupports.filter(({ task }) => !task).length,
    [filteredSupports],
  );

  const filteredWorkloads = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return workloads;
    return workloads.filter((w) => w.name.toLowerCase().includes(q));
  }, [workloads, query]);

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const renderPeopleCell = (list: PersonEntry[]) => {
    if (!list.length) return <span className="muted">—</span>;
    return list.map((p, idx) => (
      <div className="person-entry" key={idx}>
        <span className="person-name">{p.name}</span>
        {p.note && <small>{p.note}</small>}
      </div>
    ));
  };

  return (
    <section className="directory" aria-labelledby="people-title">
      <header className="directory-head">
        <div>
          <h2 id="people-title">任务责任清单</h2>
          <p className="section-copy" aria-live="polite">
            {viewMode === 'tasks' ? (
              <>
                <button
                  type="button"
                  className="button text-link"
                  onClick={() => scrollToSection('people-decomposed')}
                >
                  拆解任务 {decomposedTasks.length} 项
                </button>{' '}
                ·{' '}
                <button
                  type="button"
                  className="button text-link"
                  onClick={() => scrollToSection('people-support')}
                >
                  协同与保障 {filteredSupports.length} 项
                </button>
              </>
            ) : (
              `共 ${filteredWorkloads.length} 位成员参与当前战役`
            )}
          </p>
        </div>

        <div className="filters">
          <div className="people-mode-switch" role="group" aria-label="视图方式">
            <button
              type="button"
              className={`button small quiet${viewMode === 'tasks' ? ' is-active' : ''}`}
              onClick={() => setViewMode('tasks')}
            >
              按任务清单
            </button>
            <button
              type="button"
              className={`button small quiet${viewMode === 'workload' ? ' is-active' : ''}`}
              onClick={() => setViewMode('workload')}
            >
              按人员负载（{workloads.length}）
            </button>
          </div>

          {viewMode === 'tasks' && (
            <label>
              <span>策略</span>
              <select value={battleFilter} onChange={(e) => setBattleFilter(e.target.value)}>
                <option value="">全部策略</option>
                {allBattles.map(({ battle, code }) => (
                  <option key={battle.id} value={battle.id}>
                    {code} {battle.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label>
            <span>搜索</span>
            <input
              type="search"
              value={query}
              placeholder={viewMode === 'tasks' ? '任务、编号、人员或资源' : '输入姓名或团队'}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
      </header>

      {viewMode === 'workload' ? (
        <div className="workload-grid">
          {filteredWorkloads.length ? (
            filteredWorkloads.map((person) => {
              const lateCount = data.release?.snapshot
                ? person.pmTasks.filter(({ task }) => taskState(data, task).late > 0).length
                : 0;
              return (
                <article className="workload-card" key={person.name}>
                  <div className="workload-head">
                    <strong>{person.name}</strong>
                    {lateCount > 0 && <Chip text={`逾期 ${lateCount}`} tone="red" />}
                  </div>
                  <div className="workload-counts">
                    <Chip
                      text={`负责 T：${person.pmTasks.length}`}
                      tone={person.pmTasks.length >= 5 ? 'amber' : 'blue'}
                    />
                    <Chip text={`验收 T：${person.acceptorTasks.length}`} />
                    {person.ownedBattles.length > 0 && (
                      <Chip text={`负责 S：${person.ownedBattles.length}`} />
                    )}
                    {person.collaboratorTasks.length > 0 && (
                      <Chip text={`协同：${person.collaboratorTasks.length}`} />
                    )}
                  </div>
                  {person.pmTasks.length > 0 && (
                    <ul className="workload-list">
                      {person.pmTasks.map(({ task, branch, code }) => (
                        <li key={task.id}>
                          <button
                            type="button"
                            className="button text-link"
                            onClick={() => selectNode(task.id, true)}
                          >
                            {branch.code} › {code} {task.title}
                          </button>
                          <span className="muted">{formatDate(task.due)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })
          ) : (
            <p className="empty-state">
              {query.trim() ? '没有匹配的人员。' : '暂无人员负载。'}
            </p>
          )}
        </div>
      ) : (
        <>
          <h3 className="people-group" id="people-decomposed">
            拆解任务 <span>{decomposedTasks.length} 项</span>
          </h3>
          <div className="responsibility-table-wrap">
            <table className="responsibility-table" role="table" aria-label="拆解任务">
              <thead>
                <tr>
                  <th scope="col">关键任务</th>
                  <th scope="col">负责人</th>
                  <th scope="col">验收人</th>
                  <th scope="col">关键干系人</th>
                  <th scope="col">协同者</th>
                  <th scope="col">资源支持</th>
                </tr>
              </thead>
              <tbody>
                {decomposedTasks.length ? (
                  decomposedTasks.map(({ task, branch, code, path }) => (
                    <tr key={task.id} id={`people-${task.id}`}>
                      <th scope="row">
                        <button
                          type="button"
                          className="button item-trigger"
                          onClick={() =>
                            openDrawer({ type: 'read-task', id: task.id, battle: branch.battle.id })
                          }
                        >
                          {code} {task.title}
                        </button>
                        <small>{[...battleTrail(branch, tree), ...path.slice(0, -1)].join(' › ')}</small>
                        <small>
                          {levelName(branch.layer)} · 交付 {formatDate(task.due)}
                        </small>
                      </th>
                      <td data-label="负责人">
                        <strong className="person-name">
                          <OrText value={task.pm} placeholder="待定" />
                        </strong>
                      </td>
                      <td data-label="验收人">
                        <strong className="person-name">
                          <OrText value={task.acceptor} placeholder="待定" />
                        </strong>
                      </td>
                      {(['stakeholders', 'collaborators', 'support'] as RoleKey[]).map((key) => (
                        <td key={key} data-label={ROLE_NAMES[key]}>
                          {renderPeopleCell(task[key])}
                        </td>
                      ))}
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="empty-state">
                      {query.trim() || battleFilter ? '没有符合条件的任务。' : '暂无关键任务。'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <h3 className="people-group" id="people-support">
            协同与保障{' '}
            <span>
              {filteredSupports.length} 项
              {pendingSupports ? ` · ${pendingSupports} 项待转成任务` : ''}
            </span>
          </h3>
          <div className="responsibility-table-wrap">
            <table className="responsibility-table support-table" role="table" aria-label="协同与保障">
              <thead>
                <tr>
                  <th scope="col">保障事项</th>
                  <th scope="col">需要配合</th>
                  <th scope="col">对方答应</th>
                  <th scope="col">转成的任务</th>
                  <th scope="col">负责人</th>
                  <th scope="col">交付</th>
                </tr>
              </thead>
              <tbody>
                {filteredSupports.length ? (
                  filteredSupports.map(({ gap, branch, task }) => (
                    <tr key={gap.id}>
                      <th scope="row">
                        <strong className="support-text">{gap.text}</strong>
                        <small>
                          {branch.code} {branch.battle.title}
                          {gap.type ? ` · ${gap.type}` : ''}
                        </small>
                      </th>
                      <td data-label="需要配合">
                        {gap.owner ? (
                          <strong className="person-name">{gap.owner}</strong>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td data-label="对方答应">
                        {!gap.owner ? (
                          <span className="muted">—</span>
                        ) : gap.agreed === 'yes' ? (
                          <Chip text="已答应" tone="green" />
                        ) : (
                          <Chip text="待答应" tone="amber" />
                        )}
                      </td>
                      <td data-label="转成的任务">
                        {task ? (
                          <button
                            type="button"
                            className="button item-trigger"
                            onClick={() =>
                              openDrawer({
                                type: 'read-task',
                                id: task.task.id,
                                battle: task.branch.battle.id,
                              })
                            }
                          >
                            {task.code} {task.task.title}
                          </button>
                        ) : !locked ? (
                          <button
                            type="button"
                            className="button quiet small"
                            onClick={() =>
                              openDrawer({
                                type: 'edit',
                                kind: 'task',
                                id: '',
                                battle: branch.battle.id,
                                gap: gap.id,
                              })
                            }
                          >
                            转成任务
                          </button>
                        ) : (
                          <span className="muted">待转成任务</span>
                        )}
                      </td>
                      <td data-label="负责人">
                        {task ? (
                          <strong className="person-name">
                            <OrText value={task.task.pm} placeholder="待定" />
                          </strong>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td data-label="交付">
                        {task ? formatDate(task.task.due) : <span className="muted">—</span>}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="empty-state">
                      {query.trim() || battleFilter
                        ? '没有符合条件的协同与保障事项。'
                        : '暂无协同与保障事项。'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
