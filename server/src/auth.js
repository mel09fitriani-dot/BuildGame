import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import { HttpError } from './util.js';

const TOKEN_TTL_MS = 30 * 24 * 3600 * 1000; // long-lived so offline students stay signed in

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(expected, actual);
}

const b64 = (buf) => Buffer.from(buf).toString('base64url');

export function signToken(secret, user, nowMs) {
  const body = b64(JSON.stringify({ sub: user.id, role: user.role, exp: nowMs + TOKEN_TTL_MS }));
  const sig = b64(createHmac('sha256', secret).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyToken(secret, token, nowMs) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = createHmac('sha256', secret).update(body).digest();
  let given;
  try {
    given = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < nowMs) return null;
    return payload;
  } catch {
    return null;
  }
}

export function validatePasswordStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 128) {
    throw new HttpError(400, 'Password must be 8-128 characters', 'weak_password');
  }
}

/** Tiny in-memory login throttle: 5 failures per username => 5 minute lock. */
export class LoginThrottle {
  constructor() {
    this.fails = new Map();
  }
  check(username, nowMs) {
    const e = this.fails.get(username.toLowerCase());
    if (e && e.lockedUntil > nowMs) throw new HttpError(429, 'Too many attempts. Try again later.', 'locked');
  }
  failure(username, nowMs) {
    const k = username.toLowerCase();
    const e = this.fails.get(k) || { n: 0, lockedUntil: 0 };
    e.n += 1;
    if (e.n >= 5) {
      e.lockedUntil = nowMs + 5 * 60 * 1000;
      e.n = 0;
    }
    this.fails.set(k, e);
  }
  success(username) {
    this.fails.delete(username.toLowerCase());
  }
}
