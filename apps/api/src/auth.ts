import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { IncomingMessage } from 'node:http';
import type { AuthUser, UserRole } from '@ogsmt/domain';
import { canManageUsers, isValidRole } from '@ogsmt/domain';
import { appendAuditLog } from './audit';

const SESSION_DAYS = 14;
export const SESSION_COOKIE = 'ogsmt_session';

export function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex')): string {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  department: string;
  password_hash: string;
}

export function toAuthUser(row: Pick<UserRow, 'id' | 'email' | 'name' | 'role' | 'department'>): AuthUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    department: row.department,
  };
}

export function createSession(db: DatabaseSync, userId: string): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400 * 1000);
  db.prepare(
    'INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).run(token, userId, expires.toISOString(), now.toISOString());
  return { token, expiresAt: expires.toISOString() };
}

export function deleteSession(db: DatabaseSync, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function extractToken(req: IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    for (const part of cookieHeader.split(';')) {
      const [key, ...rest] = part.trim().split('=');
      if (key === SESSION_COOKIE) {
        const value = decodeURIComponent(rest.join('='));
        if (value) return value;
      }
    }
  }
  return null;
}

export function getAuthenticatedUser(db: DatabaseSync, req: IncomingMessage): { user: AuthUser; token: string } | null {
  const token = extractToken(req);
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.department, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`,
    )
    .get(token) as (UserRow & { expires_at: string }) | undefined;
  if (!row) return null;
  if (Date.parse(row.expires_at) < Date.now()) {
    deleteSession(db, token);
    return null;
  }
  return { user: toAuthUser(row), token };
}

export function registerUser(
  db: DatabaseSync,
  input: { email: string; name: string; password: string; department?: string; role?: UserRole },
): { user: AuthUser; token: string } | { error: string; status: number } {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const password = input.password;
  if (!email || !email.includes('@')) return { error: '请输入有效邮箱地址', status: 400 };
  if (!name) return { error: '请输入姓名', status: 400 };
  if (!password || password.length < 6) return { error: '密码长度至少 6 位', status: 400 };

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return { error: '该邮箱已注册，请直接登录', status: 409 };

  const id = `user-${crypto.randomUUID().slice(0, 8)}`;
  const role: UserRole = input.role && ['admin', 'bp', 'owner', 'member'].includes(input.role) ? input.role : 'member';
  const department = (input.department || '').trim();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO users (id, email, name, role, department, password_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, email, name, role, department, hashPassword(password), now);

  const session = createSession(db, id);
  return {
    user: { id, email, name, role, department },
    token: session.token,
  };
}

export function loginUser(
  db: DatabaseSync,
  input: { email: string; password: string },
): { user: AuthUser; token: string } | { error: string; status: number } {
  const email = input.email.trim().toLowerCase();
  const row = db
    .prepare('SELECT id, email, name, role, department, password_hash FROM users WHERE email = ?')
    .get(email) as UserRow | undefined;
  if (!row || !verifyPassword(input.password, row.password_hash)) {
    return { error: '邮箱或密码错误', status: 401 };
  }
  const session = createSession(db, row.id);
  return { user: toAuthUser(row), token: session.token };
}

export function listDirectoryUsers(db: DatabaseSync): AuthUser[] {
  const rows = db
    .prepare('SELECT id, email, name, role, department FROM users ORDER BY created_at ASC')
    .all() as Array<Pick<UserRow, 'id' | 'email' | 'name' | 'role' | 'department'>>;
  return rows.map(toAuthUser);
}

export function updateUserRole(
  db: DatabaseSync,
  actor: AuthUser,
  targetUserId: string,
  nextRole: string,
): { ok: true; user: AuthUser } | { ok: false; status: number; message: string } {
  if (!canManageUsers(actor)) {
    return { ok: false, status: 403, message: '仅管理员或战略 BP 可以调整成员角色' };
  }
  if (!isValidRole(nextRole)) {
    return { ok: false, status: 400, message: '角色值不合法（仅支持 admin / bp / owner / member）' };
  }

  const row = db
    .prepare('SELECT id, email, name, role, department FROM users WHERE id = ?')
    .get(targetUserId) as Pick<UserRow, 'id' | 'email' | 'name' | 'role' | 'department'> | undefined;
  if (!row) {
    return { ok: false, status: 404, message: '目标成员不存在' };
  }

  if (row.role === 'admin' && nextRole !== 'admin') {
    const adminCount = (
      db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'").get() as { c: number }
    ).c;
    if (adminCount <= 1) {
      return { ok: false, status: 400, message: '系统至少需要保留一位管理员' };
    }
  }

  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(nextRole, targetUserId);
  const updated = toAuthUser({ ...row, role: nextRole });
  appendAuditLog(db, {
    campaignId: null,
    actor,
    action: 'USER_ROLE_UPDATED',
    summary: `将「${updated.name}」的角色从 ${row.role} 调整为 ${nextRole}`,
    revisionNo: null,
  });

  return { ok: true, user: updated };
}
