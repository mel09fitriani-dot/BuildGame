import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, DAY } from './harness.js';

let h;
before(async () => { h = await startServer(); });
after(async () => { await h.close(); });

const sp = async (s) => (await h.call('GET', '/me', { token: s.token })).body.sp;
const xp = async (s) => (await h.call('GET', '/me', { token: s.token })).body.xp;

test('auth: wrong password rejected, role separation enforced', async () => {
  await h.makeStudent('amel');
  assert.equal((await h.call('POST', '/auth/login', { body: { username: 'amel', password: 'nope-nope' } })).status, 401);
  const s = await h.login('amel', 'studentpass1');
  assert.equal((await h.call('GET', '/admin/students', { token: s })).status, 403, 'student must not reach admin API');
  assert.equal((await h.call('GET', '/admin/students')).status, 401, 'anonymous must not reach admin API');
  assert.equal((await h.call('GET', '/admin/students', { token: h.adminToken })).status, 200);
  assert.equal((await h.call('POST', '/sync/session', { token: h.adminToken, body: {} })).status, 403, 'admin is not a student');
});

test('auth: tampered token is rejected', async () => {
  const s = await h.makeStudent('tamper1');
  const [body, sig] = s.token.split('.');
  const forged = Buffer.from(JSON.stringify({ sub: 'admin-1', role: 'admin', exp: Date.now() + 1e9 })).toString('base64url');
  assert.equal((await h.call('GET', '/admin/students', { token: `${forged}.${sig}` })).status, 401);
  assert.equal((await h.call('GET', '/me', { token: `${body}.AAAA` })).status, 401);
});

test('auth: 5 bad logins lock the account for a while', async () => {
  await h.makeStudent('locky');
  for (let i = 0; i < 5; i++) await h.call('POST', '/auth/login', { body: { username: 'locky', password: 'wrongwrong' } });
  const r = await h.call('POST', '/auth/login', { body: { username: 'locky', password: 'studentpass1' } });
  assert.equal(r.status, 429);
});

test('quiz: server recomputes points from its own answer key', async () => {
  const s = await h.makeStudent('budi');
  const payload = h.sessionFor({ module: 'brain', count: 4, correct: 3 });
  const r = await h.call('POST', '/sync/session', { token: s.token, body: payload });
  assert.equal(r.status, 200);
  assert.equal(r.body.correct, 3);
  assert.equal(r.body.spAwarded, 3 * 2, '2 SP per correct answer');
  assert.ok(r.body.xpAwarded > 0);
  assert.equal(await sp(s), 6);
});

test('quiz: client cannot inject a score field or other-grade questions', async () => {
  const s = await h.makeStudent('cheater');
  const p = h.sessionFor({ module: 'brain', count: 4, correct: 0 });
  p.score = 9999; p.spAwarded = 9999; p.correct = 4;
  const r = await h.call('POST', '/sync/session', { token: s.token, body: p });
  assert.equal(r.body.correct, 0);
  assert.equal(r.body.spAwarded, 0);
  const senior = h.sessionFor({ grade: 'SMA11', module: 'brain', count: 2 });
  assert.equal((await h.call('POST', '/sync/session', { token: s.token, body: senior })).status, 403, 'grade mismatch');
  const mixedUp = h.sessionFor({ module: 'brain', count: 2 });
  mixedUp.module = 'science';
  assert.equal((await h.call('POST', '/sync/session', { token: s.token, body: mixedUp })).status, 400, 'module mismatch');
});

test('sync: replaying the same session never pays twice', async () => {
  const s = await h.makeStudent('replay');
  const p = h.sessionFor({ module: 'science', count: 4 });
  const a = await h.call('POST', '/sync/session', { token: s.token, body: p });
  const before = await sp(s);
  const b = await h.call('POST', '/sync/session', { token: s.token, body: p });
  const c = await h.call('POST', '/sync/session', { token: s.token, body: p });
  assert.equal(b.body.replay, true);
  assert.equal(b.body.spAwarded, a.body.spAwarded, 'replay returns the original result');
  assert.equal(await sp(s), before);
  assert.equal(c.status, 200);
  const txCount = h.db.prepare('SELECT COUNT(*) AS n FROM point_transactions WHERE user_id=?').get(s.id).n;
  await h.call('POST', '/sync/session', { token: s.token, body: p });
  assert.equal(h.db.prepare('SELECT COUNT(*) AS n FROM point_transactions WHERE user_id=?').get(s.id).n, txCount);
});

test('anti-farming: repeating the same questions inside the window pays nothing', async () => {
  const s = await h.makeStudent('farmer');
  const first = await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'english', count: 4 }) });
  assert.equal(first.body.spAwarded, 8);
  const again = await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'english', count: 4 }) });
  assert.equal(again.body.spAwarded, 0);
  assert.equal(again.body.xpAwarded, 0);
  // after the repeat window the same questions pay again
  h.clock.now += 8 * DAY;
  const later = await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'english', count: 4, finishedAt: h.clock.now }) });
  assert.equal(later.body.spAwarded, 8);
  h.clock.now -= 8 * DAY;
});

test('anti-farming: impossibly fast sessions are flagged and earn nothing', async () => {
  const s = await h.makeStudent('speedy');
  const p = h.sessionFor({ module: 'history', count: 4, secondsPer: 0.2 });
  const r = await h.call('POST', '/sync/session', { token: s.token, body: p });
  assert.equal(r.body.flagged, true);
  assert.equal(r.body.spAwarded, 0);
  assert.equal(await sp(s), 0);
});

test('anti-farming: future-dated and very old sessions are rejected', async () => {
  const s = await h.makeStudent('timelord');
  const future = h.sessionFor({ module: 'money', count: 2, finishedAt: h.clock.now + 3600_000 });
  assert.equal((await h.call('POST', '/sync/session', { token: s.token, body: future })).status, 400);
  const old = h.sessionFor({ module: 'money', count: 2, finishedAt: h.clock.now - 30 * DAY });
  assert.equal((await h.call('POST', '/sync/session', { token: s.token, body: old })).status, 422);
});

test('bonuses: daily quiz pays once per day; chapter once ever', async () => {
  const s = await h.makeStudent('bonus');
  const d1 = await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'mixed', kind: 'daily', count: 5, correct: 0 }) });
  assert.equal(d1.body.awards.filter((a) => a.reason === 'daily_quiz' && a.kind === 'SP')[0].amount, 10);
  const d2 = await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'mixed', kind: 'daily', count: 5, correct: 0, skip: 5 }) });
  assert.equal(d2.body.awards.filter((a) => a.reason === 'daily_quiz').length, 0, 'second daily quiz same day pays no bonus');
  const c1 = await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'science', kind: 'chapter', chapterId: 'science-ch1', count: 4 }) });
  assert.ok(c1.body.awards.some((a) => a.reason === 'chapter_complete' && a.amount === 30));
  h.clock.now += 10 * DAY;
  const c2 = await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'science', kind: 'chapter', chapterId: 'science-ch1', count: 4, finishedAt: h.clock.now }) });
  assert.ok(!c2.body.awards.some((a) => a.reason === 'chapter_complete'), 'same chapter never pays twice');
  h.clock.now -= 10 * DAY;
});

test('daily cap: correct-answer SP stops at the configured cap', async () => {
  await h.call('PUT', '/admin/config', { token: h.adminToken, body: { daily_correct_sp_cap: 10 } });
  const s = await h.makeStudent('capped');
  const r1 = await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'brain', count: 4 }) });
  assert.equal(r1.body.spAwarded, 8);
  const r2 = await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'science', count: 4 }) });
  assert.equal(r2.body.spAwarded, 2, 'only 2 SP of headroom was left today');
  await h.call('PUT', '/admin/config', { token: h.adminToken, body: { daily_correct_sp_cap: 60 } });
});

test('streak: five consecutive active days pay 50 SP once', async () => {
  const s = await h.makeStudent('streaker');
  let total = 0;
  const base = h.clock.now;
  for (let d = 0; d < 5; d++) {
    const t = base + d * DAY;
    h.clock.now = t; // the server clock moves with the student's days
    const r = await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'mixed', kind: 'daily', count: 5, finishedAt: t, skip: d * 5 % 15 }) });
    assert.equal(r.status, 200);
    total += r.body.awards.filter((a) => a.reason === 'streak_5' && a.kind === 'SP').reduce((x, a) => x + a.amount, 0);
  }
  assert.equal(total, 50);
  h.clock.now = base;
});

test('ledger: transactions can never be edited or deleted', async () => {
  const s = await h.makeStudent('ledgerguy');
  await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'mystery', count: 4 }) });
  assert.throws(() => h.db.prepare('UPDATE point_transactions SET amount = 999999 WHERE user_id=?').run(s.id), /append-only/);
  assert.throws(() => h.db.prepare('DELETE FROM point_transactions WHERE user_id=?').run(s.id), /append-only/);
  assert.throws(() => h.db.prepare('DELETE FROM audit_log').run(), /append-only/);
});

test('admin adjustments need a reason, are audited, and cannot overdraw', async () => {
  const s = await h.makeStudent('adjusted');
  const noReason = await h.call('POST', '/admin/points/adjust', { token: h.adminToken, body: { userId: s.id, kind: 'SP', amount: 100, reason: '' } });
  assert.equal(noReason.status, 400);
  const ok = await h.call('POST', '/admin/points/adjust', { token: h.adminToken, body: { userId: s.id, kind: 'SP', amount: 100, reason: 'Olympiad prize verified by teacher' } });
  assert.equal(ok.status, 200);
  assert.equal(await sp(s), 100);
  const overdraw = await h.call('POST', '/admin/points/adjust', { token: h.adminToken, body: { userId: s.id, kind: 'SP', amount: -500, reason: 'Correction test' } });
  assert.equal(overdraw.status, 409);
  const audit = h.db.prepare(`SELECT * FROM audit_log WHERE action='points.adjust' AND target=?`).all(s.id);
  assert.equal(audit.length, 1);
  assert.match(audit[0].detail, /Olympiad/);
  assert.equal((await h.call('POST', '/admin/points/adjust', { token: s.token, body: { userId: s.id, kind: 'SP', amount: 1000, reason: 'self-serve please' } })).status, 403, 'students cannot adjust their own points');
});

async function fund(s, amount) {
  const r = await h.call('POST', '/admin/points/adjust', { token: h.adminToken, body: { userId: s.id, kind: 'SP', amount, reason: 'Test funding for redemption' } });
  assert.equal(r.status, 200);
}

test('redemption: full workflow deducts points exactly once, only after payment confirmation', async () => {
  const s = await h.makeStudent('rich1');
  await fund(s, 1200);
  const req = await h.call('POST', '/rewards/redeem', { token: s.token, body: { tierSp: 1000 } });
  assert.equal(req.status, 200);
  assert.equal(req.body.rupiah, 10000, '1,000 SP = Rp10,000');
  assert.equal(await sp(s), 1200, 'balance unchanged while pending');
  const info = await h.call('GET', '/rewards/info', { token: s.token });
  assert.equal(info.body.spAvailable, 200, 'requested SP is reserved so it cannot be double-requested');

  const id = req.body.id;
  assert.equal((await h.call('POST', `/admin/redemptions/${id}/pay`, { token: h.adminToken, body: { paymentRef: 'CASH-001' } })).status, 409, 'cannot pay before approval');
  assert.equal((await h.call('POST', `/admin/redemptions/${id}/approve`, { token: h.adminToken })).status, 200);
  assert.equal(await sp(s), 1200, 'still not deducted after approval');
  assert.equal((await h.call('POST', `/admin/redemptions/${id}/pay`, { token: h.adminToken, body: {} })).status, 400, 'payment reference required');
  assert.equal((await h.call('POST', `/admin/redemptions/${id}/pay`, { token: h.adminToken, body: { paymentRef: 'CASH-001' } })).status, 200);
  assert.equal(await sp(s), 200, 'deducted after payment confirmation');
  assert.equal((await h.call('POST', `/admin/redemptions/${id}/pay`, { token: h.adminToken, body: { paymentRef: 'CASH-001' } })).status, 409, 'second payment attempt fails');
  assert.equal(await sp(s), 200, 'never deducted twice');
  const debits = h.db.prepare(`SELECT COUNT(*) AS n FROM point_transactions WHERE ref_id=? AND amount<0`).get(id).n;
  assert.equal(debits, 1);
  assert.equal((await h.call('POST', `/admin/redemptions/${id}/approve`, { token: s.token })).status, 403, 'students cannot approve');
});

test('redemption: guardian consent, balance, tier and single-open-request rules', async () => {
  const noConsent = await h.makeStudent('noguardian', 'SMP9', false);
  await fund(noConsent, 2000);
  assert.equal((await h.call('POST', '/rewards/redeem', { token: noConsent.token, body: { tierSp: 1000 } })).body.error, 'guardian_consent_required');

  const s = await h.makeStudent('rich2');
  assert.equal((await h.call('POST', '/rewards/redeem', { token: s.token, body: { tierSp: 1000 } })).body.error, 'insufficient_balance');
  await fund(s, 3000);
  assert.equal((await h.call('POST', '/rewards/redeem', { token: s.token, body: { tierSp: 1234 } })).body.error, 'bad_tier');
  assert.equal((await h.call('POST', '/rewards/redeem', { token: s.token, body: { tierSp: 1000 } })).status, 200);
  assert.equal((await h.call('POST', '/rewards/redeem', { token: s.token, body: { tierSp: 1000 } })).body.error, 'open_request');
});

test('redemption: rejection frees the points and needs a reason', async () => {
  const s = await h.makeStudent('rich3');
  await fund(s, 1000);
  const id = (await h.call('POST', '/rewards/redeem', { token: s.token, body: { tierSp: 1000 } })).body.id;
  assert.equal((await h.call('POST', `/admin/redemptions/${id}/reject`, { token: h.adminToken, body: {} })).status, 400);
  assert.equal((await h.call('POST', `/admin/redemptions/${id}/reject`, { token: h.adminToken, body: { reason: 'Guardian did not confirm' } })).status, 200);
  assert.equal((await h.call('GET', '/rewards/info', { token: s.token })).body.spAvailable, 1000);
  assert.equal(await sp(s), 1000);
});

test('budget: monthly budget blocks approvals; student monthly limit blocks requests; rate is configurable', async () => {
  // Earlier tests already committed money this month, so set the budget relative to that.
  const committed = (await h.call('GET', '/admin/overview', { token: h.adminToken })).body.rupiahCommittedThisMonth;
  await h.call('PUT', '/admin/config', { token: h.adminToken, body: { monthly_budget_rupiah: committed + 15000, student_monthly_limit_rupiah: 100000 } });
  const a = await h.makeStudent('budgetA'); const b = await h.makeStudent('budgetB');
  await fund(a, 1000); await fund(b, 1000);
  const ra = (await h.call('POST', '/rewards/redeem', { token: a.token, body: { tierSp: 1000 } })).body.id;
  const rb = (await h.call('POST', '/rewards/redeem', { token: b.token, body: { tierSp: 1000 } })).body.id;
  assert.equal((await h.call('POST', `/admin/redemptions/${ra}/approve`, { token: h.adminToken })).status, 200);
  const over = await h.call('POST', `/admin/redemptions/${rb}/approve`, { token: h.adminToken });
  assert.equal(over.status, 409);
  assert.equal(over.body.error, 'budget_exceeded');
  assert.equal((await h.call('GET', '/admin/overview', { token: h.adminToken })).body.budgetRemainingRupiah, 5000);

  await h.call('PUT', '/admin/config', { token: h.adminToken, body: { monthly_budget_rupiah: 500000, student_monthly_limit_rupiah: 15000 } });
  const c = await h.makeStudent('limitC');
  await fund(c, 5000);
  const tooBig = await h.call('POST', '/rewards/redeem', { token: c.token, body: { tierSp: 2500 } });
  assert.equal(tooBig.status, 409);
  assert.equal(tooBig.body.error, 'student_limit', 'Rp25,000 exceeds the Rp15,000 per-student monthly limit');
  assert.equal((await h.call('POST', '/rewards/redeem', { token: c.token, body: { tierSp: 1000 } })).status, 200, 'Rp10,000 fits under the limit');
  await h.call('PUT', '/admin/config', { token: h.adminToken, body: { student_monthly_limit_rupiah: 100000 } });
});

test('config: conversion rate can be changed by admin only and applies to new requests', async () => {
  await h.call('PUT', '/admin/config', { token: h.adminToken, body: { rupiah_per_1000_sp: 8000, student_monthly_limit_rupiah: 100000, monthly_budget_rupiah: 500000 } });
  const s = await h.makeStudent('rate1');
  await fund(s, 1000);
  const r = await h.call('POST', '/rewards/redeem', { token: s.token, body: { tierSp: 1000 } });
  assert.equal(r.body.rupiah, 8000);
  assert.equal((await h.call('PUT', '/admin/config', { token: s.token, body: { rupiah_per_1000_sp: 1 } })).status, 403);
  assert.equal((await h.call('PUT', '/admin/config', { token: h.adminToken, body: { rupiah_per_1000_sp: -5 } })).status, 400);
  assert.equal((await h.call('PUT', '/admin/config', { token: h.adminToken, body: { questions_version: 99 } })).status, 400, 'internal settings are not editable');
  await h.call('PUT', '/admin/config', { token: h.adminToken, body: { rupiah_per_1000_sp: 10000 } });
});

test('content: admin can add questions without code changes; invalid uploads are rejected whole', async () => {
  const v0 = (await h.call('GET', '/admin/config', { token: h.adminToken })).body.questions_version;
  const good = { id: 'BR-SMP-900', module: 'brain', subject: 'Mathematics', grade: 'SMP9', difficulty: 1, text: 'Hasil 2 + 2 adalah ...', options: ['3', '4', '5', '6'], correctIndex: 1, explanation: '2 + 2 = 4.', points: 10 };
  const bad = { ...good, id: 'BR-SMP-901', correctIndex: 7 };
  const rBad = await h.call('POST', '/admin/questions/import', { token: h.adminToken, body: { questions: [good, bad] } });
  assert.equal(rBad.status, 400);
  assert.equal(h.db.prepare(`SELECT COUNT(*) AS n FROM questions WHERE id='BR-SMP-900'`).get().n, 0, 'nothing imported on error');
  const rOk = await h.call('POST', '/admin/questions/import', { token: h.adminToken, body: { questions: [good] } });
  assert.equal(rOk.status, 201);
  assert.equal(rOk.body.version, v0 + 1);
  const s = await h.makeStudent('bundle1');
  const bundle = (await h.call('GET', '/questions', { token: s.token })).body;
  assert.ok(bundle.questions.some((q) => q.id === 'BR-SMP-900'));
  assert.ok(bundle.questions.every((q) => q.grade === 'SMP9'), 'student only receives own grade');
  assert.equal((await h.call('GET', '/questions/version', { token: s.token })).body.version, bundle.version);
});

test('analytics: student report has accuracy, subjects, weekly progress', async () => {
  const s = await h.makeStudent('analytic');
  await h.call('POST', '/sync/session', { token: s.token, body: h.sessionFor({ module: 'brain', count: 4, correct: 1 }) });
  const r = await h.call('GET', `/admin/students/${s.id}`, { token: h.adminToken });
  assert.equal(r.status, 200);
  assert.equal(r.body.analytics.answers, 4);
  assert.equal(r.body.analytics.accuracy, 25);
  assert.ok(r.body.analytics.weekly.length >= 1);
  assert.ok(r.body.analytics.subjects.length >= 1);
});
