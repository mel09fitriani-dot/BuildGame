import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_CONFIG } from './rules.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('student','admin')),
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  grade TEXT CHECK (grade IN ('SMP9','SMA11')),
  guardian_name TEXT,
  guardian_consent INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  CHECK (role = 'admin' OR grade IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  module TEXT NOT NULL,
  subject TEXT NOT NULL,
  grade TEXT NOT NULL CHECK (grade IN ('SMP9','SMA11')),
  difficulty INTEGER NOT NULL CHECK (difficulty BETWEEN 1 AND 3),
  text TEXT NOT NULL,
  options TEXT NOT NULL,            -- JSON array of 4 strings
  correct_index INTEGER NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
  explanation TEXT NOT NULL,
  points INTEGER NOT NULL CHECK (points > 0),
  active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_questions_grade_module ON questions(grade, module);

CREATE TABLE IF NOT EXISTS quiz_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  client_session_id TEXT NOT NULL,
  module TEXT NOT NULL,
  kind TEXT NOT NULL,
  chapter_id TEXT,
  day_key TEXT NOT NULL,
  week_key TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  duration_sec INTEGER NOT NULL,
  total INTEGER NOT NULL,
  correct INTEGER NOT NULL,
  flagged INTEGER NOT NULL DEFAULT 0,
  flag_reason TEXT,
  xp_awarded INTEGER NOT NULL DEFAULT 0,
  sp_awarded INTEGER NOT NULL DEFAULT 0,
  result_json TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, client_session_id)
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_day ON quiz_sessions(user_id, day_key);

CREATE TABLE IF NOT EXISTS session_answers (
  session_id TEXT NOT NULL REFERENCES quiz_sessions(id),
  question_id TEXT NOT NULL,
  chosen_index INTEGER NOT NULL,
  correct INTEGER NOT NULL,
  module TEXT NOT NULL,
  subject TEXT NOT NULL,
  rewarded INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (session_id, question_id)
);

-- Which questions last paid out, to stop repeat-farming.
CREATE TABLE IF NOT EXISTS question_rewards (
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  last_rewarded_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, question_id)
);

CREATE TABLE IF NOT EXISTS activity_days (
  user_id TEXT NOT NULL,
  day_key TEXT NOT NULL,
  PRIMARY KEY (user_id, day_key)
);

-- Immutable ledger: every XP/SP change is a row. Balances are SUM(amount).
CREATE TABLE IF NOT EXISTS point_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('XP','SP')),
  amount INTEGER NOT NULL CHECK (amount <> 0),
  reason TEXT NOT NULL,
  ref_type TEXT,
  ref_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  actor_id TEXT,                     -- NULL = system, otherwise the admin who adjusted
  day_key TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tx_user ON point_transactions(user_id, kind, created_at);

CREATE TRIGGER IF NOT EXISTS point_tx_no_update BEFORE UPDATE ON point_transactions
BEGIN SELECT RAISE(ABORT, 'point_transactions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS point_tx_no_delete BEFORE DELETE ON point_transactions
BEGIN SELECT RAISE(ABORT, 'point_transactions is append-only'); END;

CREATE TABLE IF NOT EXISTS redemptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  sp_amount INTEGER NOT NULL CHECK (sp_amount > 0),
  rupiah INTEGER NOT NULL CHECK (rupiah >= 0),
  rate_rupiah_per_1000_sp INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','paid')),
  requested_at INTEGER NOT NULL,
  decided_by TEXT,
  decided_at INTEGER,
  reject_reason TEXT,
  payment_ref TEXT,
  paid_by TEXT,
  paid_at INTEGER,
  debit_tx_id TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_red_status ON redemptions(status, requested_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
`;

export function openDb(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  const ins = db.prepare('INSERT OR IGNORE INTO config(key,value,updated_at) VALUES (?,?,?)');
  for (const [k, v] of Object.entries(DEFAULT_CONFIG)) ins.run(k, JSON.stringify(v), Date.now());
  return db;
}
