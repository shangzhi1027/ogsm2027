import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { STORE_VERSION } from '@ogsmt/domain';
import type { AppDatabase } from './db';
import { openDatabase } from './db';
import {
  deleteSession,
  getAuthenticatedUser,
  listDirectoryUsers,
  loginUser,
  registerUser,
  SESSION_COOKIE,
  updateUserRole,
} from './auth';
import {
  collectDirectoryPeople,
  createCampaign,
  getCampaignById,
  importBackup,
  listCampaigns,
  listDeletedCampaigns,
  reorderCampaigns,
  restoreCampaign,
  softDeleteCampaign,
  updateCampaign,
} from './campaigns';
import { listAuditLogs } from './audit';
import { EventBroker } from './events';
import {
  clientIp,
  isSecureRequest,
  resolveAllowedOrigin,
  SlidingWindowRateLimiter,
} from './security';

const MAX_BODY_BYTES = 5 * 1024 * 1024;

function isEnabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

function isRegistrationAllowed(): boolean {
  return process.env.NODE_ENV !== 'production' || isEnabled(process.env.OGSMT_ALLOW_REGISTRATION);
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res: ServerResponse, status: number, payload: unknown, extraHeaders?: Record<string, string>) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function buildCookieHeader(token: string, maxAgeSeconds: number, secure: boolean): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax${secure ? '; Secure' : ''}; Max-Age=${maxAgeSeconds}`;
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error('BODY_TOO_LARGE');
    }
    chunks.push(buf);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

function tryServeStatic(staticDir: string, pathname: string, res: ServerResponse): boolean {
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const candidate = path.join(staticDir, safePath === '/' ? 'index.html' : safePath);
  const resolvedStatic = path.resolve(staticDir);
  const resolvedCandidate = path.resolve(candidate);
  if (!resolvedCandidate.startsWith(resolvedStatic)) return false;

  let filePath = resolvedCandidate;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA fallback to index.html
    filePath = path.join(resolvedStatic, 'index.html');
    if (!fs.existsSync(filePath)) return false;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = filePath.includes(`${path.sep}assets${path.sep}`)
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
  });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

export interface ApiServerOptions {
  dbPath?: string;
  staticDir?: string;
  corsOrigins?: string;
  authRateLimitMax?: number;
}

export interface ApiServerHandle {
  server: http.Server;
  database: AppDatabase;
  broker: EventBroker;
  close: () => Promise<void>;
}

export function createApiServer(options: ApiServerOptions = {}): ApiServerHandle {
  const database = openDatabase(options.dbPath);
  const { db } = database;
  const broker = new EventBroker();
  const authLimiter = new SlidingWindowRateLimiter(options.authRateLimitMax ?? 30, 5 * 60 * 1000);
  const staticDir = options.staticDir ? path.resolve(options.staticDir) : '';

  const server = http.createServer(async (req, res) => {
    const allowedOrigin = resolveAllowedOrigin(req.headers.origin, options.corsOrigins);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');

    if (req.method === 'OPTIONS') {
      res.writeHead(allowedOrigin || !req.headers.origin ? 204 : 403);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method || 'GET';
    const secureCookie = isSecureRequest(req);

    // Optional SPA static serving for single-container production deployment
    if (staticDir && !pathname.startsWith('/api/') && method === 'GET') {
      if (tryServeStatic(staticDir, pathname, res)) return;
    }

    try {
      // Health check (public)
      if (method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, {
          status: 'ok',
          service: '@ogsmt/api',
          version: '0.3.0',
          schemaVersion: STORE_VERSION,
          database: 'sqlite',
        });
        return;
      }

      // Auth endpoints (rate-limited)
      if (method === 'POST' && (pathname === '/api/auth/login' || pathname === '/api/auth/register')) {
        if (pathname === '/api/auth/register' && !isRegistrationAllowed()) {
          sendJson(res, 403, {
            error: {
              code: 'REGISTRATION_DISABLED',
              message: '生产环境默认关闭注册，请联系管理员完成初始化',
            },
          });
          return;
        }
        const rate = authLimiter.allow(`${pathname}:${clientIp(req)}`);
        if (!rate.ok) {
          sendJson(
            res,
            429,
            { error: { code: 'RATE_LIMITED', message: `请求过于频繁，请 ${rate.retryAfterSec} 秒后重试` } },
            { 'Retry-After': String(rate.retryAfterSec) },
          );
          return;
        }
      }

      if (method === 'POST' && pathname === '/api/auth/register') {
        const body = await readJsonBody(req);
        const result = registerUser(db, {
          email: String(body.email || ''),
          name: String(body.name || ''),
          password: String(body.password || ''),
          department: body.department ? String(body.department) : undefined,
        });
        if ('error' in result) {
          sendJson(res, result.status, { error: { code: 'AUTH_ERROR', message: result.error } });
          return;
        }
        sendJson(
          res,
          201,
          { user: result.user, token: result.token },
          { 'Set-Cookie': buildCookieHeader(result.token, 14 * 86400, secureCookie) },
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const result = loginUser(db, {
          email: String(body.email || ''),
          password: String(body.password || ''),
        });
        if ('error' in result) {
          sendJson(res, result.status, { error: { code: 'INVALID_CREDENTIALS', message: result.error } });
          return;
        }
        sendJson(
          res,
          200,
          { user: result.user, token: result.token },
          { 'Set-Cookie': buildCookieHeader(result.token, 14 * 86400, secureCookie) },
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        const auth = getAuthenticatedUser(db, req);
        if (auth) deleteSession(db, auth.token);
        sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': buildCookieHeader('', 0, secureCookie) },
        );
        return;
      }

      // All endpoints below require authentication
      const auth = getAuthenticatedUser(db, req);
      if (!auth) {
        sendJson(res, 401, { error: { code: 'UNAUTHENTICATED', message: '请先登录' } });
        return;
      }

      if (method === 'GET' && pathname === '/api/events') {
        const unsubscribe = broker.subscribe(res, auth.user.id);
        req.on('close', unsubscribe);
        return;
      }

      if (method === 'GET' && pathname === '/api/auth/me') {
        sendJson(res, 200, { user: auth.user });
        return;
      }

      if (method === 'GET' && pathname === '/api/directory') {
        const users = listDirectoryUsers(db);
        const people = collectDirectoryPeople(
          db,
          users.map((u) => u.name),
        );
        sendJson(res, 200, { users, people });
        return;
      }

      const roleMatch = pathname.match(/^\/api\/users\/([^/]+)\/role$/);
      if (method === 'PATCH' && roleMatch) {
        const targetId = decodeURIComponent(roleMatch[1]);
        const body = await readJsonBody(req);
        const result = updateUserRole(db, auth.user, targetId, String(body.role || ''));
        if (!result.ok) {
          sendJson(res, result.status, { error: { code: 'ROLE_UPDATE_FAILED', message: result.message } });
          return;
        }
        broker.broadcast({
          type: 'user_role_updated',
          actorId: auth.user.id,
          actorName: auth.user.name,
          summary: `${auth.user.name} 调整了「${result.user.name}」的角色权限`,
          timestamp: new Date().toISOString(),
        });
        sendJson(res, 200, { user: result.user });
        return;
      }

      if (method === 'GET' && pathname === '/api/audit-logs') {
        const campaignId = url.searchParams.get('campaignId') || undefined;
        const limit = Number(url.searchParams.get('limit') || '100');
        sendJson(res, 200, { logs: listAuditLogs(db, { campaignId, limit }) });
        return;
      }

      if (method === 'GET' && pathname === '/api/campaigns') {
        sendJson(res, 200, { campaigns: listCampaigns(db) });
        return;
      }

      if (method === 'GET' && pathname === '/api/campaigns/trash') {
        const result = listDeletedCampaigns(db, auth.user);
        if (!result.ok) {
          sendJson(res, result.status, { error: { code: 'FORBIDDEN', message: result.message } });
          return;
        }
        sendJson(res, 200, { campaigns: result.campaigns });
        return;
      }

      if (method === 'POST' && pathname === '/api/campaigns') {
        const body = await readJsonBody(req);
        const result = createCampaign(db, auth.user, {
          title: body.title ? String(body.title) : undefined,
          campaign: body.campaign,
        });
        if ('error' in result) {
          sendJson(res, result.status, {
            error: { code: result.status === 403 ? 'FORBIDDEN' : 'BAD_REQUEST', message: result.error },
          });
          return;
        }
        broker.broadcast({
          type: 'campaign_created',
          campaignId: result.campaign.id,
          revisionNo: result.campaign.revisionNo,
          actorId: auth.user.id,
          actorName: auth.user.name,
          summary: `创建了战役「${result.campaign.campaign.title || '未命名战役'}」`,
          timestamp: new Date().toISOString(),
        });
        sendJson(res, 201, { campaign: result.campaign });
        return;
      }

      if (method === 'POST' && pathname === '/api/campaigns/import') {
        const body = await readJsonBody(req);
        const strategy = body.strategy === 'replace' ? 'replace' : 'append';
        const result = importBackup(db, auth.user, body.payload, strategy);
        if (!result.ok) {
          sendJson(res, result.status, {
            error: { code: result.status === 403 ? 'FORBIDDEN' : 'IMPORT_FAILED', message: result.message },
          });
          return;
        }
        broker.broadcast({
          type: 'campaigns_imported',
          actorId: auth.user.id,
          actorName: auth.user.name,
          summary: `${strategy === 'replace' ? '全量替换' : '追加导入'}了 ${result.count} 场战役`,
          timestamp: new Date().toISOString(),
        });
        sendJson(res, 200, { campaigns: result.campaigns });
        return;
      }

      if (method === 'PATCH' && pathname === '/api/campaigns/order') {
        const body = await readJsonBody(req);
        const result = reorderCampaigns(db, auth.user, body);
        if (!result.ok) {
          sendJson(res, result.status, {
            error: { code: result.code, message: result.message },
          });
          return;
        }
        if (result.changed) {
          const summary =
            body.action === 'pin'
              ? `${body.pinned ? '置顶' : '取消置顶'}了战役`
              : '调整了战役顺序';
          broker.broadcast({
            type: 'campaigns_reordered',
            campaignId: typeof body.campaignId === 'string' ? body.campaignId : undefined,
            order: result.order,
            actorId: auth.user.id,
            actorName: auth.user.name,
            summary,
            timestamp: new Date().toISOString(),
          });
        }
        sendJson(res, 200, { order: result.order });
        return;
      }

      const restoreMatch = pathname.match(/^\/api\/campaigns\/([^/]+)\/restore$/);
      if (method === 'POST' && restoreMatch) {
        const id = decodeURIComponent(restoreMatch[1]);
        const result = restoreCampaign(db, auth.user, id);
        if (!result.ok) {
          sendJson(res, result.status, {
            error: { code: result.status === 403 ? 'FORBIDDEN' : 'RESTORE_FAILED', message: result.message },
          });
          return;
        }
        broker.broadcast({
          type: 'campaign_restored',
          campaignId: result.campaign.id,
          revisionNo: result.campaign.revisionNo,
          actorId: auth.user.id,
          actorName: auth.user.name,
          summary: `恢复了战役「${result.campaign.campaign.title || '未命名战役'}」`,
          timestamp: new Date().toISOString(),
        });
        sendJson(res, 200, { campaign: result.campaign });
        return;
      }

      const itemMatch = pathname.match(/^\/api\/campaigns\/([^/]+)$/);
      if (itemMatch) {
        const id = decodeURIComponent(itemMatch[1]);
        if (method === 'GET') {
          const campaign = getCampaignById(db, id);
          if (!campaign) {
            sendJson(res, 404, { error: { code: 'CAMPAIGN_NOT_FOUND', message: '战役不存在' } });
            return;
          }
          sendJson(res, 200, { campaign });
          return;
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          const summary = body.summary ? String(body.summary) : undefined;
          const result = updateCampaign(db, auth.user, id, {
            campaign: body.campaign,
            expectedRevision: typeof body.expectedRevision === 'number' ? body.expectedRevision : undefined,
            action: body.action ? String(body.action) : undefined,
            summary,
          });
          if (!result.ok) {
            sendJson(res, result.status, {
              error: {
                code: result.code,
                message: result.message,
              },
              latest: result.latest,
            });
            return;
          }
          broker.broadcast({
            type: 'campaign_updated',
            campaignId: result.campaign.id,
            revisionNo: result.campaign.revisionNo,
            actorId: auth.user.id,
            actorName: auth.user.name,
            summary: summary || `更新了「${result.campaign.campaign.title || '未命名战役'}」`,
            timestamp: new Date().toISOString(),
          });
          sendJson(res, 200, { campaign: result.campaign });
          return;
        }
        if (method === 'DELETE') {
          const result = softDeleteCampaign(db, auth.user, id);
          if (!result.ok) {
            sendJson(res, result.status, {
              error: { code: result.status === 403 ? 'FORBIDDEN' : 'DELETE_FAILED', message: result.message },
            });
            return;
          }
          broker.broadcast({
            type: 'campaign_deleted',
            campaignId: id,
            actorId: auth.user.id,
            actorName: auth.user.name,
            summary: `删除了战役「${result.title}」`,
            timestamp: new Date().toISOString(),
          });
          sendJson(res, 200, { ok: true });
          return;
        }
      }

      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '接口不存在' } });
    } catch (error) {
      if (error instanceof SyntaxError) {
        sendJson(res, 400, { error: { code: 'INVALID_JSON', message: '请求 JSON 格式错误' } });
        return;
      }
      if (error instanceof Error && error.message === 'BODY_TOO_LARGE') {
        sendJson(res, 413, { error: { code: 'BODY_TOO_LARGE', message: '请求体积超过上限（5MB）' } });
        return;
      }
      sendJson(res, 500, {
        error: {
          code: 'INTERNAL_ERROR',
          message: '服务端处理失败',
        },
      });
    }
  });

  return {
    server,
    database,
    broker,
    close: () =>
      new Promise<void>((resolve, reject) => {
        broker.close();
        server.close((err) => {
          database.close();
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}
