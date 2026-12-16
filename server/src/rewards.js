import { addTx, audit, balance, getConfig, inTx } from './ledger.js';
import { HttpError, uuid, monthRangeMs } from './util.js';

const OPEN = ['pending', 'approved'];

export const rupiahFor = (cfg, sp) => Math.round((sp / 1000) * cfg.rupiah_per_1000_sp);

/** SP not already promised to an open (pending/approved, unpaid) redemption. */
export function availableSp(db, userId) {
  const reserved = db
    .prepare(`SELECT COALESCE(SUM(sp_amount),0) AS s FROM redemptions WHERE user_id=? AND status IN ('pending','approved')`)
    .get(userId).s;
  return balance(db, userId, 'SP') - reserved;
}

function committedRupiah(db, nowMs, userId) {
  const [start, end] = monthRangeMs(nowMs);
  const base = `SELECT COALESCE(SUM(rupiah),0) AS r FROM redemptions WHERE status IN ('pending','approved','paid') AND requested_at >= ? AND requested_at < ?`;
  return userId
    ? db.prepare(base + ' AND user_id=?').get(start, end, userId).r
    : db.prepare(`SELECT COALESCE(SUM(rupiah),0) AS r FROM redemptions WHERE status IN ('approved','paid') AND decided_at >= ? AND decided_at < ?`).get(start, end).r;
}

export function rewardInfo(db, user, nowMs) {
  const cfg = getConfig(db);
  return {
    rupiahPer1000Sp: cfg.rupiah_per_1000_sp,
    tiers: cfg.redemption_tiers_sp.map((sp) => ({ sp, rupiah: rupiahFor(cfg, sp) })),
    spBalance: balance(db, user.id, 'SP'),
    spAvailable: availableSp(db, user.id),
    guardianConsent: !!user.guardian_consent,
    studentMonthlyLimitRupiah: cfg.student_monthly_limit_rupiah,
    studentMonthlyUsedRupiah: committedRupiah(db, nowMs, user.id),
  };
}

export function requestRedemption(db, user, tierSp, nowMs) {
  if (user.role !== 'student') throw new HttpError(403, 'Students only', 'forbidden');
  const cfg = getConfig(db);
  return inTx(db, () => {
    if (!user.guardian_consent) {
      throw new HttpError(403, 'A guardian must be informed and consent must be recorded by the administrator first', 'guardian_consent_required');
    }
    if (!cfg.redemption_tiers_sp.includes(tierSp)) throw new HttpError(400, 'Not a valid redemption tier', 'bad_tier');
    const open = db.prepare(`SELECT 1 FROM redemptions WHERE user_id=? AND status IN ('pending','approved')`).get(user.id);
    if (open) throw new HttpError(409, 'You already have an open redemption request', 'open_request');
    if (availableSp(db, user.id) < tierSp) throw new HttpError(409, 'Not enough verified Smart Points', 'insufficient_balance');
    const rupiah = rupiahFor(cfg, tierSp);
    if (committedRupiah(db, nowMs, user.id) + rupiah > cfg.student_monthly_limit_rupiah) {
      throw new HttpError(409, 'Monthly redemption limit reached', 'student_limit');
    }
    const id = uuid();
    db.prepare(
      `INSERT INTO redemptions(id,user_id,sp_amount,rupiah,rate_rupiah_per_1000_sp,status,requested_at) VALUES (?,?,?,?,?,'pending',?)`,
    ).run(id, user.id, tierSp, rupiah, cfg.rupiah_per_1000_sp, nowMs);
    audit(db, user.id, 'redemption.request', id, { sp: tierSp, rupiah }, nowMs);
    return getRedemption(db, id);
  });
}

export function getRedemption(db, id) {
  return db.prepare('SELECT * FROM redemptions WHERE id=?').get(id);
}

function transition(db, id, from, to, fields, nowMs) {
  const sets = Object.keys(fields).map((k) => `${k}=?`).join(', ');
  const res = db
    .prepare(`UPDATE redemptions SET status=?, ${sets} WHERE id=? AND status IN (${from.map(() => '?').join(',')})`)
    .run(to, ...Object.values(fields), id, ...from);
  if (res.changes !== 1) throw new HttpError(409, `Request is not in a state that allows this action`, 'bad_state');
}

function mustAdmin(admin) {
  if (!admin || admin.role !== 'admin') throw new HttpError(403, 'Administrators only', 'forbidden');
}

export function approveRedemption(db, admin, id, nowMs) {
  mustAdmin(admin);
  const cfg = getConfig(db);
  return inTx(db, () => {
    const r = getRedemption(db, id);
    if (!r) throw new HttpError(404, 'Request not found', 'not_found');
    if (r.status !== 'pending') throw new HttpError(409, 'Request is not pending', 'bad_state');
    if (committedRupiah(db, nowMs) + r.rupiah > cfg.monthly_budget_rupiah) {
      throw new HttpError(409, 'Monthly reward budget would be exceeded', 'budget_exceeded');
    }
    if (balance(db, r.user_id, 'SP') < r.sp_amount) throw new HttpError(409, 'Student no longer has enough Smart Points', 'insufficient_balance');
    transition(db, id, ['pending'], 'approved', { decided_by: admin.id, decided_at: nowMs }, nowMs);
    audit(db, admin.id, 'redemption.approve', id, { rupiah: r.rupiah }, nowMs);
    return getRedemption(db, id);
  });
}

export function rejectRedemption(db, admin, id, reason, nowMs) {
  mustAdmin(admin);
  if (typeof reason !== 'string' || reason.trim().length < 3) throw new HttpError(400, 'A rejection reason is required', 'reason_required');
  return inTx(db, () => {
    if (!getRedemption(db, id)) throw new HttpError(404, 'Request not found', 'not_found');
    transition(db, id, ['pending', 'approved'], 'rejected', { decided_by: admin.id, decided_at: nowMs, reject_reason: reason.trim() }, nowMs);
    audit(db, admin.id, 'redemption.reject', id, { reason: reason.trim() }, nowMs);
    return getRedemption(db, id);
  });
}

/**
 * Admin confirms that the money was actually handed over (outside this app —
 * V1 never moves money automatically). Only now are the points deducted, and
 * the debit's idempotency key `redeem:<id>` guarantees it happens exactly once.
 */
export function payRedemption(db, admin, id, paymentRef, nowMs) {
  mustAdmin(admin);
  if (typeof paymentRef !== 'string' || paymentRef.trim().length < 3) {
    throw new HttpError(400, 'A payment reference is required to confirm payment', 'payment_ref_required');
  }
  return inTx(db, () => {
    const r = getRedemption(db, id);
    if (!r) throw new HttpError(404, 'Request not found', 'not_found');
    if (r.status !== 'approved') throw new HttpError(409, 'Only approved requests can be marked paid', 'bad_state');
    const debit = addTx(db, {
      userId: r.user_id, kind: 'SP', amount: -r.sp_amount, reason: 'redemption_paid',
      refType: 'redemption', refId: id, key: `redeem:${id}`, actorId: admin.id, nowMs,
    });
    if (debit.duplicate) throw new HttpError(409, 'Points were already deducted for this request', 'already_debited');
    transition(db, id, ['approved'], 'paid', { payment_ref: paymentRef.trim(), paid_by: admin.id, paid_at: nowMs, debit_tx_id: debit.id }, nowMs);
    audit(db, admin.id, 'redemption.pay', id, { paymentRef: paymentRef.trim(), sp: r.sp_amount, rupiah: r.rupiah }, nowMs);
    return getRedemption(db, id);
  });
}

/** Manual point correction by an administrator: reason is mandatory, audited, and goes through the ledger. */
export function adjustPoints(db, admin, { userId, kind, amount, reason }, nowMs) {
  mustAdmin(admin);
  if (typeof reason !== 'string' || reason.trim().length < 5) throw new HttpError(400, 'A reason of at least 5 characters is required', 'reason_required');
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000) throw new HttpError(400, 'Invalid amount', 'bad_amount');
  return inTx(db, () => {
    const u = db.prepare(`SELECT id FROM users WHERE id=? AND role='student'`).get(userId);
    if (!u) throw new HttpError(404, 'Student not found', 'not_found');
    const adjId = uuid();
    const r = addTx(db, { userId, kind, amount, reason: `admin_adjustment: ${reason.trim().slice(0, 200)}`, refType: 'adjustment', refId: adjId, key: `adjust:${adjId}`, actorId: admin.id, nowMs });
    audit(db, admin.id, 'points.adjust', userId, { kind, amount, reason: reason.trim(), txId: r.id }, nowMs);
    return { txId: r.id, spBalance: balance(db, userId, 'SP'), xpBalance: balance(db, userId, 'XP') };
  });
}
