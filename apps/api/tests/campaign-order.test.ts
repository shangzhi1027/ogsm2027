import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCampaign, listCampaigns, reorderCampaigns } from '../src/campaigns';
import { openDatabase } from '../src/db';
import { listAuditLogs } from '../src/audit';
import type { AuthUser } from '@ogsmt/domain';

const admin: AuthUser = {
  id: 'user-admin',
  email: 'admin@example.com',
  name: 'Admin',
  role: 'admin',
  department: '',
};

const owner: AuthUser = {
  id: 'user-owner',
  email: 'owner@example.com',
  name: 'Owner',
  role: 'owner',
  department: '',
};

describe('@ogsmt/api campaign ordering persistence', () => {
  const databases: Array<ReturnType<typeof openDatabase>> = [];

  afterEach(() => {
    while (databases.length) databases.pop()?.close();
  });

  it('persists pin/order separately without changing payloads or revisions', () => {
    const database = openDatabase(':memory:');
    databases.push(database);
    database.db.exec('DELETE FROM audit_logs; DELETE FROM campaigns; DELETE FROM users;');

    const created = ['A', 'B', 'C'].map((title) => {
      const result = createCampaign(database.db, admin, { title });
      expect('campaign' in result).toBe(true);
      return (result as { campaign: { id?: string; pinned?: boolean } }).campaign;
    });
    const ids = created.map((campaign) => campaign.id!);
    expect(created.every((campaign) => campaign.pinned === false)).toBe(true);
    const before = database.db
      .prepare('SELECT id, revision_no, payload_json FROM campaigns ORDER BY sort_order ASC')
      .all() as Array<{ id: string; revision_no: number; payload_json: string }>;

    const pinned = reorderCampaigns(database.db, admin, { action: 'pin', campaignId: ids[1], pinned: true });
    expect(pinned).toMatchObject({ ok: true, changed: true });
    expect(listCampaigns(database.db).map((campaign) => [campaign.id, campaign.pinned])).toEqual([
      [ids[1], true],
      [ids[0], false],
      [ids[2], false],
    ]);

    const moved = reorderCampaigns(database.db, admin, {
      action: 'move',
      campaignId: ids[2],
      targetId: ids[0],
      position: 'before',
    });
    expect(moved).toMatchObject({ ok: true, changed: true });
    expect(listCampaigns(database.db).map((campaign) => campaign.id)).toEqual([ids[1], ids[2], ids[0]]);

    const after = database.db
      .prepare('SELECT id, revision_no, payload_json FROM campaigns ORDER BY id ASC')
      .all() as Array<{ id: string; revision_no: number; payload_json: string }>;
    expect(after.map(({ id, revision_no, payload_json }) => [id, revision_no, payload_json])).toEqual(
      before
        .slice()
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(({ id, revision_no, payload_json }) => [id, revision_no, payload_json]),
    );

    const logs = listAuditLogs(database.db, { limit: 20 });
    expect(logs.filter((log) => log.action === 'CAMPAIGNS_REORDERED')).toHaveLength(2);

    const noOp = reorderCampaigns(database.db, admin, { action: 'pin', campaignId: ids[1], pinned: true });
    expect(noOp).toMatchObject({ ok: true, changed: false });
    expect(listAuditLogs(database.db, { limit: 20 }).filter((log) => log.action === 'CAMPAIGNS_REORDERED')).toHaveLength(2);
  });

  it('rejects cross-group moves and non-admin/BP actors', () => {
    const database = openDatabase(':memory:');
    databases.push(database);
    database.db.exec('DELETE FROM audit_logs; DELETE FROM campaigns; DELETE FROM users;');
    const first = createCampaign(database.db, admin, { title: 'A' });
    const second = createCampaign(database.db, admin, { title: 'B' });
    const firstId = (first as { campaign: { id: string } }).campaign.id;
    const secondId = (second as { campaign: { id: string } }).campaign.id;
    expect(reorderCampaigns(database.db, owner, { action: 'pin', campaignId: firstId, pinned: true })).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(reorderCampaigns(database.db, admin, { action: 'pin', campaignId: firstId, pinned: true })).toMatchObject({
      ok: true,
      changed: true,
    });
    expect(reorderCampaigns(database.db, admin, {
      action: 'move',
      campaignId: secondId,
      targetId: firstId,
      position: 'before',
    })).toMatchObject({ ok: false, status: 400 });
  });

  it('adds the pinned column to a legacy SQLite database without touching content metadata', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ogsmt-order-'));
    const dbPath = path.join(tempDir, 'legacy.sqlite');
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE campaigns (
        id TEXT PRIMARY KEY,
        sort_order INTEGER NOT NULL DEFAULT 0,
        title TEXT NOT NULL,
        owner_name TEXT NOT NULL DEFAULT '',
        release_status TEXT NOT NULL DEFAULT 'draft',
        release_version INTEGER NOT NULL DEFAULT 0,
        revision_no INTEGER NOT NULL DEFAULT 1,
        schema_version INTEGER NOT NULL DEFAULT 3,
        payload_json TEXT NOT NULL,
        is_deleted INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_by TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    legacy
      .prepare(
        `INSERT INTO campaigns (
          id, sort_order, title, owner_name, release_status, release_version,
          revision_no, schema_version, payload_json, is_deleted,
          created_by, created_at, updated_by, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'legacy-campaign',
        0,
        'Legacy',
        '',
        'draft',
        0,
        7,
        3,
        JSON.stringify({
          campaign: { title: 'Legacy', purpose: '', source: '', owner: '', deadline: '', scope: '', exclude: '', success: '' },
          goals: [],
          battles: [],
        }),
        0,
        'legacy-user',
        '2020-01-01T00:00:00.000Z',
        'legacy-user',
        '2020-01-01T00:00:00.000Z',
      );
    legacy.close();

    const migrated = openDatabase(dbPath);
    try {
      expect(
        migrated.db
          .prepare("SELECT name FROM pragma_table_info('campaigns') WHERE name = 'pinned'")
          .get(),
      ).toBeTruthy();
      const campaign = listCampaigns(migrated.db)[0];
      expect(campaign.pinned).toBe(false);
      expect(campaign.revisionNo).toBe(7);
      expect(campaign.campaign.title).toBe('Legacy');
    } finally {
      migrated.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
