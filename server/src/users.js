import { hashPassword, validatePasswordStrength } from './auth.js';
import { HttpError, uuid } from './util.js';
import { audit, balance, inTx } from './ledger.js';
import { GRADES, levelForXp, BADGES } from './rules.js';

export const publicUser = (u) => ({
  id: u.id,
  role: u.role,
  username: u.username,
  displayName: u.display_name,
  grade: u.grade,
  guardianName: u.guardian_name,
  guardianConsent: !!u.guardian_consent,
  active: !!u.active,
  createdAt: u.created_at,
});

export function createStudent(db, admin, body, nowMs) {
  const { username, password, displayName, grade, guardianName, guardianConsent } = body || {};
  if (typeof username !== 'string' || !/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) throw new HttpError(400, 'Username must be 3-32 letters/digits/._-', 'bad_username');
  validatePasswordStrength(password);
  if (typeof displayName !== 'string' || displayName.trim().length < 1 || displayName.length > 40) throw new HttpError(400, 'Display name required (max 40)', 'bad_name');
  if (!GRADES.includes(grade)) throw new HttpError(400, 'grade must be SMP9 or SMA11', 'bad_grade');
  const id = uuid();
  return inTx(db, () => {
    if (db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) throw new HttpError(409, 'Username already taken', 'username_taken');
    db.prepare(
      `INSERT INTO users(id,role,username,password_hash,display_name,grade,guardian_name,guardian_consent,active,created_at)
       VALUES (?,?,?,?,?,?,?,?,1,?)`,
    ).run(id, 'student', username, hashPassword(password), displayName.trim(), grade, guardianName ? String(guardianName).slice(0, 80) : null, guardianConsent ? 1 : 0, nowMs);
    audit(db, admin.id, 'student.create', id, { username, grade, guardianConsent: !!guardianConsent }, nowMs);
    return publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id));
  });
}

export function updateStudent(db, admin, id, body, nowMs) {
  return inTx(db, () => {
    const u = db.prepare(`SELECT * FROM users WHERE id=? AND role='student'`).get(id);
    if (!u) throw new HttpError(404, 'Student not found', 'not_found');
    const next = { ...u };
    const changed = {};
    if (body.displayName !== undefined) {
      if (typeof body.displayName !== 'string' || !body.displayName.trim() || body.displayName.length > 40) throw new HttpError(400, 'Invalid display name', 'bad_name');
      next.display_name = body.displayName.trim();
      changed.displayName = next.display_name;
    }
    if (body.grade !== undefined) {
      if (!GRADES.includes(body.grade)) throw new HttpError(400, 'Invalid grade', 'bad_grade');
      next.grade = body.grade;
      changed.grade = body.grade;
    }
    if (body.guardianName !== undefined) {
      next.guardian_name = body.guardianName ? String(body.guardianName).slice(0, 80) : null;
      changed.guardianName = next.guardian_name;
    }
    if (body.guardianConsent !== undefined) {
      next.guardian_consent = body.guardianConsent ? 1 : 0;
      changed.guardianConsent = !!body.guardianConsent;
    }
    if (body.active !== undefined) {
      next.active = body.active ? 1 : 0;
      changed.active = !!body.active;
    }
    if (body.password !== undefined) {
      validatePasswordStrength(body.password);
      next.password_hash = hashPassword(body.password);
      changed.passwordReset = true;
    }
    db.prepare('UPDATE users SET display_name=?, grade=?, guardian_name=?, guardian_consent=?, active=?, password_hash=? WHERE id=?').run(
      next.display_name, next.grade, next.guardian_name, next.guardian_consent, next.active, next.password_hash, id,
    );
    audit(db, admin.id, 'student.update', id, changed, nowMs);
    return publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id));
  });
}

export function listStudents(db) {
  return db
    .prepare(`SELECT * FROM users WHERE role='student' ORDER BY display_name COLLATE NOCASE`)
    .all()
    .map((u) => ({
      ...publicUser(u),
      xp: balance(db, u.id, 'XP'),
      sp: balance(db, u.id, 'SP'),
    }));
}

export function profileSummary(db, user) {
  const xp = balance(db, user.id, 'XP');
  return {
    ...publicUser(user),
    xp,
    sp: balance(db, user.id, 'SP'),
    level: levelForXp(xp),
    badges: badgesFor(db, user.id),
  };
}

export function badgesFor(db, userId) {
  const earned = [];
  const stat = db.prepare(
    `SELECT COUNT(*) AS n, COALESCE(SUM(sa.correct),0) AS c FROM session_answers sa
     JOIN quiz_sessions s ON s.id = sa.session_id
     WHERE s.user_id=? AND s.flagged=0 AND sa.module=? AND (? IS NULL OR sa.subject=?)`,
  );
  const hasStreak = db.prepare(`SELECT 1 FROM point_transactions WHERE user_id=? AND reason='streak_5' LIMIT 1`).get(userId);
  for (const b of BADGES) {
    if (b.streak5) {
      if (hasStreak) earned.push({ id: b.id, name: b.name });
      continue;
    }
    const s = stat.get(userId, b.module, b.subject ?? null, b.subject ?? null);
    if (s.c >= b.minCorrect && s.n > 0 && s.c / s.n >= b.minAccuracy) earned.push({ id: b.id, name: b.name });
  }
  return earned;
}
