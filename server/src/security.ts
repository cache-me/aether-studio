import dns from 'node:dns/promises';
import net from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { env, internalUrl } from './env.js';
import { HttpError } from './util.js';

const APP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const UPLOAD_CSP = "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox";

export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (env.production) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Content-Security-Policy', req.path.startsWith('/uploads/') ? UPLOAD_CSP : APP_CSP);
  next();
}

interface Bucket {
  count: number;
  reset: number;
}

function buckets(windowMs: number) {
  const map = new Map<string, Bucket>();
  setInterval(() => {
    const now = Date.now();
    for (const [k, b] of map) if (b.reset <= now) map.delete(k);
  }, windowMs).unref();
  return {
    get(key: string) {
      const now = Date.now();
      let b = map.get(key);
      if (!b || b.reset <= now) {
        b = { count: 0, reset: now + windowMs };
        map.set(key, b);
      }
      return b;
    },
    delete: (key: string) => map.delete(key),
  };
}

/** Fixed-window, in-memory request limiter (per process). */
export function rateLimit(opts: { windowMs: number; max: number; key?: (req: Request) => string; message?: string }) {
  const store = buckets(opts.windowMs);
  return (req: Request, res: Response, next: NextFunction) => {
    const b = store.get(opts.key ? opts.key(req) : req.ip ?? 'unknown');
    b.count++;
    res.setHeader('RateLimit-Limit', String(opts.max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, opts.max - b.count)));
    if (b.count > opts.max) {
      res.setHeader('Retry-After', String(Math.ceil((b.reset - Date.now()) / 1000)));
      return next(new HttpError(429, opts.message ?? 'Too many requests, please try again later'));
    }
    next();
  };
}

/** Counts only failures (e.g. wrong passwords) so legitimate logins are never throttled. */
export function failureLimiter(opts: { windowMs: number; max: number }) {
  const store = buckets(opts.windowMs);
  return {
    check(key: string) {
      const b = store.get(key);
      if (b.count >= opts.max) {
        const mins = Math.ceil((b.reset - Date.now()) / 60000);
        throw new HttpError(429, `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
      }
    },
    fail: (key: string) => void store.get(key).count++,
    reset: (key: string) => void store.delete(key),
  };
}

function isPrivateIPv4(ip: string) {
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function isPrivateAddress(ip: string) {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  const v6 = ip.toLowerCase();
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith('ff');
}

const isOwnInbox = (u: URL, projectId: string) =>
  u.origin === new URL(internalUrl).origin && u.pathname === `/api/inbox/${projectId}`;

/** Rejects webhook targets that resolve to loopback, private, link-local or metadata addresses. */
export async function assertSafeWebhookUrl(raw: string, projectId: string) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new HttpError(400, 'Webhook URL is not a valid URL');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new HttpError(400, 'Webhook URL must use http or https');
  if (isOwnInbox(u, projectId) || env.allowPrivateWebhooks) return;
  if (u.username || u.password) throw new HttpError(400, 'Webhook URL must not contain credentials');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  let addresses: string[];
  if (net.isIP(host)) addresses = [host];
  else {
    try {
      addresses = (await dns.lookup(host, { all: true })).map((a) => a.address);
    } catch {
      throw new HttpError(400, `Webhook host "${host}" could not be resolved`);
    }
  }
  if (!addresses.length || addresses.some(isPrivateAddress)) {
    throw new HttpError(400, 'Webhook URL must point to a public internet address');
  }
}

export const maskSecret = (s: string) => (s.length > 12 ? `${s.slice(0, s.indexOf('_') + 1)}••••••••${s.slice(-4)}` : '••••••••');
