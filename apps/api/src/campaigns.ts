import type { DatabaseSync } from 'node:sqlite';
import type {
  AuthUser,
  CampaignModel,
  CampaignOrderAction,
  CampaignOrderEntry,
  DeletedCampaignSummary,
  ReleaseStatus,
} from '@ogsmt/domain';
import {
  allPeople,
  applyCampaignOrder,
  authorizeCampaignUpdate,
  blankCampaign,
  canManageCampaignOrder,
  canCreateCampaign,
  canDeleteCampaign,
  canImportBackup,
  canRestoreCampaign,
  canViewTrash,
  clone,
  ensureKnowledge,
  ensureRelease,
  findSelfAcceptedTasks,
  indexTree,
  isModel,
  makeId,
  normalizeStoredModel,
  parseDefaultBackup,
  pruneOrphanMeta,
  STORE_VERSION,
} from '@ogsmt/domain';
import { appendAuditLog } from './audit';

interface CampaignRow {
  id: string;
  sort_order: number;
  pinned: number;
  title: string;
  owner_name: string;
  release_status: string;
  release_version: number;
  revision_no: number;
  payload_json: string;
  is_deleted: number;
  updated_by: string;
  updated_at: string;
}

function hydrateRow(row: CampaignRow): CampaignModel {
  const model = JSON.parse(row.payload_json) as CampaignModel;
  ensureRelease(model);
  ensureKnowledge(model);
  model.id = row.id;
  model.pinned = row.pinned === 1;
  model.revisionNo = row.revision_no;
  model.updatedAt = row.updated_at;
  model.updatedBy = model.updatedBy || row.updated_by;
  return model;
}

function payloadWithoutOrderMetadata(model: CampaignModel): string {
  const persisted = clone(model);
  delete persisted.pinned;
  return JSON.stringify(persisted);
}

export function listCampaigns(db: DatabaseSync): CampaignModel[] {
  const rows = db
    .prepare(
      `SELECT id, sort_order, pinned, title, owner_name, release_status, release_version,
              revision_no, payload_json, is_deleted, updated_by, updated_at
       FROM campaigns
       WHERE is_deleted = 0
       ORDER BY pinned DESC, sort_order ASC, created_at ASC, id ASC`,
    )
    .all() as unknown as CampaignRow[];
  return rows.map(hydrateRow);
}

export function listDeletedCampaigns(
  db: DatabaseSync,
  actor: AuthUser,
): { ok: true; campaigns: DeletedCampaignSummary[] } | { ok: false; status: number; message: string } {
  if (!canViewTrash(actor)) {
    return { ok: false, status: 403, message: '仅管理员或战略 BP 可查看回收站' };
  }
  const rows = db
    .prepare(
      `SELECT c.id, c.title, c.owner_name, c.release_status, c.release_version,
              COALESCE(u.name, c.updated_by) AS updated_by_name, c.updated_at
       FROM campaigns c
       LEFT JOIN users u ON u.id = c.updated_by
       WHERE c.is_deleted = 1
       ORDER BY c.updated_at DESC`,
    )
    .all() as Array<{
      id: string;
      title: string;
      owner_name: string;
      release_status: ReleaseStatus;
      release_version: number;
      updated_by_name: string;
      updated_at: string;
    }>;

  return {
    ok: true,
    campaigns: rows.map((r) => ({
      id: r.id,
      title: r.title,
      ownerName: r.owner_name,
      releaseStatus: r.release_status || 'draft',
      releaseVersion: r.release_version || 0,
      updatedBy: r.updated_by_name,
      deletedAt: r.updated_at,
    })),
  };
}

export function getCampaignById(db: DatabaseSync, id: string): CampaignModel | null {
  const row = db
    .prepare(
      `SELECT id, sort_order, pinned, title, owner_name, release_status, release_version,
              revision_no, payload_json, is_deleted, updated_by, updated_at
       FROM campaigns
       WHERE id = ? AND is_deleted = 0`,
    )
    .get(id) as unknown as CampaignRow | undefined;
  return row ? hydrateRow(row) : null;
}

export function createCampaign(
  db: DatabaseSync,
  actor: AuthUser,
  input?: { title?: string; campaign?: unknown },
): { campaign: CampaignModel } | { error: string; status: number } {
  if (!canCreateCampaign(actor)) {
    return { error: '当前角色为执行成员，无权创建新战役', status: 403 };
  }

  let model: CampaignModel;
  if (input?.campaign) {
    const normalized = normalizeStoredModel(input.campaign);
    if (!isModel(normalized)) {
      return { error: '战役数据结构不合法', status: 400 };
    }
    model = clone(normalized);
  } else {
    model = blankCampaign((input?.title || '新的战役目的').trim());
    model.campaign.owner = actor.name;
  }

  const violations = findSelfAcceptedTasks(model);
  if (violations.length) {
    return {
      error: `任务「${violations[0].title}」的验收人不能与负责人相同（${violations[0].pm}）`,
      status: 400,
    };
  }

  ensureRelease(model);
  ensureKnowledge(model);
  const id = makeId('campaign');
  const now = new Date().toISOString();
  const maxOrder = (
    db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM campaigns').get() as { m: number }
  ).m;

  model.id = id;
  model.pinned = false;
  model.revisionNo = 1;
  model.updatedAt = now;
  model.updatedBy = actor.name;

  db.prepare(
    `INSERT INTO campaigns (
      id, sort_order, pinned, title, owner_name, release_status, release_version,
      revision_no, schema_version, payload_json, is_deleted,
      created_by, created_at, updated_by, updated_at
    ) VALUES (?, ?, 0, ?, ?, ?, ?, 1, ?, ?, 0, ?, ?, ?, ?)`,
  ).run(
    id,
    maxOrder + 1,
    model.campaign.title || '未命名战役',
    model.campaign.owner || '',
    model.release?.status || 'draft',
    model.release?.version || 0,
    STORE_VERSION,
    payloadWithoutOrderMetadata(model),
    actor.id,
    now,
    actor.id,
    now,
  );

  appendAuditLog(db, {
    campaignId: id,
    actor,
    action: 'CAMPAIGN_CREATED',
    summary: `创建战役「${model.campaign.title || '未命名战役'}」`,
    revisionNo: 1,
  });

  return { campaign: model };
}

export type UpdateCampaignResult =
  | { ok: true; campaign: CampaignModel }
  | { ok: false; status: number; code: string; message: string; latest?: CampaignModel };

export function updateCampaign(
  db: DatabaseSync,
  actor: AuthUser,
  id: string,
  input: {
    campaign: unknown;
    expectedRevision?: number;
    action?: string;
    summary?: string;
  },
): UpdateCampaignResult {
  const row = db
    .prepare(
      `SELECT id, sort_order, pinned, title, owner_name, release_status, release_version,
              revision_no, payload_json, is_deleted, updated_by, updated_at
       FROM campaigns
       WHERE id = ? AND is_deleted = 0`,
    )
    .get(id) as unknown as CampaignRow | undefined;

  if (!row) {
    return { ok: false, status: 404, code: 'CAMPAIGN_NOT_FOUND', message: '战役不存在或已删除' };
  }

  const existing = hydrateRow(row);

  if (
    typeof input.expectedRevision === 'number' &&
    input.expectedRevision !== row.revision_no
  ) {
    return {
      ok: false,
      status: 409,
      code: 'REVISION_CONFLICT',
      message: `内容已被他人更新至版本 r${row.revision_no}（你当前基于 r${input.expectedRevision}），请先刷新最新版本后再保存`,
      latest: existing,
    };
  }

  const normalized = normalizeStoredModel(input.campaign);
  if (!isModel(normalized)) {
    return { ok: false, status: 400, code: 'INVALID_CAMPAIGN', message: '战役数据结构校验失败' };
  }

  const model = clone(normalized);
  ensureRelease(model);
  ensureKnowledge(model);
  pruneOrphanMeta(model);

  const authz = authorizeCampaignUpdate(actor, existing, model);
  if (!authz.ok) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      message: authz.message,
    };
  }

  const nextRevision = row.revision_no + 1;
  const now = new Date().toISOString();
  model.id = id;
  model.pinned = existing.pinned === true;
  model.revisionNo = nextRevision;
  model.updatedAt = now;
  model.updatedBy = actor.name;

  const result = db
    .prepare(
      `UPDATE campaigns
       SET title = ?, owner_name = ?, release_status = ?, release_version = ?,
           revision_no = ?, payload_json = ?, updated_by = ?, updated_at = ?
       WHERE id = ? AND revision_no = ? AND is_deleted = 0`,
    )
    .run(
      model.campaign.title || '未命名战役',
      model.campaign.owner || '',
      model.release?.status || 'draft',
      model.release?.version || 0,
      nextRevision,
      payloadWithoutOrderMetadata(model),
      actor.id,
      now,
      id,
      row.revision_no,
    );

  if (result.changes === 0) {
    const latest = getCampaignById(db, id) || undefined;
    return {
      ok: false,
      status: 409,
      code: 'REVISION_CONFLICT',
      message: '并发写入冲突，请刷新最新版本后重试',
      latest,
    };
  }

  appendAuditLog(db, {
    campaignId: id,
    actor,
    action: input.action || 'CAMPAIGN_UPDATED',
    summary: input.summary || `更新战役「${model.campaign.title || '未命名战役'}」`,
    revisionNo: nextRevision,
  });

  return { ok: true, campaign: model };
}

export type CampaignOrderResult =
  | { ok: true; order: CampaignOrderEntry[]; changed: boolean }
  | { ok: false; status: number; code: string; message: string };

function parseCampaignOrderAction(input: unknown): CampaignOrderAction | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const value = input as Record<string, unknown>;
  if (
    value.action === 'move' &&
    typeof value.campaignId === 'string' &&
    value.campaignId.length > 0 &&
    typeof value.targetId === 'string' &&
    value.targetId.length > 0 &&
    (value.position === 'before' || value.position === 'after')
  ) {
    return {
      action: 'move',
      campaignId: value.campaignId,
      targetId: value.targetId,
      position: value.position,
    };
  }
  if (
    value.action === 'pin' &&
    typeof value.campaignId === 'string' &&
    value.campaignId.length > 0 &&
    typeof value.pinned === 'boolean'
  ) {
    return { action: 'pin', campaignId: value.campaignId, pinned: value.pinned };
  }
  return null;
}

export function reorderCampaigns(
  db: DatabaseSync,
  actor: AuthUser,
  input: unknown,
): CampaignOrderResult {
  if (!canManageCampaignOrder(actor)) {
    return { ok: false, status: 403, code: 'FORBIDDEN', message: '仅管理员或战略 BP 可以调整战役顺序' };
  }

  const action = parseCampaignOrderAction(input);
  if (!action) {
    return { ok: false, status: 400, code: 'INVALID_ORDER', message: '战役顺序操作格式不合法' };
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const rows = db
      .prepare(
        `SELECT id, pinned, title
         FROM campaigns
         WHERE is_deleted = 0
         ORDER BY pinned DESC, sort_order ASC, created_at ASC, id ASC`,
      )
      .all() as unknown as Array<{ id: string; pinned: number; title: string }>;
    const entries: CampaignOrderEntry[] = rows.map((row) => ({ id: row.id, pinned: row.pinned === 1 }));
    const order = applyCampaignOrder(entries, action);
    if (!order) {
      db.exec('ROLLBACK');
      return {
        ok: false,
        status: 400,
        code: 'INVALID_ORDER',
        message: '目标战役不存在，或不能跨置顶/普通分组移动',
      };
    }

    const changed = order.some(
      (entry, index) => entry.id !== entries[index]?.id || entry.pinned !== entries[index]?.pinned,
    );
    if (!changed) {
      db.exec('COMMIT');
      return { ok: true, order, changed: false };
    }

    const updateOrder = db.prepare(
      `UPDATE campaigns
       SET sort_order = ?, pinned = ?
       WHERE id = ? AND is_deleted = 0`,
    );
    order.forEach((entry, index) => {
      updateOrder.run(index, entry.pinned ? 1 : 0, entry.id);
    });

    const titles = new Map(rows.map((row) => [row.id, row.title || '未命名战役']));
    const summary =
      action.action === 'pin'
        ? `${action.pinned ? '置顶' : '取消置顶'}战役「${titles.get(action.campaignId) || '未命名战役'}」`
        : `将战役「${titles.get(action.campaignId) || '未命名战役'}」移动到「${titles.get(action.targetId) || '未命名战役'}」${action.position === 'before' ? '之前' : '之后'}`;
    appendAuditLog(db, {
      campaignId: action.campaignId,
      actor,
      action: 'CAMPAIGNS_REORDERED',
      summary,
      revisionNo: null,
    });

    db.exec('COMMIT');
    return { ok: true, order, changed: true };
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* preserve the original error */
    }
    throw error;
  }
}

export function softDeleteCampaign(
  db: DatabaseSync,
  actor: AuthUser,
  id: string,
): { ok: true; title: string } | { ok: false; status: number; message: string } {
  if (!canDeleteCampaign(actor)) {
    return { ok: false, status: 403, message: '仅管理员或战略 BP 可以删除战役' };
  }

  const existing = getCampaignById(db, id);
  if (!existing) return { ok: false, status: 404, message: '战役不存在或已删除' };

  const activeCount = (
    db.prepare('SELECT COUNT(*) AS c FROM campaigns WHERE is_deleted = 0').get() as { c: number }
  ).c;
  if (activeCount <= 1) {
    return { ok: false, status: 400, message: '至少需要保留一场战役' };
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE campaigns SET is_deleted = 1, updated_by = ?, updated_at = ? WHERE id = ?').run(
    actor.id,
    now,
    id,
  );

  const title = existing.campaign.title || '未命名战役';
  appendAuditLog(db, {
    campaignId: id,
    actor,
    action: 'CAMPAIGN_DELETED',
    summary: `删除战役「${title}」`,
    revisionNo: existing.revisionNo || null,
  });

  return { ok: true, title };
}

export function restoreCampaign(
  db: DatabaseSync,
  actor: AuthUser,
  id: string,
): { ok: true; campaign: CampaignModel } | { ok: false; status: number; message: string } {
  if (!canRestoreCampaign(actor)) {
    return { ok: false, status: 403, message: '仅管理员或战略 BP 可以恢复已删除战役' };
  }

  const row = db
    .prepare(
      `SELECT id, sort_order, pinned, title, owner_name, release_status, release_version,
              revision_no, payload_json, is_deleted, updated_by, updated_at
       FROM campaigns WHERE id = ? AND is_deleted = 1`,
    )
    .get(id) as unknown as CampaignRow | undefined;
  if (!row) return { ok: false, status: 404, message: '找不到可恢复的已删除战役' };

  const now = new Date().toISOString();
  db.prepare('UPDATE campaigns SET is_deleted = 0, updated_by = ?, updated_at = ? WHERE id = ?').run(
    actor.id,
    now,
    id,
  );

  const restored = hydrateRow({ ...row, is_deleted: 0, updated_at: now });
  appendAuditLog(db, {
    campaignId: id,
    actor,
    action: 'CAMPAIGN_RESTORED',
    summary: `从回收站恢复战役「${restored.campaign.title || '未命名战役'}」`,
    revisionNo: restored.revisionNo || null,
  });

  return { ok: true, campaign: restored };
}

export function importBackup(
  db: DatabaseSync,
  actor: AuthUser,
  rawPayload: unknown,
  strategy: 'append' | 'replace',
): { ok: true; campaigns: CampaignModel[]; count: number } | { ok: false; status: number; message: string } {
  if (!canImportBackup(actor, strategy)) {
    return {
      ok: false,
      status: 403,
      message:
        strategy === 'replace'
          ? '仅管理员或战略 BP 可以执行全量替换导入'
          : '仅管理员或战略 BP 可以导入战役备份',
    };
  }

  const parsed = parseDefaultBackup(rawPayload);
  if (!parsed) {
    return { ok: false, status: 400, message: '无法识别该备份文件格式' };
  }
  const incoming = parsed.kind === 'store' ? parsed.store.campaigns : [parsed.campaign];
  if (!incoming.length) {
    return { ok: false, status: 400, message: '备份中不包含有效战役' };
  }

  const now = new Date().toISOString();
  if (strategy === 'replace') {
    db.prepare('UPDATE campaigns SET is_deleted = 1, updated_by = ?, updated_at = ? WHERE is_deleted = 0').run(
      actor.id,
      now,
    );
  }

  for (const item of incoming) {
    const res = createCampaign(db, actor, { campaign: item });
    if ('error' in res) {
      return { ok: false, status: res.status, message: res.error };
    }
  }

  appendAuditLog(db, {
    campaignId: null,
    actor,
    action: strategy === 'replace' ? 'BACKUP_REPLACED' : 'BACKUP_IMPORTED',
    summary: `${strategy === 'replace' ? '全量替换' : '追加导入'} ${incoming.length} 场战役（${incoming.map((c) => c.campaign.title || '未命名').join('、')}）`,
    revisionNo: null,
  });

  return { ok: true, campaigns: listCampaigns(db), count: incoming.length };
}

export function collectDirectoryPeople(db: DatabaseSync, userNames: string[]): string[] {
  const set = new Set<string>(userNames.filter(Boolean));
  for (const model of listCampaigns(db)) {
    const tree = indexTree(model);
    allPeople(model, tree).forEach((name) => set.add(name));
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
}
