import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AuditLogEntry, AuthUser } from '@ogsmt/domain';

export function appendAuditLog(
  db: DatabaseSync,
  input: {
    campaignId: string | null;
    actor: AuthUser;
    action: string;
    summary: string;
    revisionNo?: number | null;
  },
): AuditLogEntry {
  const entry: AuditLogEntry = {
    id: `audit-${crypto.randomUUID().slice(0, 12)}`,
    campaignId: input.campaignId,
    actorId: input.actor.id,
    actorName: input.actor.name,
    actorRole: input.actor.role,
    action: input.action,
    summary: input.summary,
    revisionNo: input.revisionNo ?? null,
    createdAt: new Date().toISOString(),
  };

  db.prepare(
    `INSERT INTO audit_logs (
      id, campaign_id, actor_id, actor_name, actor_role, action, summary, revision_no, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    entry.id,
    entry.campaignId,
    entry.actorId,
    entry.actorName,
    entry.actorRole,
    entry.action,
    entry.summary,
    entry.revisionNo,
    entry.createdAt,
  );

  return entry;
}

export function listAuditLogs(
  db: DatabaseSync,
  options: { campaignId?: string; limit?: number } = {},
): AuditLogEntry[] {
  const limit = Math.max(1, Math.min(options.limit || 100, 200));
  interface AuditRow {
    id: string;
    campaign_id: string | null;
    actor_id: string;
    actor_name: string;
    actor_role: AuditLogEntry['actorRole'];
    action: string;
    summary: string;
    revision_no: number | null;
    created_at: string;
  }

  const rows = options.campaignId
    ? (db
        .prepare(
          `SELECT id, campaign_id, actor_id, actor_name, actor_role, action, summary, revision_no, created_at
           FROM audit_logs
           WHERE campaign_id = ?
           ORDER BY created_at DESC
           LIMIT ?`,
        )
        .all(options.campaignId, limit) as unknown as AuditRow[])
    : (db
        .prepare(
          `SELECT id, campaign_id, actor_id, actor_name, actor_role, action, summary, revision_no, created_at
           FROM audit_logs
           ORDER BY created_at DESC
           LIMIT ?`,
        )
        .all(limit) as unknown as AuditRow[]);

  return rows.map((row) => ({
    id: row.id,
    campaignId: row.campaign_id,
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorRole: row.actor_role,
    action: row.action,
    summary: row.summary,
    revisionNo: row.revision_no,
    createdAt: row.created_at,
  }));
}
