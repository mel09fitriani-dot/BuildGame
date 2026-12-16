import { balance, getConfig } from './ledger.js';
import { monthRangeMs, monthKey } from './util.js';

const MAX_SECONDS_PER_SESSION = 3600;
const pct = (c, n) => (n > 0 ? Math.round((c / n) * 1000) / 10 : 0);

export function studentAnalytics(db, userId) {
  const totals = db
    .prepare(
      `SELECT COUNT(*) AS sessions, COALESCE(SUM(total),0) AS answers, COALESCE(SUM(correct),0) AS correct,
              COALESCE(SUM(MIN(duration_sec, ${MAX_SECONDS_PER_SESSION})),0) AS seconds
       FROM quiz_sessions WHERE user_id=? AND flagged=0`,
    )
    .get(userId);
  const flagged = db.prepare('SELECT COUNT(*) AS n FROM quiz_sessions WHERE user_id=? AND flagged=1').get(userId).n;
  const byKind = db.prepare('SELECT kind, COUNT(*) AS n FROM quiz_sessions WHERE user_id=? AND flagged=0 GROUP BY kind').all(userId);

  const bySubject = db
    .prepare(
      `SELECT sa.module, sa.subject, COUNT(*) AS answers, SUM(sa.correct) AS correct
       FROM session_answers sa JOIN quiz_sessions s ON s.id=sa.session_id
       WHERE s.user_id=? AND s.flagged=0 GROUP BY sa.module, sa.subject`,
    )
    .all(userId)
    .map((r) => ({ ...r, accuracy: pct(r.correct, r.answers) }));
  const byModule = {};
  for (const r of bySubject) {
    const m = (byModule[r.module] ||= { module: r.module, answers: 0, correct: 0 });
    m.answers += r.answers;
    m.correct += r.correct;
  }
  const modules = Object.values(byModule).map((m) => ({ ...m, accuracy: pct(m.correct, m.answers) }));

  const weakSubjects = bySubject
    .filter((s) => s.answers >= 5 && s.accuracy < 70)
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, 3);

  const weekly = db
    .prepare(
      `SELECT week_key AS period, COUNT(*) AS sessions, SUM(total) AS answers, SUM(correct) AS correct,
              SUM(xp_awarded) AS xp, SUM(sp_awarded) AS sp
       FROM quiz_sessions WHERE user_id=? AND flagged=0 GROUP BY week_key ORDER BY week_key DESC LIMIT 8`,
    )
    .all(userId)
    .reverse()
    .map((r) => ({ ...r, accuracy: pct(r.correct, r.answers) }));
  const monthly = db
    .prepare(
      `SELECT substr(day_key,1,7) AS period, COUNT(*) AS sessions, SUM(total) AS answers, SUM(correct) AS correct,
              SUM(xp_awarded) AS xp, SUM(sp_awarded) AS sp
       FROM quiz_sessions WHERE user_id=? AND flagged=0 GROUP BY substr(day_key,1,7) ORDER BY period DESC LIMIT 6`,
    )
    .all(userId)
    .reverse()
    .map((r) => ({ ...r, accuracy: pct(r.correct, r.answers) }));

  return {
    learningSeconds: totals.seconds,
    quizCompletions: totals.sessions,
    answers: totals.answers,
    correct: totals.correct,
    accuracy: pct(totals.correct, totals.answers),
    flaggedSessions: flagged,
    byKind,
    modules,
    subjects: bySubject,
    weakSubjects,
    weekly,
    monthly,
  };
}

export function adminOverview(db, nowMs) {
  const cfg = getConfig(db);
  const [start, end] = monthRangeMs(nowMs);
  const students = db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role='student' AND active=1`).get().n;
  const active7 = db
    .prepare(`SELECT COUNT(DISTINCT user_id) AS n FROM quiz_sessions WHERE finished_at >= ?`)
    .get(nowMs - 7 * 86400000).n;
  const sess = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS a, COALESCE(SUM(correct),0) AS c FROM quiz_sessions WHERE flagged=0').get();
  const spIssued = db
    .prepare(`SELECT COALESCE(SUM(amount),0) AS s FROM point_transactions WHERE kind='SP' AND amount>0 AND created_at>=? AND created_at<?`)
    .get(start, end).s;
  const paid = db.prepare(`SELECT COALESCE(SUM(rupiah),0) AS r FROM redemptions WHERE status='paid' AND paid_at>=? AND paid_at<?`).get(start, end).r;
  const committed = db
    .prepare(`SELECT COALESCE(SUM(rupiah),0) AS r FROM redemptions WHERE status IN ('approved','paid') AND decided_at>=? AND decided_at<?`)
    .get(start, end).r;
  const pending = db.prepare(`SELECT COUNT(*) AS n FROM redemptions WHERE status='pending'`).get().n;
  const toPay = db.prepare(`SELECT COUNT(*) AS n FROM redemptions WHERE status='approved'`).get().n;
  return {
    month: monthKey(nowMs),
    students,
    activeLast7Days: active7,
    sessions: sess.n,
    overallAccuracy: pct(sess.c, sess.a),
    spIssuedThisMonth: spIssued,
    rupiahPaidThisMonth: paid,
    rupiahCommittedThisMonth: committed,
    monthlyBudgetRupiah: cfg.monthly_budget_rupiah,
    budgetRemainingRupiah: Math.max(0, cfg.monthly_budget_rupiah - committed),
    pendingRedemptions: pending,
    approvedAwaitingPayment: toPay,
  };
}

export function studentSnapshot(db, userId) {
  return { xp: balance(db, userId, 'XP'), sp: balance(db, userId, 'SP') };
}
