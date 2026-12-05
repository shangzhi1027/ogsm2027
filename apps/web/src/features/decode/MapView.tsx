import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  battlesOfGoal,
  formatDate,
  goalCode,
  goalComparison,
  HANDOFF_STATUS,
  handoffTarget,
  indexTree,
  levelName,
  measureValue,
  openCountById,
  scopeId,
  shortName,
  supportingGoal,
  taskPeople,
  unassignedBattles,
} from '@ogsmt/domain';
import type { Battle, Goal, Handoff, Task } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { Chip, NodeTag, OrText } from '../../components/ui';

interface MapNodeData {
  id: string;
  kind: 'campaign' | 'goal' | 'battle' | 'task' | 'org';
  tag: string;
  title: string;
  target: string;
  openKey: string;
  pending?: boolean;
  peopleNames: string[];
  searchText: string;
  task?: Task;
  battle?: Battle;
  goal?: Goal;
  handoff?: Handoff;
  handoffLayer?: number;
  children: MapNodeData[];
}

const MAP_DEPTHS = [
  ['s', '到策略 S', '只展开到策略'],
  ['t', '到关键任务 T', '展开到第一层关键任务'],
  ['all', '全部', '全部展开，含子任务与下级承接'],
] as const;

export function MapView() {
  const store = useCampaignStore((s) => s.store);
  const outlineTarget = useCampaignStore((s) => s.outlineTarget);
  const selectNode = useCampaignStore((s) => s.selectNode);
  const openDrawer = useCampaignStore((s) => s.openDrawer);
  const data = store.campaigns[store.active];

  const tree = useMemo(() => indexTree(data), [data]);
  const counts = useMemo(() => openCountById(data, tree), [data, tree]);
  const treeRef = useRef<HTMLUListElement>(null);

  const [depth, setDepth] = useState<'s' | 't' | 'all'>('t');
  const [compact, setCompact] = useState(true);
  const [person, setPerson] = useState('');
  const [query, setQuery] = useState('');
  const [zoom, setZoom] = useState(0.9);
  const [full, setFull] = useState(false);
  const [toggled, setToggled] = useState<Set<string>>(new Set());

  const zoomMax = full ? 2 : 1;
  const zoomMin = 0.5;

  useEffect(() => {
    document.documentElement.classList.toggle('map-full', full);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && full) setFull(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.documentElement.classList.remove('map-full');
    };
  }, [full]);

  useEffect(() => {
    const onAfterPrint = () => document.body.classList.remove('print-map');
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, []);

  // 按 shortName 统计并排序人员（与原 HTML 一致）
  const peopleOptions = useMemo(() => {
    const map = new Map<string, number>();
    const bump = (name?: string) => {
      const key = shortName(name);
      if (key) map.set(key, (map.get(key) || 0) + 1);
    };
    bump(data.campaign.owner);
    for (const { battle } of tree.battle.values()) bump(battle.owner);
    for (const { handoff } of tree.handoff.values()) bump(handoff.owner);
    for (const { task } of tree.task.values()) {
      taskPeople(task).forEach((row) => row.names.forEach(bump));
    }
    return Array.from(map.keys()).sort((a, b) => (map.get(b) || 0) - (map.get(a) || 0) || a.localeCompare(b, 'zh-CN'));
  }, [data, tree]);

  const involves = (names: string[], targetPerson: string) =>
    names.some((name) => shortName(name) === targetPerson);

  const personSummaryText = useMemo(() => {
    if (!person) return '';
    const roles: Record<string, number> = { 负责: 0, 验收: 0, 干系: 0, 协同: 0, 资源: 0 };
    for (const { task } of tree.task.values()) {
      taskPeople(task).forEach(({ role, names }) => {
        if (involves(names, person) && role in roles) roles[role] += 1;
      });
    }
    const strategies = Array.from(tree.battle.values()).filter(({ battle }) =>
      involves([battle.owner], person),
    ).length;
    const parts = Object.entries(roles)
      .filter(([, n]) => n > 0)
      .map(([role, n]) => `${role} ${n} 项`);
    if (strategies) parts.unshift(`策略负责人 ${strategies} 条`);
    return parts.join(' · ') || '没有出现在任务里';
  }, [person, tree]);

  const buildTaskNode = (task: Task): MapNodeData => {
    const entry = tree.task.get(task.id)!;
    const names = taskPeople(task).flatMap((r) => r.names);
    return {
      id: task.id,
      kind: 'task',
      tag: entry.code,
      title: task.title,
      target: task.id,
      openKey: task.id,
      peopleNames: names,
      searchText: [entry.code, task.title, task.deliverable, ...names].join(' '),
      task,
      children: (task.subtasks || []).map(buildTaskNode),
    };
  };

  const buildOrgNode = (handoff: Handoff): MapNodeData => {
    const entry = tree.handoff.get(handoff.id)!;
    const loose = unassignedBattles(data, handoff);
    return {
      id: handoff.id,
      kind: 'org',
      tag: '下级',
      title: handoff.team,
      target: handoffTarget(handoff),
      openKey: handoff.id,
      pending: handoff.status !== 'confirmed',
      peopleNames: [handoff.owner].filter(Boolean),
      searchText: [handoff.team, handoff.owner, handoff.objective].join(' '),
      handoff,
      handoffLayer: entry.branch.layer + 1,
      children: [...handoff.goals.map(buildGoalNode), ...loose.map(buildBattleNode)],
    };
  };

  const buildBattleNode = (battle: Battle): MapNodeData => {
    const branch = tree.battle.get(battle.id)!;
    return {
      id: battle.id,
      kind: 'battle',
      tag: branch.code,
      title: battle.title,
      target: battle.id,
      openKey: battle.id,
      peopleNames: [battle.owner].filter(Boolean),
      searchText: [branch.code, battle.title, battle.owner, battle.measure].join(' '),
      battle,
      children: [...(battle.tasks || []).map(buildTaskNode), ...(battle.handoffs || []).map(buildOrgNode)],
    };
  };

  const buildGoalNode = (goal: Goal): MapNodeData => ({
    id: goal.id,
    kind: 'goal',
    tag: goalCode(goal.id, data, tree),
    title: goal.title,
    target: goal.id,
    openKey: goal.id,
    peopleNames: [],
    searchText: [goalCode(goal.id, data, tree), goal.title, goal.dataOwner].join(' '),
    goal,
    children: battlesOfGoal(goal.id, data, tree).map(buildBattleNode),
  });

  const mapFocus = useMemo((): { kind: 'campaign' | 'goal' | 'battle' | 'task' | 'handoff'; id: string } => {
    if (tree.battle.has(outlineTarget)) return { kind: 'battle', id: outlineTarget };
    if (tree.task.has(outlineTarget)) return { kind: 'task', id: outlineTarget };
    if (tree.goal.has(outlineTarget)) return { kind: 'goal', id: outlineTarget };
    const transfer =
      tree.handoff.get(outlineTarget) ||
      Array.from(tree.handoff.values()).find(({ handoff }) => scopeId(handoff) === outlineTarget);
    if (transfer) return { kind: 'handoff', id: transfer.handoff.id };
    return { kind: 'campaign', id: 'brief' };
  }, [tree, outlineTarget]);

  const rootNode: MapNodeData = useMemo(() => {
    if (mapFocus.kind === 'battle') return buildBattleNode(tree.battle.get(mapFocus.id)!.battle);
    if (mapFocus.kind === 'task') return buildTaskNode(tree.task.get(mapFocus.id)!.task);
    if (mapFocus.kind === 'goal') return buildGoalNode(tree.goal.get(mapFocus.id)!.goal);
    if (mapFocus.kind === 'handoff') return buildOrgNode(tree.handoff.get(mapFocus.id)!.handoff);

    const loose = unassignedBattles(data);
    return {
      id: 'brief',
      kind: 'campaign',
      tag: 'O',
      title: data.campaign.title || '战役名称待填写',
      target: 'brief',
      openKey: 'campaign',
      peopleNames: [data.campaign.owner].filter(Boolean),
      searchText: [data.campaign.title, data.campaign.owner].join(' '),
      children: [...data.goals.map(buildGoalNode), ...loose.map(buildBattleNode)],
    };
  }, [data, tree, mapFocus]);

  // 完整多级面包屑路径
  const crumbs = useMemo(() => {
    const buildCrumbs = (
      kind: 'campaign' | 'goal' | 'battle' | 'task' | 'handoff',
      id: string,
    ): Array<{ target: string; label: string }> => {
      const top = { target: 'brief', label: `O ${data.campaign.title || '战役'}` };
      if (kind === 'campaign') return [top];
      if (kind === 'goal') {
        const entry = tree.goal.get(id)!;
        const head = entry.handoff ? buildCrumbs('handoff', entry.handoff.handoff.id) : [top];
        return [...head, { target: id, label: `${entry.code} ${entry.goal.title}` }];
      }
      if (kind === 'battle') {
        const branch = tree.battle.get(id)!;
        const head = branch.source ? buildCrumbs('handoff', branch.source.handoff.id) : [top];
        const goal = supportingGoal(branch, data, tree);
        return [
          ...head,
          ...(goal ? [{ target: goal.id, label: `${goal.code} ${goal.title}` }] : []),
          { target: id, label: `${branch.code} ${branch.battle.title}` },
        ];
      }
      if (kind === 'handoff') {
        const entry = tree.handoff.get(id)!;
        return [...buildCrumbs('battle', entry.branch.battle.id), { target: id, label: `下级 ${entry.handoff.team}` }];
      }
      const entry = tree.task.get(id)!;
      const parents: Array<{ target: string; label: string }> = [];
      for (let p = entry.parent; p; p = p.parent) {
        parents.unshift({ target: p.task.id, label: `${p.code} ${p.task.title}` });
      }
      return [
        ...buildCrumbs('battle', entry.branch.battle.id),
        ...parents,
        { target: id, label: `${entry.code} ${entry.task.title}` },
      ];
    };
    return mapFocus.kind === 'campaign' ? [] : buildCrumbs(mapFocus.kind, mapFocus.id);
  }, [data, tree, mapFocus]);

  const queryMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return 0;
    let total = 0;
    const visit = (node: MapNodeData) => {
      if (node.searchText.toLowerCase().includes(q)) total += 1;
      node.children.forEach(visit);
    };
    visit(rootNode);
    return total;
  }, [query, rootNode]);

  const isNodeOpen = (node: MapNodeData, isRoot: boolean): boolean => {
    if (isRoot) return true;
    if (person || query.trim()) return true;
    const byDefault =
      node.kind === 'campaign' ||
      node.kind === 'goal' ||
      (node.kind === 'battle' && depth !== 's') ||
      ((node.kind === 'task' || node.kind === 'org') && depth === 'all');
    return toggled.has(node.id) ? !byDefault : byDefault;
  };

  const nodeHit = (node: MapNodeData, isRoot: boolean): boolean | null => {
    if (isRoot) return null;
    const q = query.trim().toLowerCase();
    if (!person && !q) return null;
    if (person && !q && (node.kind === 'campaign' || node.kind === 'goal')) return null;
    const byPerson = person ? involves(node.peopleNames, person) : true;
    const byQuery = q ? node.searchText.toLowerCase().includes(q) : true;
    return byPerson && byQuery;
  };

  const handlePrintMap = () => {
    const sheet = treeRef.current;
    if (sheet) {
      const natural = sheet.scrollWidth / zoom;
      sheet.style.setProperty('--print-zoom', String(Math.min(1, 1040 / natural)));
    }
    document.body.classList.add('print-map');
    window.print();
  };

  const renderNodeBody = (node: MapNodeData) => {
    if (node.kind === 'campaign') {
      return (
        <>
          <div className="m-head">
            <NodeTag text="O" />
            <button
              type="button"
              className="button m-title map-drill"
              onClick={() => selectNode('brief', false)}
            >
              {node.title}
            </button>
          </div>
          <p className="m-line">
            主帅 <OrText value={shortName(data.campaign.owner)} placeholder="待定" /> · 截止{' '}
            {formatDate(data.campaign.deadline)}
          </p>
        </>
      );
    }

    if (node.kind === 'goal' && node.goal) {
      return (
        <>
          <div className="m-head">
            <NodeTag text={node.tag} />
            <button
              type="button"
              className="button m-title map-drill"
              onClick={() => {
                setDepth('all');
                setToggled(new Set());
                selectNode(node.target, false);
              }}
            >
              {node.title || '待命名'}
            </button>
          </div>
          <p className="m-value">{goalComparison(node.goal)}</p>
          <p className="m-line">
            期限 {formatDate(node.goal.deadline)} · 出数{' '}
            <OrText value={shortName(node.goal.dataOwner)} placeholder="待定" />
          </p>
        </>
      );
    }

    if (node.kind === 'battle' && node.battle) {
      return (
        <>
          <div className="m-head">
            <NodeTag text={node.tag} />
            <button
              type="button"
              className="button m-title map-drill"
              onClick={() => {
                setDepth('all');
                setToggled(new Set());
                selectNode(node.target, false);
              }}
            >
              {node.title || '待命名'}
            </button>
          </div>
          <p className="m-line">
            <span className="m-label">M</span> <OrText value={measureValue(node.battle)} placeholder="待补" />
          </p>
          <p className="m-line">
            <span className="m-label">负责</span>{' '}
            <OrText value={shortName(node.battle.owner)} placeholder="待定" />
          </p>
        </>
      );
    }

    if (node.kind === 'org' && node.handoff) {
      const h = node.handoff;
      const tone = h.status === 'confirmed' ? 'green' : h.status === 'draft' ? 'neutral' : 'amber';
      return (
        <>
          <div className="m-head">
            <span className="node-tag">下级</span>
            <button
              type="button"
              className="button m-title map-drill"
              onClick={() => {
                setDepth('all');
                setToggled(new Set());
                selectNode(h.id, false);
              }}
            >
              {h.team || '待命名'}
            </button>
          </div>
          <p className="m-line">
            <Chip text={HANDOFF_STATUS[h.status]} tone={tone} /> {levelName(node.handoffLayer || 2)} · 承接人{' '}
            {shortName(h.owner) || '待定'}
          </p>
          <p className="m-line">
            <NodeTag text="O" /> <OrText value={h.objective} placeholder="本层 O 待编制" />
          </p>
        </>
      );
    }

    if (node.kind === 'task' && node.task) {
      const task = node.task;
      const entry = tree.task.get(task.id)!;
      const rows = taskPeople(task);
      const others = rows
        .filter((r) => r.role !== '负责' && r.role !== '验收')
        .reduce((sum, r) => sum + r.names.length, 0);
      const isCompact = compact && !person;
      return (
        <>
          <div className="m-head">
            <NodeTag text={node.tag} />
            <button
              type="button"
              className="button m-title"
              onClick={() => openDrawer({ type: 'read-task', id: task.id, battle: entry.branch.battle.id })}
            >
              {task.title || '待命名'}
            </button>
          </div>
          {isCompact ? (
            <p className="m-line m-compact">
              <span>
                交付 {task.due ? formatDate(task.due) : <span className="m-missing">待定</span>}
              </span>
              <span>
                负责 {task.pm ? shortName(task.pm) : <span className="m-missing">待定</span>}
              </span>
              <span>
                验收 {task.acceptor ? shortName(task.acceptor) : <span className="m-missing">待定</span>}
              </span>
              {others > 0 && <span className="muted">另 {others} 人</span>}
            </p>
          ) : (
            <>
              <p className="m-line">
                <OrText value={task.deliverable} placeholder="交付物待明确" />
              </p>
              <dl className="m-people">
                <div>
                  <dt>交付</dt>
                  <dd>{task.due ? formatDate(task.due) : <span className="m-missing">待定</span>}</dd>
                </div>
                {rows.map((row) => (
                  <div key={row.role}>
                    <dt>{row.role}</dt>
                    <dd>
                      {row.names.map((name, i) => (
                        <span
                          className="m-person"
                          key={i}
                          title={name}
                          data-me={person && shortName(name) === person ? '' : undefined}
                        >
                          {shortName(name)}
                        </span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </>
      );
    }

    return null;
  };

  const renderNode = (node: MapNodeData, isRoot = false): React.ReactNode => {
    const missing = counts.get(node.openKey) || 0;
    const hasKids = node.children.length > 0;
    const expanded = hasKids && isNodeOpen(node, isRoot);
    const hit = nodeHit(node, isRoot);
    const state = node.kind === 'org' && node.pending ? 'pending' : missing ? 'open' : 'ok';

    return (
      <li className="m-item" key={node.id}>
        <div
          className="m-node"
          data-kind={node.kind}
          data-state={state}
          data-hit={hit === null ? undefined : String(hit)}
        >
          {renderNodeBody(node)}
          {(missing > 0 || (hasKids && !isRoot)) && (
            <div className="m-foot">
              {missing > 0 && <span className="m-badge">待补 {missing}</span>}
              {hasKids && !isRoot && (
                <button
                  type="button"
                  className="m-toggle"
                  aria-expanded={expanded}
                  onClick={() => {
                    if (person) {
                      setPerson('');
                      setToggled(new Set());
                    }
                    setToggled((prev) => {
                      const next = new Set(prev);
                      if (next.has(node.id)) next.delete(node.id);
                      else next.add(node.id);
                      return next;
                    });
                  }}
                >
                  {expanded ? '收起' : `展开 ${node.children.length}`}
                </button>
              )}
            </div>
          )}
        </div>
        {expanded && (
          <ul className="m-kids" role="list">
            {node.children.map((child) => renderNode(child, false))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <section className="map-view" aria-label="战役全景图">
      {full && (
        <div className="map-full-bar" role="toolbar" aria-label="全屏投屏">
          <strong className="map-full-title">{data.campaign.title || '战役全景图'}</strong>
          <span className="map-full-zoom">
            <button
              type="button"
              className={`button quiet small${zoom <= zoomMin ? ' is-disabled' : ''}`}
              onClick={() => setZoom((z) => Math.max(zoomMin, Math.round((z - 0.1) * 10) / 10))}
            >
              −
            </button>
            <span className="map-zoom">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className={`button quiet small${zoom >= zoomMax ? ' is-disabled' : ''}`}
              onClick={() => setZoom((z) => Math.min(zoomMax, Math.round((z + 0.1) * 10) / 10))}
            >
              ＋
            </button>
          </span>
          <button
            type="button"
            className="button small map-full-close"
            onClick={() => {
              setFull(false);
              setZoom((z) => Math.min(1, z));
            }}
          >
            关闭全屏
          </button>
          <span className="map-full-key">或按 Esc</span>
        </div>
      )}

      <div className="map-tools">
        <div className="map-tools-main">
          <div className="map-tool" role="group" aria-label="展开层级">
            <span>展开</span>
            {MAP_DEPTHS.map(([val, label, hint]) => (
              <button
                key={val}
                type="button"
                title={hint}
                className={`button small ${depth === val && !person && !query.trim() ? 'primary' : 'quiet'}`}
                onClick={() => {
                  setDepth(val);
                  setPerson('');
                  setQuery('');
                  setToggled(new Set());
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="map-tool" title="按人查看：高亮这个人相关的卡片">
            <span>人员</span>
            <select
              id="map-person"
              value={person}
              onChange={(e) => {
                setPerson(e.target.value);
                setToggled(new Set());
              }}
            >
              <option value="">全部人员</option>
              {peopleOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>

          <label className="map-tool" title="定位：高亮匹配的卡片并展开所在分支">
            <span>定位</span>
            <input
              id="map-search"
              type="search"
              placeholder="任务或人名"
              value={query}
              autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>

          <div className="map-tool" role="group" aria-label="任务卡片" title="任务卡片显示精简还是完整信息">
            <span>卡片</span>
            <button
              type="button"
              className={`button small ${compact ? 'primary' : 'quiet'}`}
              onClick={() => setCompact(true)}
            >
              精简
            </button>
            <button
              type="button"
              className={`button small ${!compact ? 'primary' : 'quiet'}`}
              onClick={() => setCompact(false)}
            >
              完整
            </button>
          </div>
        </div>

        <div className="map-tools-end">
          <div className="map-tool map-zoom-tool" role="group" aria-label="缩放">
            <button
              type="button"
              className={`button quiet small${zoom <= zoomMin ? ' is-disabled' : ''}`}
              onClick={() => setZoom((z) => Math.max(zoomMin, Math.round((z - 0.1) * 10) / 10))}
            >
              −
            </button>
            <span className="map-zoom">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className={`button quiet small${zoom >= zoomMax ? ' is-disabled' : ''}`}
              onClick={() => setZoom((z) => Math.min(zoomMax, Math.round((z + 0.1) * 10) / 10))}
            >
              ＋
            </button>
          </div>
          <button
            type="button"
            className="button quiet small map-print"
            title="打印或存为 PDF"
            onClick={handlePrintMap}
          >
            打印
          </button>
          <button
            type="button"
            className="button small present-button"
            onClick={() => setFull(true)}
          >
            投屏
          </button>
        </div>
      </div>

      {query.trim() && (
        <p className="map-person-note">
          {queryMatches
            ? `定位「${query.trim()}」：找到 ${queryMatches} 张卡片，已高亮并展开所在分支。`
            : `定位「${query.trim()}」：没有找到匹配的卡片。`}
        </p>
      )}
      {person && (
        <p className="map-person-note">
          <strong>{person}</strong>　{personSummaryText}。相关的卡片已高亮，其余变淡。
        </p>
      )}

      <div className="map-legend" aria-hidden="true">
        <span data-state="ok">信息齐全</span>
        <span data-state="open">有待补</span>
        <span data-state="pending">下级承接未确认</span>
      </div>

      {crumbs.length > 0 && (
        <nav className="map-crumbs" aria-label="全景图层级">
          <span className="map-crumbs-label">正在看</span>
          {crumbs.map((crumb, idx) =>
            idx === crumbs.length - 1 ? (
              <strong key={crumb.target} aria-current="location">
                {crumb.label}
              </strong>
            ) : (
              <React.Fragment key={crumb.target}>
                <button
                  type="button"
                  className="button map-drill map-crumb"
                  onClick={() => selectNode(crumb.target, false)}
                >
                  {crumb.label}
                </button>
                <span className="map-crumb-sep" aria-hidden="true">
                  ›
                </span>
              </React.Fragment>
            ),
          )}
          <span className="map-crumbs-end">
            <button
              type="button"
              className="button map-drill quiet small"
              onClick={() => selectNode('brief', false)}
            >
              看整个战役
            </button>
            <button
              type="button"
              className="button outline-jump quiet small"
              onClick={() => selectNode(outlineTarget, true)}
            >
              在工作区编辑
            </button>
          </span>
        </nav>
      )}

      <div className="map-canvas">
        <ul className="m-tree" ref={treeRef} role="list" style={{ zoom }}>
          {renderNode(rootNode, true)}
        </ul>
      </div>
    </section>
  );
}
