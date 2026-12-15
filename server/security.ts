import crypto from 'crypto';
import path from 'path';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const HMAC_OFFLINE_SECRET =
  process.env.HMAC_OFFLINE_SECRET && process.env.HMAC_OFFLINE_SECRET.trim().length >= 16
    ? process.env.HMAC_OFFLINE_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(token).digest('hex');
}

export function hashOtp(otp: string): string {
  return crypto.createHash('sha256').update(otp).digest('hex');
}

export function signOfflineAllowance(payload: {
  store_id: string;
  max_offline_rolls: number;
  ledger_version: number;
  expires_at: string;
}): string {
  const canonical = `${payload.store_id}|${payload.max_offline_rolls}|${payload.ledger_version}|${payload.expires_at}`;
  return crypto.createHmac('sha256', HMAC_OFFLINE_SECRET).update(canonical).digest('hex');
}

export function verifyOfflineAllowanceSignature(payload: {
  store_id: string;
  max_offline_rolls: number;
  ledger_version: number;
  expires_at: string;
  signature: string;
}): boolean {
  const expected = signOfflineAllowance(payload);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(String(payload.signature || ''), 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isPathInsideDir(resolvedPath: string, baseDir: string): boolean {
  const normalizedBase = path.resolve(baseDir);
  const normalizedTarget = path.resolve(resolvedPath);
  return normalizedTarget.startsWith(normalizedBase + path.sep);
}

interface RateBucket {
  attempts: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function checkRateLimit(key: string, maxAttempts = 8, windowMs = 10 * 60 * 1000): {
  allowed: boolean;
  retryAfterSec: number;
} {
  const now = Date.now();
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { attempts: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (existing.attempts >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.attempts += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function resetRateLimit(key: string): void {
  rateBuckets.delete(key);
}

export function maskStoreName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts
    .map((part, idx) => {
      if (idx === 0 && part.length > 2) return part;
      if (part.length <= 2) return '*'.repeat(part.length);
      return part[0] + '*'.repeat(Math.min(4, part.length - 1));
    })
    .join(' ');
}
