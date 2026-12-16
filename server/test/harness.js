import http from 'node:http';
import { openDb } from '../src/db.js';
import { createApp } from '../src/server.js';
import { hashPassword } from '../src/auth.js';
import { importQuestions } from '../src/questions.js';
import { loadAll } from '../scripts/validate-questions.js';

export const T0 = Date.UTC(2026, 11, 15, 3, 0, 0); // 15 Dec 2026 10:00 WIB
export const DAY = 86400000;

export async function startServer() {
  const clock = { now: T0 };
  const db = openDb(':memory:');
  const questions = loadAll().map(({ _file, ...q }) => q);
  importQuestions(db, questions, null, clock.now);
  const server = http.createServer(createApp({ db, secret: 'test-secret-test-secret-123', now: () => clock.now }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  db.prepare(`INSERT INTO users(id,role,username,password_hash,display_name,grade,guardian_consent,active,created_at) VALUES ('admin-1','admin','boss',?,'Boss',NULL,0,1,?)`).run(hashPassword('adminpass1'), clock.now);

  async function call(method, path, { token, body } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json };
  }
  const login = async (username, password) => (await call('POST', '/auth/login', { body: { username, password } })).body.token;
  const adminToken = await login('boss', 'adminpass1');

  async function makeStudent(username, grade = 'SMP9', consent = true) {
    const r = await call('POST', '/admin/students', {
      token: adminToken,
      body: { username, password: 'studentpass1', displayName: username, grade, guardianName: 'Ibu', guardianConsent: consent },
    });
    if (r.status !== 201) throw new Error('makeStudent failed: ' + JSON.stringify(r.body));
    return { id: r.body.id, token: await login(username, 'studentpass1') };
  }

  let n = 0;
  /** Build a session payload answering `count` questions of a module. correctCount of them correctly. */
  function sessionFor({ grade = 'SMP9', module = 'brain', kind = 'practice', count = 4, correct = count, finishedAt = clock.now, secondsPer = 10, chapterId, skip = 0 }) {
    let pool = questions.filter((q) => q.grade === grade && (module === 'mixed' || q.module === module));
    pool = pool.slice(skip, skip + count);
    const answers = pool.map((q, i) => ({ questionId: q.id, chosenIndex: i < correct ? q.correctIndex : (q.correctIndex + 1) % 4 }));
    return {
      clientSessionId: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
      module, kind, grade, chapterId,
      startedAt: finishedAt - secondsPer * 1000 * answers.length,
      finishedAt, answers,
    };
  }

  return { db, clock, call, login, adminToken, makeStudent, sessionFor, questions, close: () => new Promise((r) => server.close(r)) };
}
