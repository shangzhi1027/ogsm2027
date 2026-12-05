import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createApiServer } from '../src/http';
import type { ApiServerHandle } from '../src/http';
import { openDatabase } from '../src/db';
import { verifyPassword } from '../src/auth';
import { provisionAdmin } from '../src/provision-admin';
import { serializeSingleCampaignPayload } from '@ogsmt/domain';

describe('@ogsmt/api HTTP integration', () => {
  let handle: ApiServerHandle;
  let baseUrl: string;
  let adminToken: string;
  const demoPassword = randomBytes(18).toString('hex');
  const memberPassword = randomBytes(18).toString('hex');

  beforeAll(async () => {
    const previous = process.env.OGSMT_DEMO_PASSWORD;
    process.env.OGSMT_DEMO_PASSWORD = demoPassword;
    try {
      handle = createApiServer({ dbPath: ':memory:' });
    } finally {
      if (previous === undefined) delete process.env.OGSMT_DEMO_PASSWORD;
      else process.env.OGSMT_DEMO_PASSWORD = previous;
    }
    await new Promise<void>((resolve) => {
      handle.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = handle.server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await handle.close();
  });

  it('serves health endpoint publicly and blocks unauthenticated campaign access', async () => {
    const health = await fetch(`${baseUrl}/api/health`);
    expect(health.status).toBe(200);
    const body = await health.json();
    expect(body.status).toBe('ok');

    const denied = await fetch(`${baseUrl}/api/campaigns`);
    expect(denied.status).toBe(401);
  });

  it('authenticates demo admin, registers a new user, and lists directory', async () => {
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@ogsmt.local', password: demoPassword }),
    });
    expect(login.status).toBe(200);
    const loginData = await login.json();
    expect(loginData.user.role).toBe('admin');
    adminToken = loginData.token;

    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'pm@ogsmt.local',
        name: '周明',
        password: memberPassword,
        department: '研发中心',
      }),
    });
    expect(reg.status).toBe(201);
    const regData = await reg.json();
    expect(regData.user.name).toBe('周明');

    const dirRes = await fetch(`${baseUrl}/api/directory`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(dirRes.status).toBe(200);
    const dir = await dirRes.json();
    expect(dir.people).toContain('周明');
    expect(dir.people).toContain('陈然（本人）');
  });

  it('enforces optimistic locking (409 REVISION_CONFLICT) and records audit logs', async () => {
    const listRes = await fetch(`${baseUrl}/api/campaigns`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(listRes.status).toBe(200);
    const { campaigns } = await listRes.json();
    expect(campaigns.length).toBe(3);

    const target = campaigns[1]; // travel campaign
    expect(target.revisionNo).toBe(1);

    // First valid update -> r2
    const updated1 = structuredClone(target);
    updated1.campaign.purpose = '服务端更新后的战役目的';
    const put1 = await fetch(`${baseUrl}/api/campaigns/${target.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        campaign: updated1,
        expectedRevision: 1,
        summary: '修改战役目的',
      }),
    });
    expect(put1.status).toBe(200);
    const put1Body = await put1.json();
    expect(put1Body.campaign.revisionNo).toBe(2);

    // Stale update with expectedRevision=1 -> 409 conflict
    const stale = structuredClone(target);
    stale.campaign.purpose = '冲突写入';
    const put2 = await fetch(`${baseUrl}/api/campaigns/${target.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        campaign: stale,
        expectedRevision: 1,
      }),
    });
    expect(put2.status).toBe(409);
    const conflictBody = await put2.json();
    expect(conflictBody.error.code).toBe('REVISION_CONFLICT');
    expect(conflictBody.latest.revisionNo).toBe(2);

    // Audit log reflects update
    const auditRes = await fetch(`${baseUrl}/api/audit-logs?campaignId=${target.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(auditRes.status).toBe(200);
    const { logs } = await auditRes.json();
    expect(logs[0].summary).toBe('修改战役目的');
    expect(logs[0].revisionNo).toBe(2);
  });

  it('supports create, soft-delete, restore, and single-campaign import', async () => {
    const createRes = await fetch(`${baseUrl}/api/campaigns`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ title: '2027 增长战役' }),
    });
    expect(createRes.status).toBe(201);
    const { campaign } = await createRes.json();
    expect(campaign.campaign.title).toBe('2027 增长战役');

    const delRes = await fetch(`${baseUrl}/api/campaigns/${campaign.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delRes.status).toBe(200);

    const restoreRes = await fetch(`${baseUrl}/api/campaigns/${campaign.id}/restore`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(restoreRes.status).toBe(200);

    const payload = JSON.parse(serializeSingleCampaignPayload(campaign));
    const importRes = await fetch(`${baseUrl}/api/campaigns/import`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ payload, strategy: 'append' }),
    });
    expect(importRes.status).toBe(200);
    const { campaigns: afterImport } = await importRes.json();
    expect(afterImport.length).toBeGreaterThanOrEqual(5);
  });

  it('enforces RBAC, trash listing, member role management, CORS allowlist, and SSE', async () => {
    // Login as newly registered member (周明)
    const memberLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pm@ogsmt.local', password: memberPassword }),
    });
    expect(memberLogin.status).toBe(200);
    const { token: memberToken, user: memberUser } = await memberLogin.json();
    expect(memberUser.role).toBe('member');

    const { campaigns } = await (
      await fetch(`${baseUrl}/api/campaigns`, {
        headers: { Authorization: `Bearer ${memberToken}` },
      })
    ).json();
    const target = campaigns[0];

    // Member cannot create, delete, view trash, or edit decode structure
    const createDenied = await fetch(`${baseUrl}/api/campaigns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ title: '越权战役' }),
    });
    expect(createDenied.status).toBe(403);

    const delDenied = await fetch(`${baseUrl}/api/campaigns/${target.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(delDenied.status).toBe(403);

    const trashDenied = await fetch(`${baseUrl}/api/campaigns/trash`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(trashDenied.status).toBe(403);

    const decodeMutated = structuredClone(target);
    decodeMutated.campaign.title = '成员越权改名';
    const decodeDenied = await fetch(`${baseUrl}/api/campaigns/${target.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ campaign: decodeMutated, expectedRevision: target.revisionNo }),
    });
    expect(decodeDenied.status).toBe(403);

    // Member CAN submit execution progress updates
    const execMutated = structuredClone(target);
    execMutated.execution.tasks['task-5'] = { status: 'delivered', doneDate: '2027-02-01', evidence: '跑步记录' };
    const execOk = await fetch(`${baseUrl}/api/campaigns/${target.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ campaign: execMutated, expectedRevision: target.revisionNo }),
    });
    expect(execOk.status).toBe(200);

    // Admin deletes a campaign -> appears in /api/campaigns/trash -> restore works
    const disposable = campaigns[campaigns.length - 1];
    expect(
      (
        await fetch(`${baseUrl}/api/campaigns/${disposable.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).status,
    ).toBe(200);

    const trashRes = await fetch(`${baseUrl}/api/campaigns/trash`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(trashRes.status).toBe(200);
    const { campaigns: trashed } = await trashRes.json();
    expect(trashed.some((c: { id: string }) => c.id === disposable.id)).toBe(true);

    // Admin promotes member to owner; member cannot self-promote
    const selfRoleDenied = await fetch(`${baseUrl}/api/users/${memberUser.id}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ role: 'admin' }),
    });
    expect(selfRoleDenied.status).toBe(403);

    const promoteOk = await fetch(`${baseUrl}/api/users/${memberUser.id}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ role: 'owner' }),
    });
    expect(promoteOk.status).toBe(200);
    expect((await promoteOk.json()).user.role).toBe('owner');

    // Strategic BP has full permissions (manage roles, trash, delete/restore)
    const bpLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bp@ogsmt.local', password: demoPassword }),
    });
    expect(bpLogin.status).toBe(200);
    const { token: bpToken } = await bpLogin.json();
    const bpTrash = await fetch(`${baseUrl}/api/campaigns/trash`, {
      headers: { Authorization: `Bearer ${bpToken}` },
    });
    expect(bpTrash.status).toBe(200);
    const bpRestore = await fetch(`${baseUrl}/api/campaigns/${disposable.id}/restore`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bpToken}` },
    });
    expect(bpRestore.status).toBe(200);
    const bpDelete = await fetch(`${baseUrl}/api/campaigns/${disposable.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bpToken}` },
    });
    expect(bpDelete.status).toBe(200);
    const bpManageRole = await fetch(`${baseUrl}/api/users/${memberUser.id}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bpToken}` },
      body: JSON.stringify({ role: 'member' }),
    });
    expect(bpManageRole.status).toBe(200);

    // CORS blocks untrusted origins
    const badCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(badCors.headers.get('access-control-allow-origin')).toBeNull();

    // SSE stream connects with auth
    const abort = new AbortController();
    const sse = await fetch(`${baseUrl}/api/events`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      signal: abort.signal,
    });
    expect(sse.status).toBe(200);
    expect(sse.headers.get('content-type')).toContain('text/event-stream');
    abort.abort();
  });

  it('serves built SPA static assets in single-container production mode and enforces auth rate limit', async () => {
    const path = await import('node:path');
    const distDir = path.resolve(process.cwd(), '../web/dist');
    const prodHandle = createApiServer({
      dbPath: ':memory:',
      staticDir: distDir,
      authRateLimitMax: 2,
    });
    await new Promise<void>((resolve) => {
      prodHandle.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = prodHandle.server.address() as AddressInfo;
    const prodUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // Root and SPA fallback routes serve index.html
      const rootRes = await fetch(`${prodUrl}/`);
      expect(rootRes.status).toBe(200);
      expect(rootRes.headers.get('content-type')).toContain('text/html');
      const html = await rootRes.text();
      expect(html).toContain('<!doctype html>');

      const spaFallback = await fetch(`${prodUrl}/some/deep/path`);
      expect(spaFallback.status).toBe(200);
      expect(spaFallback.headers.get('content-type')).toContain('text/html');

      // Auth rate limiter returns 429 on 3rd attempt when limit is 2
      for (let i = 0; i < 2; i += 1) {
        const res = await fetch(`${prodUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'admin@ogsmt.local', password: 'wrong' }),
        });
        expect(res.status).toBe(401);
      }
      const throttled = await fetch(`${prodUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@ogsmt.local', password: 'wrong' }),
      });
      expect(throttled.status).toBe(429);
      expect(throttled.headers.get('retry-after')).toBeTruthy();
    } finally {
      await prodHandle.close();
    }
  });
});

describe('@ogsmt/api production account safety', () => {
  const envKeys = ['NODE_ENV', 'OGSMT_SEED_DEMO', 'OGSMT_ALLOW_REGISTRATION'] as const;

  function snapshotEnv(): Record<(typeof envKeys)[number], string | undefined> {
    return Object.fromEntries(envKeys.map((key) => [key, process.env[key]])) as Record<
      (typeof envKeys)[number],
      string | undefined
    >;
  }

  function restoreEnv(snapshot: Record<(typeof envKeys)[number], string | undefined>): void {
    for (const key of envKeys) {
      if (snapshot[key] === undefined) delete process.env[key];
      else process.env[key] = snapshot[key];
    }
  }

  it('leaves a fresh production database empty and disables registration by default', async () => {
    const snapshot = snapshotEnv();
    process.env.NODE_ENV = 'production';
    delete process.env.OGSMT_SEED_DEMO;
    delete process.env.OGSMT_ALLOW_REGISTRATION;

    const handle = createApiServer({ dbPath: ':memory:' });
    try {
      expect((handle.database.db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c).toBe(0);
      expect((handle.database.db.prepare('SELECT COUNT(*) AS c FROM campaigns').get() as { c: number }).c).toBe(0);

      await new Promise<void>((resolve) => handle.server.listen(0, '127.0.0.1', () => resolve()));
      const address = handle.server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'first@example.com', name: 'First Admin', password: randomBytes(18).toString('hex') }),
      });
      expect(response.status).toBe(403);
      expect((await response.json()).error.code).toBe('REGISTRATION_DISABLED');
      expect((handle.database.db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c).toBe(0);
    } finally {
      await handle.close();
      restoreEnv(snapshot);
    }
  });

  it('provisions one admin without a session and refuses a second run', () => {
    const snapshot = snapshotEnv();
    process.env.NODE_ENV = 'production';
    delete process.env.OGSMT_SEED_DEMO;
    const provisionPassword = randomBytes(18).toString('hex');
    try {
      const database = openDatabase(':memory:');
      try {
        provisionAdmin(database.db, {
          email: 'owner@example.com',
          name: 'Initial Owner',
          department: 'Strategy',
          password: provisionPassword,
        });
        const user = database.db.prepare('SELECT * FROM users').get() as {
          email: string;
          name: string;
          role: string;
          password_hash: string;
        };
        expect(user.email).toBe('owner@example.com');
        expect(user.name).toBe('Initial Owner');
        expect(user.role).toBe('admin');
        expect(verifyPassword(provisionPassword, user.password_hash)).toBe(true);
        expect((database.db.prepare('SELECT COUNT(*) AS c FROM sessions').get() as { c: number }).c).toBe(0);
        expect(() =>
          provisionAdmin(database.db, {
            email: 'second@example.com',
            name: 'Second Owner',
            department: '',
            password: randomBytes(18).toString('hex'),
          }),
        ).toThrow(/users already exist/);
        expect((database.db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c).toBe(1);
      } finally {
        database.close();
      }
    } finally {
      restoreEnv(snapshot);
    }
  });
});
