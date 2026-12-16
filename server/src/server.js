import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { openDb } from './db.js';
import { LoginThrottle, hashPassword, signToken, verifyPassword, verifyToken } from './auth.js';
import { HttpError } from './util.js';
import { balance, getConfig, setConfig } from './ledger.js';
import { processSession } from './sessions.js';
import { adjustPoints, approveRedemption, payRedemption, rejectRedemption, requestRedemption, rewardInfo } from './rewards.js';
import { createStudent, listStudents, profileSummary, publicUser, updateStudent } from './users.js';
import { adminOverview, studentAnalytics } from './analytics.js';
import { importQuestions, questionBundle } from './questions.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_HTML = () => readFileSync(path.join(HERE, '..', 'public', 'admin.html'));
const MAX_BODY = 512 * 1024;

export function createApp({ db, secret, now = () => Date.now() }) {
  if (!secret || secret.length < 16) throw new Error('A SMARTQUEST_SECRET of at least 16 characters is required');
  const throttle = new LoginThrottle();
  const routes = [];
  const route = (method, pattern, roles, fn) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    routes.push({ method, re, keys, roles, fn });
  };

  // ---------- public ----------
  route('POST', '/auth/login', null, ({ body, nowMs }) => {
    const { username, password } = body || {};
    if (typeof username !== 'string' || typeof password !== 'string') throw new HttpError(400, 'username and password required', 'bad_request');
    throttle.check(username, nowMs);
    const u = db.prepare('SELECT * FROM users WHERE username=?').get(username);
    // Same work and same message whether the user exists or not.
    const ok = u ? verifyPassword(password, u.password_hash) : (verifyPassword(password, 'scrypt$00$00'), false);
    if (!ok || !u.active) {
      throttle.failure(username, nowMs);
      throw new HttpError(401, 'Wrong username or password', 'bad_credentials');
    }
    throttle.success(username);
    return { token: signToken(secret, u, nowMs), user: publicUser(u) };
  });

  // ---------- student ----------
  route('GET', '/me', ['student', 'admin'], ({ user }) => profileSummary(db, user));
  route('GET', '/me/transactions', ['student'], ({ user, query }) => {
    const limit = Math.min(Number(query.get('limit')) || 50, 200);
    return db.prepare('SELECT id,kind,amount,reason,created_at FROM point_transactions WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?').all(user.id, limit);
  });
  route('GET', '/me/analytics', ['student'], ({ user }) => studentAnalytics(db, user.id));
  route('GET', '/questions', ['student'], ({ user }) => questionBundle(db, user.grade));
  route('GET', '/questions/version', ['student'], () => ({ version: getConfig(db).questions_version }));
  route('POST', '/sync/session', ['student'], ({ user, body, nowMs }) => {
    const result = processSession(db, user, body, nowMs);
    return { ...result, balances: { xp: balance(db, user.id, 'XP'), sp: balance(db, user.id, 'SP') } };
  });
  route('GET', '/rewards/info', ['student'], ({ user, nowMs }) => rewardInfo(db, user, nowMs));
  route('POST', '/rewards/redeem', ['student'], ({ user, body, nowMs }) => requestRedemption(db, user, body?.tierSp, nowMs));
  route('GET', '/rewards/mine', ['student'], ({ user }) =>
    db.prepare('SELECT id,sp_amount,rupiah,status,requested_at,decided_at,reject_reason,paid_at FROM redemptions WHERE user_id=? ORDER BY requested_at DESC').all(user.id));

  // ---------- admin ----------
  route('GET', '/admin/overview', ['admin'], ({ nowMs }) => adminOverview(db, nowMs));
  route('GET', '/admin/students', ['admin'], () => listStudents(db));
  route('POST', '/admin/students', ['admin'], ({ user, body, nowMs }) => createStudent(db, user, body, nowMs));
  route('PATCH', '/admin/students/:id', ['admin'], ({ user, params, body, nowMs }) => updateStudent(db, user, params.id, body || {}, nowMs));
  route('GET', '/admin/students/:id', ['admin'], ({ params }) => {
    const u = db.prepare(`SELECT * FROM users WHERE id=? AND role='student'`).get(params.id);
    if (!u) throw new HttpError(404, 'Student not found', 'not_found');
    return { profile: profileSummary(db, u), analytics: studentAnalytics(db, u.id) };
  });
  route('GET', '/admin/students/:id/transactions', ['admin'], ({ params, query }) => {
    const limit = Math.min(Number(query.get('limit')) || 100, 500);
    return db.prepare('SELECT id,kind,amount,reason,ref_type,ref_id,actor_id,created_at FROM point_transactions WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?').all(params.id, limit);
  });
  route('POST', '/admin/points/adjust', ['admin'], ({ user, body, nowMs }) => adjustPoints(db, user, body || {}, nowMs));
  route('GET', '/admin/redemptions', ['admin'], ({ query }) => {
    const status = query.get('status');
    const sql = `SELECT r.*, u.display_name, u.username, u.guardian_name, u.guardian_consent FROM redemptions r JOIN users u ON u.id=r.user_id`;
    return status
      ? db.prepare(sql + ' WHERE r.status=? ORDER BY r.requested_at DESC').all(status)
      : db.prepare(sql + ' ORDER BY r.requested_at DESC LIMIT 200').all();
  });
  route('POST', '/admin/redemptions/:id/approve', ['admin'], ({ user, params, nowMs }) => approveRedemption(db, user, params.id, nowMs));
  route('POST', '/admin/redemptions/:id/reject', ['admin'], ({ user, params, body, nowMs }) => rejectRedemption(db, user, params.id, body?.reason, nowMs));
  route('POST', '/admin/redemptions/:id/pay', ['admin'], ({ user, params, body, nowMs }) => payRedemption(db, user, params.id, body?.paymentRef, nowMs));
  route('GET', '/admin/config', ['admin'], () => getConfig(db));
  route('PUT', '/admin/config', ['admin'], ({ user, body, nowMs }) => setConfig(db, body || {}, user.id, nowMs));
  route('POST', '/admin/questions/import', ['admin'], ({ user, body, nowMs }) => importQuestions(db, body?.questions, user.id, nowMs));
  route('GET', '/admin/audit', ['admin'], ({ query }) =>
    db.prepare('SELECT * FROM audit_log ORDER BY created_at DESC, rowid DESC LIMIT ?').all(Math.min(Number(query.get('limit')) || 100, 500)));

  // ---------- plumbing ----------
  const SEC_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
  };
  const send = (res, status, data, extra = {}) => {
    const body = typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...SEC_HEADERS, ...extra });
    res.end(body);
  };

  const readBody = (req) =>
    new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) {
          reject(new HttpError(413, 'Body too large', 'too_large'));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => {
        if (!chunks.length) return resolve(undefined);
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(new HttpError(400, 'Invalid JSON', 'bad_json'));
        }
      });
      req.on('error', reject);
    });

  return async (req, res) => {
    const nowMs = now();
    try {
      const url = new URL(req.url, 'http://x');
      if (req.method === 'GET' && (url.pathname === '/admin' || url.pathname === '/admin/')) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          ...SEC_HEADERS,
          'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        });
        return res.end(ADMIN_HTML());
      }
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });

      const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
      if (!r) throw new HttpError(404, 'Not found', 'not_found');
      const m = url.pathname.match(r.re);
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));

      let user = null;
      if (r.roles) {
        const h = req.headers.authorization || '';
        const payload = h.startsWith('Bearer ') ? verifyToken(secret, h.slice(7), nowMs) : null;
        if (!payload) throw new HttpError(401, 'Sign in required', 'unauthorized');
        user = db.prepare('SELECT * FROM users WHERE id=?').get(payload.sub);
        if (!user || !user.active) throw new HttpError(401, 'Account unavailable', 'unauthorized');
        // Role comes from the database, never from the token.
        if (!r.roles.includes(user.role)) throw new HttpError(403, 'Not allowed for this role', 'forbidden');
      }
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : undefined;
      const out = r.fn({ user, params, query: url.searchParams, body, nowMs });
      return send(res, req.method === 'POST' && r.roles?.[0] === 'admin' && /students$|import$/.test(url.pathname) ? 201 : 200, out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) {
        return send(res, e.status, { error: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) });
      }
      console.error('Unhandled error', e);
      return send(res, 500, { error: 'internal', message: 'Something went wrong' });
    }
  };
}

// Run directly: node src/server.js
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const secret = process.env.SMARTQUEST_SECRET;
  if (!secret || secret.length < 16) {
    console.error('Set SMARTQUEST_SECRET (>=16 random characters) before starting.');
    process.exit(1);
  }
  const db = openDb(process.env.SMARTQUEST_DB || './smartquest.db');
  if (process.env.ADMIN_USER && process.env.ADMIN_PASSWORD && !db.prepare(`SELECT 1 FROM users WHERE role='admin'`).get()) {
    db.prepare(`INSERT INTO users(id,role,username,password_hash,display_name,grade,guardian_consent,active,created_at) VALUES (?,?,?,?,?,NULL,0,1,?)`).run(
      crypto.randomUUID(), 'admin', process.env.ADMIN_USER, hashPassword(process.env.ADMIN_PASSWORD), 'Administrator', Date.now(),
    );
    console.log(`Created admin "${process.env.ADMIN_USER}"`);
  }
  const port = Number(process.env.PORT) || 8080;
  http.createServer(createApp({ db, secret })).listen(port, () => console.log(`SMART QUEST server on :${port}  (admin dashboard: /admin)`));
}
