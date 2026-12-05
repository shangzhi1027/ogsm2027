import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {
  clone,
  ensureKnowledge,
  ensureRelease,
  seedStore,
  STORE_VERSION,
} from '@ogsmt/domain';
import { hashPassword } from './auth';

export interface AppDatabase {
  db: DatabaseSync;
  close: () => void;
}

export function openDatabase(dbPath?: string): AppDatabase {
  const target = dbPath || path.resolve(process.cwd(), 'data', 'ogsmt.sqlite');
  if (target !== ':memory:') {
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }
  const db = new DatabaseSync(target);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      department TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL,
      owner_name TEXT NOT NULL DEFAULT '',
      release_status TEXT NOT NULL DEFAULT 'draft',
      release_version INTEGER NOT NULL DEFAULT 0,
      revision_no INTEGER NOT NULL DEFAULT 1,
      schema_version INTEGER NOT NULL DEFAULT ${STORE_VERSION},
      payload_json TEXT NOT NULL,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      campaign_id TEXT,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      revision_no INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_campaigns_active ON campaigns (is_deleted, sort_order, created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_campaign ON audit_logs (campaign_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at DESC);
  `);

  // Existing SQLite deployments predate the separate ordering metadata column.
  // Keep the migration additive so old payloads and all existing revisions remain intact.
  const campaignColumns = db.prepare('PRAGMA table_info(campaigns)').all() as Array<{ name: string }>;
  if (!campaignColumns.some((column) => column.name === 'pinned')) {
    db.exec('ALTER TABLE campaigns ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0');
  }

  // A production database must start empty so that deployment never creates
  // accounts with known demo credentials. Demo data remains available for
  // development/tests and can be explicitly enabled for a demo deployment.
  if (process.env.NODE_ENV !== 'production' || isEnabled(process.env.OGSMT_SEED_DEMO)) {
    seedInitialData(db);
  }

  return {
    db,
    close: () => db.close(),
  };
}

function isEnabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

function seedInitialData(db: DatabaseSync) {
  const userCount = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  const now = new Date().toISOString();

  const demoPassword = process.env.OGSMT_DEMO_PASSWORD;
  if (userCount === 0 && demoPassword) {
    const insertUser = db.prepare(`
      INSERT INTO users (id, email, name, role, department, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const demoHash = hashPassword(demoPassword);
    insertUser.run('user-admin', 'admin@ogsmt.local', '陈然（本人）', 'admin', '集团战略部', demoHash, now);
    insertUser.run('user-bp', 'bp@ogsmt.local', '战略BP·林静', 'bp', '战略管理办公室', demoHash, now);
    insertUser.run('user-owner', 'owner@ogsmt.local', '王磊（跑团教练）', 'owner', '社区运营部', demoHash, now);
  }

  const campaignCount = (db.prepare('SELECT COUNT(*) AS c FROM campaigns').get() as { c: number }).c;
  if (campaignCount === 0) {
    const initial = seedStore();
    const insertCampaign = db.prepare(`
      INSERT INTO campaigns (
        id, sort_order, title, owner_name, release_status, release_version,
        revision_no, schema_version, payload_json, is_deleted,
        created_by, created_at, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 0, ?, ?, ?, ?)
    `);
    const insertAudit = db.prepare(`
      INSERT INTO audit_logs (id, campaign_id, actor_id, actor_name, actor_role, action, summary, revision_no, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    initial.campaigns.forEach((raw, idx) => {
      const model = clone(raw);
      ensureRelease(model);
      ensureKnowledge(model);
      const id = model.id || `campaign-seed-${idx + 1}`;
      model.id = id;
      model.revisionNo = 1;
      model.updatedAt = now;
      model.updatedBy = '陈然（本人）';
      insertCampaign.run(
        id,
        idx,
        model.campaign.title || '未命名战役',
        model.campaign.owner || '',
        model.release?.status || 'draft',
        model.release?.version || 0,
        STORE_VERSION,
        JSON.stringify(model),
        'user-admin',
        now,
        'user-admin',
        now,
      );
      insertAudit.run(
        `audit-seed-${idx + 1}`,
        id,
        'user-admin',
        '陈然（本人）',
        'admin',
        'CAMPAIGN_SEEDED',
        `初始化样例战役「${model.campaign.title}」`,
        1,
        now,
      );
    });
  }
}
