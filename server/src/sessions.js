import { MODULES, KINDS, SP, XP_BONUS } from './rules.js';
import { addTx, inTx, getConfig } from './ledger.js';
import { HttpError, uuid, dayKey, weekKey, previousDayKey } from './util.js';

const DAY_MS = 86400000;
const UUID_RE = /^[0-9a-fA-F-]{16,64}$/;
const CHAPTER_RE = /^(brain|english|science|history|money|mystery)-ch([1-9]|1\d|20)$/;

function validate(user, body, nowMs) {
  const bad = (m) => new HttpError(400, m, 'bad_session');
  if (!body || typeof body !== 'object') throw bad('Body required');
  const { clientSessionId, module, kind, grade, startedAt, finishedAt, answers, chapterId } = body;
  if (typeof clientSessionId !== 'string' || !UUID_RE.test(clientSessionId)) throw bad('clientSessionId invalid');
  if (!KINDS.includes(kind)) throw bad('kind invalid');
  if (module === 'mixed') {
    if (kind !== 'daily' && kind !== 'weekly') throw bad('mixed module only for daily/weekly');
  } else if (!MODULES.includes(module)) throw bad('module invalid');
  if (grade !== user.grade) throw new HttpError(403, 'Grade does not match account', 'grade_mismatch');
  if (!Number.isInteger(startedAt) || !Number.isInteger(finishedAt)) throw bad('timestamps invalid');
  if (startedAt > finishedAt) throw bad('startedAt after finishedAt');
  if (finishedAt > nowMs + 5 * 60 * 1000) throw bad('finishedAt is in the future');
  if (finishedAt < nowMs - 14 * DAY_MS) throw new HttpError(422, 'Session too old to sync', 'too_old');
  if (kind === 'chapter' && (typeof chapterId !== 'string' || !CHAPTER_RE.test(chapterId))) throw bad('chapterId invalid');
  if (kind === 'chapter' && module !== chapterId.split('-ch')[0]) throw bad('chapterId does not match module');
  if (!Array.isArray(answers) || answers.length < 1 || answers.length > 40) throw bad('answers must have 1-40 entries');
  const seen = new Set();
  for (const a of answers) {
    if (!a || typeof a.questionId !== 'string' || !Number.isInteger(a.chosenIndex) || a.chosenIndex < -1 || a.chosenIndex > 3) {
      throw bad('answer entry invalid');
    }
    if (seen.has(a.questionId)) throw bad('duplicate question in session');
    seen.add(a.questionId);
  }
}

/**
 * Validate a quiz session uploaded by the app and award points.
 * Points are ALWAYS recomputed here from the server's own answer key; the
 * client never sends a score. Replaying the same clientSessionId returns the
 * original result and awards nothing twice.
 */
export function processSession(db, user, body, nowMs) {
  if (user.role !== 'student') throw new HttpError(403, 'Students only', 'forbidden');
  validate(user, body, nowMs);
  const cfg = getConfig(db);

  return inTx(db, () => {
    const existing = db
      .prepare('SELECT result_json FROM quiz_sessions WHERE user_id=? AND client_session_id=?')
      .get(user.id, body.clientSessionId);
    if (existing) return { ...JSON.parse(existing.result_json), replay: true };

    const recent = db
      .prepare('SELECT COUNT(*) AS n FROM quiz_sessions WHERE user_id=? AND created_at > ?')
      .get(user.id, nowMs - 3600 * 1000).n;
    if (recent >= cfg.max_sessions_per_hour) throw new HttpError(429, 'Too many sessions, slow down', 'rate_limited');

    const qStmt = db.prepare('SELECT * FROM questions WHERE id=? AND active=1');
    const graded = [];
    for (const a of body.answers) {
      const q = qStmt.get(a.questionId);
      if (!q) throw new HttpError(400, `Unknown question ${a.questionId}`, 'unknown_question');
      if (q.grade !== user.grade) throw new HttpError(400, 'Question grade mismatch', 'grade_mismatch');
      if (body.module !== 'mixed' && q.module !== body.module) throw new HttpError(400, 'Question module mismatch', 'module_mismatch');
      graded.push({ q, chosen: a.chosenIndex, correct: a.chosenIndex === q.correct_index });
    }

    const total = graded.length;
    const correctCount = graded.filter((g) => g.correct).length;
    const accuracy = correctCount / total;
    const durationSec = Math.round((body.finishedAt - body.startedAt) / 1000);
    const day = dayKey(body.finishedAt);
    const wk = weekKey(body.finishedAt);

    // Plausibility: nobody answers faster than a human can read.
    let flagged = 0;
    let flagReason = null;
    if (durationSec < cfg.min_seconds_per_question * total) {
      flagged = 1;
      flagReason = 'too_fast';
    }

    const sessionId = uuid();
    const awards = [];
    let xp = 0;
    let sp = 0;
    const give = (kind, amount, reason, key) => {
      if (amount <= 0) return;
      const r = addTx(db, { userId: user.id, kind, amount, reason, refType: 'session', refId: sessionId, key, nowMs });
      if (!r.duplicate) {
        awards.push({ kind, amount, reason });
        if (kind === 'XP') xp += amount;
        else sp += amount;
      }
    };

    const rewardedIds = new Set();
    if (!flagged) {
      // Per-question rewards with repeat-window + daily SP cap.
      const windowMs = cfg.repeat_window_days * DAY_MS;
      const lastStmt = db.prepare('SELECT last_rewarded_at FROM question_rewards WHERE user_id=? AND question_id=?');
      const spToday = db
        .prepare(`SELECT COALESCE(SUM(amount),0) AS s FROM point_transactions WHERE user_id=? AND kind='SP' AND reason='correct_answers' AND day_key=?`)
        .get(user.id, day).s;
      let spBudget = Math.max(0, cfg.daily_correct_sp_cap - spToday);
      let xpCorrect = 0;
      let spCorrect = 0;
      for (const g of graded) {
        if (!g.correct) continue;
        const last = lastStmt.get(user.id, g.q.id);
        if (last && body.finishedAt < last.last_rewarded_at + windowMs) continue; // repeat within window
        rewardedIds.add(g.q.id);
        xpCorrect += g.q.points;
        if (spBudget >= SP.correctAnswer) {
          spCorrect += SP.correctAnswer;
          spBudget -= SP.correctAnswer;
        }
      }
      const upReward = db.prepare(
        `INSERT INTO question_rewards(user_id,question_id,last_rewarded_at) VALUES (?,?,?)
         ON CONFLICT(user_id,question_id) DO UPDATE SET last_rewarded_at=MAX(last_rewarded_at, excluded.last_rewarded_at)`,
      );
      for (const id of rewardedIds) upReward.run(user.id, id, body.finishedAt);
      give('XP', xpCorrect, 'correct_answers', `s:${user.id}:${body.clientSessionId}:xp`);
      give('SP', spCorrect, 'correct_answers', `s:${user.id}:${body.clientSessionId}:sp`);

      // Completion bonuses. Each is once per user per period via its idempotency key.
      const k = (name, period) => `${name}:${user.id}:${period}`;
      if (body.kind === 'daily' && total >= cfg.min_questions_daily) {
        give('SP', SP.dailyQuiz, 'daily_quiz', k('daily-sp', day));
        give('XP', XP_BONUS.dailyQuiz, 'daily_quiz', k('daily-xp', day));
      }
      if (body.kind === 'chapter' && total >= cfg.min_questions_chapter && accuracy >= cfg.min_accuracy_chapter) {
        give('SP', SP.chapter, 'chapter_complete', k('chapter-sp', body.chapterId));
        give('XP', XP_BONUS.chapter, 'chapter_complete', k('chapter-xp', body.chapterId));
      }
      if (body.kind === 'mission' && total >= cfg.min_questions_mission && accuracy >= cfg.min_accuracy_mission) {
        give('SP', SP.dailyMission, 'daily_mission', k('mission-sp', day));
        give('XP', XP_BONUS.dailyMission, 'daily_mission', k('mission-xp', day));
      }
      if (body.kind === 'weekly' && total >= cfg.min_questions_weekly && accuracy >= cfg.min_accuracy_weekly) {
        give('SP', SP.weeklyChallenge, 'weekly_challenge', k('weekly-sp', wk));
        give('XP', XP_BONUS.weeklyChallenge, 'weekly_challenge', k('weekly-xp', wk));
      }
    }

    const results = graded.map((g) => ({
      questionId: g.q.id,
      correct: g.correct,
      correctIndex: g.q.correct_index,
      rewarded: rewardedIds.has(g.q.id),
    }));

    db.prepare(
      `INSERT INTO quiz_sessions(id,user_id,client_session_id,module,kind,chapter_id,day_key,week_key,started_at,finished_at,duration_sec,total,correct,flagged,flag_reason,xp_awarded,sp_awarded,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(sessionId, user.id, body.clientSessionId, body.module, body.kind, body.chapterId ?? null, day, wk, body.startedAt, body.finishedAt, durationSec, total, correctCount, flagged, flagReason, xp, sp, nowMs);
    const insAns = db.prepare('INSERT INTO session_answers(session_id,question_id,chosen_index,correct,module,subject,rewarded) VALUES (?,?,?,?,?,?,?)');
    for (const g of graded) insAns.run(sessionId, g.q.id, g.chosen, g.correct ? 1 : 0, g.q.module, g.q.subject, rewardedIds.has(g.q.id) ? 1 : 0);

    // Learning streak: a day counts once the student has answered enough questions that day.
    if (!flagged) {
      const answeredToday = db
        .prepare('SELECT COALESCE(SUM(total),0) AS n FROM quiz_sessions WHERE user_id=? AND day_key=? AND flagged=0')
        .get(user.id, day).n;
      if (answeredToday >= cfg.min_questions_daily) {
        db.prepare('INSERT OR IGNORE INTO activity_days(user_id,day_key) VALUES (?,?)').run(user.id, day);
        const has = db.prepare('SELECT 1 FROM activity_days WHERE user_id=? AND day_key=?');
        let streak = 0;
        let d = day;
        while (has.get(user.id, d)) {
          streak += 1;
          d = previousDayKey(d);
        }
        if (streak >= 5 && streak % 5 === 0) {
          give('SP', SP.streak5, 'streak_5', `streak5-sp:${user.id}:${day}`);
          give('XP', XP_BONUS.streak5, 'streak_5', `streak5-xp:${user.id}:${day}`);
        }
      }
    }

    db.prepare('UPDATE quiz_sessions SET xp_awarded=?, sp_awarded=? WHERE id=?').run(xp, sp, sessionId);

    const result = { sessionId, total, correct: correctCount, xpAwarded: xp, spAwarded: sp, flagged: !!flagged, flagReason, awards, results, replay: false };
    db.prepare('UPDATE quiz_sessions SET result_json=? WHERE id=?').run(JSON.stringify(result), sessionId);
    return result;
  });
}
