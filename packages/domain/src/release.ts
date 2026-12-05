import type { CampaignModel, CampaignSnapshot, ReleaseState } from './types';
import { clone, isoToday } from './utils';
import { flatten, pruneOrphanMeta } from './tree';

const DIFF_FIELDS = {
  goal: [
    ['title', '名称'],
    ['baseline', '基线'],
    ['target', '目标值'],
    ['unit', '单位'],
    ['deadline', '期限'],
    ['dataOwner', '出数人'],
  ] as const,
  battle: [
    ['title', '名称'],
    ['description', '写法'],
    ['goalId', '所属 G'],
    ['owner', '负责人'],
    ['measure', '效果指标'],
    ['threshold', '现状 → 目标'],
    ['process', '过程指标'],
  ] as const,
  task: [
    ['title', '名称'],
    ['pm', '负责人'],
    ['due', '交付时间'],
    ['deliverable', '交付物'],
    ['acceptance', '验收标准'],
    ['acceptor', '验收人'],
  ] as const,
};

const DIFF_LABEL = { goal: 'G', battle: 'S', task: 'T' } as const;

const CAMPAIGN_FIELDS = [
  ['title', '战役名称'],
  ['purpose', '战役目的'],
  ['scope', '是什么'],
  ['exclude', '不是什么'],
  ['success', '成功时的样子'],
  ['owner', '主帅'],
  ['deadline', '截止日期'],
] as const;

export function snapshotOf(model: CampaignSnapshot): CampaignSnapshot {
  return clone({
    campaign: model.campaign,
    goals: model.goals,
    battles: model.battles,
  });
}

export function ensureRelease(model: CampaignModel): ReleaseState {
  if (!model.release || typeof model.release !== 'object') {
    model.release = { status: 'draft', version: 0, date: '', history: [], snapshot: null };
  }
  if (!Array.isArray(model.release.history)) model.release.history = [];
  if (!model.execution || typeof model.execution !== 'object') {
    model.execution = { reviewDate: '', goals: {}, measures: {}, tasks: {} };
  }
  if (!model.execution.goals) model.execution.goals = {};
  if (!model.execution.measures) model.execution.measures = {};
  if (!model.execution.tasks) model.execution.tasks = {};
  return model.release;
}

export function releaseChanges(before: CampaignSnapshot, after: CampaignSnapshot): string[] {
  const list: string[] = [];
  const campaignChanged = CAMPAIGN_FIELDS.filter(
    ([key]) => (before.campaign[key] || '') !== (after.campaign[key] || ''),
  ).map(([, label]) => label);
  if (campaignChanged.length) list.push(`修改战役总览（${campaignChanged.join('、')}）`);

  const a = flatten(before);
  const b = flatten(after);
  for (const kind of ['goal', 'battle', 'task'] as const) {
    for (const [itemId, item] of b[kind]) {
      const old = a[kind].get(itemId);
      if (!old) {
        list.push(`新增 ${DIFF_LABEL[kind]}：${item.title || '未命名'}`);
        continue;
      }
      const changed = DIFF_FIELDS[kind]
        .filter(([key]) => ((old as unknown as Record<string, string>)[key] || '') !== ((item as unknown as Record<string, string>)[key] || ''))
        .map(([, label]) => label);
      if (changed.length) {
        list.push(`修改 ${DIFF_LABEL[kind]}：${item.title || old.title}（${changed.join('、')}）`);
      }
    }
    for (const [itemId, item] of a[kind]) {
      if (!b[kind].has(itemId)) list.push(`删除 ${DIFF_LABEL[kind]}：${item.title || '未命名'}`);
    }
  }
  return list;
}

export function changedIds(before: CampaignSnapshot, after: CampaignSnapshot): string[] {
  const a = flatten(before);
  const b = flatten(after);
  const ids = new Set<string>();
  for (const kind of ['goal', 'battle', 'task'] as const) {
    for (const [itemId, item] of b[kind]) {
      const old = a[kind].get(itemId);
      if (
        !old ||
        DIFF_FIELDS[kind].some(
          ([key]) =>
            ((old as unknown as Record<string, string>)[key] || '') !==
            ((item as unknown as Record<string, string>)[key] || ''),
        )
      ) {
        ids.add(itemId);
      }
    }
    for (const itemId of a[kind].keys()) {
      if (!b[kind].has(itemId)) ids.add(itemId);
    }
  }
  return [...ids];
}

export function finalizeRelease(model: CampaignModel, note: string, today = isoToday()): CampaignModel {
  const next = clone(model);
  const r = ensureRelease(next);
  const before = r.snapshot;
  const currentSnap = snapshotOf(next);
  const changes = before ? releaseChanges(before, currentSnap) : [];
  r.version += 1;
  r.status = 'final';
  r.date = today;
  r.snapshot = currentSnap;
  r.history.push({
    version: r.version,
    date: r.date,
    note,
    changes,
    ids: before ? changedIds(before, currentSnap) : [],
  });
  pruneOrphanMeta(next);
  return next;
}

export function startRevision(model: CampaignModel): CampaignModel {
  const next = clone(model);
  const r = ensureRelease(next);
  r.status = 'revising';
  return next;
}

export function discardRevision(model: CampaignModel): CampaignModel {
  const next = clone(model);
  const r = ensureRelease(next);
  if (!r.snapshot) return next;
  const snap = clone(r.snapshot);
  next.campaign = snap.campaign;
  next.goals = snap.goals;
  next.battles = snap.battles;
  r.status = 'final';
  return next;
}
