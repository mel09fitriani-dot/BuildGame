import { HttpError, uuid, dayKey } from './util.js';
import { DEFAULT_CONFIG, CONFIG_VALIDATORS } from './rules.js';

/** Run fn inside an IMMEDIATE transaction (serialises writers; rolls back on throw). */
export function inTx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    throw e;
  }
}

export function getConfig(db) {
  const cfg = { ...DEFAULT_CONFIG };
  for (const row of db.prepare('SELECT key, value FROM config').all()) {
    try {
      cfg[row.key] = JSON.parse(row.value);
    } catch {
      /* keep default */
    }
  }
  return cfg;
}

export function setConfig(db, updates, actorId, nowMs) {
  const keys = Object.keys(updates);
  if (keys.length === 0) throw new HttpError(400, 'No settings supplied', 'bad_request');
  for (const k of keys) {
    const check = CONFIG_VALIDATORS[k];
    if (!check) throw new HttpError(400, `Setting "${k}" cannot be changed`, 'bad_setting');
    if (!check(updates[k])) throw new HttpError(400, `Invalid value for "${k}"`, 'bad_setting');
  }
  inTx(db, () => {
    const before = getConfig(db);
    const up = db.prepare(
      'INSERT INTO config(key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
    );
    for (const k of keys) up.run(k, JSON.stringify(updates[k]), nowMs);
    audit(db, actorId, 'config.update', null, { before: pick(before, keys), after: updates }, nowMs);
  });
  return getConfig(db);
}

const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

export function audit(db, actorId, action, target, detail, nowMs) {
  db.prepare('INSERT INTO audit_log(id,actor_id,action,target,detail,created_at) VALUES (?,?,?,?,?,?)').run(
    uuid(),
    actorId ?? null,
    action,
    target ?? null,
    detail === undefined ? null : JSON.stringify(detail),
    nowMs,
  );
}

export function balance(db, userId, kind) {
  return db
    .prepare('SELECT COALESCE(SUM(amount),0) AS b FROM point_transactions WHERE user_id=? AND kind=?')
    .get(userId, kind).b;
}

/**
 * Append one ledger row. Idempotent: a repeated idempotency key is a no-op and
 * returns { duplicate: true }. Must be called inside inTx() by callers that
 * write several rows. Spending SP can never take the balance below zero.
 */
export function addTx(db, { userId, kind, amount, reason, refType, refId, key, actorId, nowMs }) {
  if (!Number.isInteger(amount) || amount === 0) throw new HttpError(400, 'Invalid amount', 'bad_amount');
  if (kind !== 'XP' && kind !== 'SP') throw new HttpError(400, 'Invalid kind', 'bad_kind');
  if (!key) throw new HttpError(500, 'Missing idempotency key', 'internal');
  if (amount < 0 && balance(db, userId, kind) + amount < 0) {
    throw new HttpError(409, 'Insufficient balance', 'insufficient_balance');
  }
  const id = uuid();
  const res = db
    .prepare(
      `INSERT INTO point_transactions(id,user_id,kind,amount,reason,ref_type,ref_id,idempotency_key,actor_id,day_key,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(idempotency_key) DO NOTHING`,
    )
    .run(id, userId, kind, amount, reason, refType ?? null, refId ?? null, key, actorId ?? null, dayKey(nowMs), nowMs);
  if (res.changes === 0) return { duplicate: true, id: null };
  return { duplicate: false, id };
}
