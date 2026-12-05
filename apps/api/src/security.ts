import type { IncomingMessage } from 'node:http';

const DEFAULT_DEV_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'http://localhost:3001',
];

export function resolveAllowedOrigin(
  origin: string | undefined,
  configuredOrigins = process.env.CORS_ORIGINS,
): string | null {
  if (!origin) return null;
  const list = configuredOrigins
    ? configuredOrigins
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : DEFAULT_DEV_ORIGINS;
  if (list.includes('*')) return origin;
  return list.includes(origin) ? origin : null;
}

export function isSecureRequest(req: IncomingMessage): boolean {
  if (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false') {
    return true;
  }
  const forwarded = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return forwarded === 'https';
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
  ) {}

  allow(key: string, now = Date.now()): { ok: true } | { ok: false; retryAfterSec: number } {
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length >= this.maxRequests) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.hits.set(key, recent);
      return { ok: false, retryAfterSec };
    }
    recent.push(now);
    this.hits.set(key, recent);
    return { ok: true };
  }

  clear() {
    this.hits.clear();
  }
}

export function clientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}
