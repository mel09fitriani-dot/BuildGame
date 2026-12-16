import { MODULES, GRADES } from './rules.js';
import { HttpError } from './util.js';
import { audit, inTx, getConfig } from './ledger.js';

/** Returns a list of problems for one question object (empty = valid). */
export function questionProblems(q) {
  const p = [];
  if (!q || typeof q !== 'object') return ['not an object'];
  if (typeof q.id !== 'string' || !/^[A-Za-z0-9_-]{3,40}$/.test(q.id)) p.push('id invalid');
  if (!MODULES.includes(q.module)) p.push('module invalid');
  if (typeof q.subject !== 'string' || !q.subject.trim()) p.push('subject missing');
  if (!GRADES.includes(q.grade)) p.push('grade must be SMP9 or SMA11');
  if (![1, 2, 3].includes(q.difficulty)) p.push('difficulty must be 1-3');
  if (typeof q.text !== 'string' || q.text.trim().length < 5) p.push('text missing');
  if (!Array.isArray(q.options) || q.options.length !== 4 || q.options.some((o) => typeof o !== 'string' || !o.trim())) p.push('options must be 4 non-empty strings');
  else if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== 4) p.push('options must be distinct');
  if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex > 3) p.push('correctIndex must be 0-3');
  if (typeof q.explanation !== 'string' || q.explanation.trim().length < 5) p.push('explanation missing');
  if (!Number.isInteger(q.points) || q.points <= 0) p.push('points must be a positive integer');
  return p;
}

export function importQuestions(db, list, actorId, nowMs) {
  if (!Array.isArray(list) || list.length === 0 || list.length > 5000) throw new HttpError(400, 'Provide an array of 1-5000 questions', 'bad_questions');
  const errors = [];
  const ids = new Set();
  list.forEach((q, i) => {
    const probs = questionProblems(q);
    if (q && ids.has(q.id)) probs.push('duplicate id in upload');
    if (q) ids.add(q.id);
    if (probs.length) errors.push({ index: i, id: q?.id, problems: probs });
  });
  if (errors.length) {
    const e = new HttpError(400, 'Some questions are invalid; nothing was imported', 'bad_questions');
    e.details = errors.slice(0, 50);
    throw e;
  }
  return inTx(db, () => {
    const up = db.prepare(
      `INSERT INTO questions(id,module,subject,grade,difficulty,text,options,correct_index,explanation,points,active)
       VALUES (?,?,?,?,?,?,?,?,?,?,1)
       ON CONFLICT(id) DO UPDATE SET module=excluded.module, subject=excluded.subject, grade=excluded.grade,
         difficulty=excluded.difficulty, text=excluded.text, options=excluded.options, correct_index=excluded.correct_index,
         explanation=excluded.explanation, points=excluded.points, active=1`,
    );
    for (const q of list) up.run(q.id, q.module, q.subject, q.grade, q.difficulty, q.text, JSON.stringify(q.options), q.correctIndex, q.explanation, q.points);
    const version = getConfig(db).questions_version + 1;
    db.prepare(`INSERT INTO config(key,value,updated_at) VALUES ('questions_version',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`).run(JSON.stringify(version), nowMs);
    audit(db, actorId, 'questions.import', null, { count: list.length, version }, nowMs);
    return { imported: list.length, version };
  });
}

export function questionBundle(db, grade) {
  const rows = db.prepare('SELECT * FROM questions WHERE grade=? AND active=1 ORDER BY module, difficulty, id').all(grade);
  return {
    version: getConfig(db).questions_version,
    grade,
    questions: rows.map((r) => ({
      id: r.id, module: r.module, subject: r.subject, grade: r.grade, difficulty: r.difficulty, text: r.text,
      options: JSON.parse(r.options), correctIndex: r.correct_index, explanation: r.explanation, points: r.points,
    })),
  };
}
