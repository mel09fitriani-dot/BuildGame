# SMART QUEST — Architecture, Schema, Roadmap

## 1. Overview
```
 Student phone (Flutter)                          Server (Node 22 + SQLite)             Admin (browser)
 ┌──────────────────────────┐   HTTPS + token    ┌─────────────────────────┐          ┌──────────────┐
 │ SQLite: question bank,   │ ─────────────────▶ │ /auth  /questions       │ ◀─────── │ /admin SPA   │
 │ outbox, seen-questions   │   POST /sync/      │ /sync/session  (grades  │  admin   │ students,    │
 │ Quiz engine (adaptive)   │   session          │   answers, awards pts)  │  token   │ redemptions, │
 │ Shows *estimated* points │ ◀───────────────── │ /rewards/*  /admin/*    │          │ settings,    │
 └──────────────────────────┘   verified result  │ Ledger + audit (append- │          │ analytics    │
                                                  │ only, DB-enforced)      │          └──────────────┘
                                                  └─────────────────────────┘
```
**Decision: SQLite on the server, no Firebase.** One small Node process with zero npm dependencies is cheap to host, easy to audit, and lets the money rules live in tested code with real transactions. The trade-off is a single-server design, which is appropriate for a family or small-school scale; moving to Postgres later only touches `db.js`/`ledger.js`.
**Decision: `sqflite` on the phone rather than Drift.** Drift needs code generation that could not be run or verified in the authoring environment. `sqflite` is plain SQLite.

## 2. Anti-fraud design (all server-side)
| Threat | Defence |
|---|---|
| Edited score / inflated points | Client sends only answers; server grades from its own key and computes all points |
| Replayed sync upload | `UNIQUE(user_id, client_session_id)`; replay returns the original result, awards nothing |
| Duplicate ledger rows | `point_transactions.idempotency_key UNIQUE`; bonuses keyed per day/week/chapter |
| Repeat-quiz farming | A question pays again only after `repeat_window_days` (7); daily cap on correct-answer SP (60) |
| Bot-speed answering | Sessions faster than `min_seconds_per_question` are flagged and earn nothing |
| Forged/edited history | DB triggers reject UPDATE/DELETE on `point_transactions` and `audit_log` |
| Tampered token / privilege escalation | HMAC-signed tokens; role is re-read from the database on every request |
| Student editing own points / approving | Role checks on every route; admin routes return 403 to students |
| Double payout | Debit key `redeem:<id>` is unique; status machine `pending→approved→paid` |
| Spending unverified points | Redeemable = server ledger balance minus reserved requests; offline points are never in it |
| Brute force | 5 failed logins lock that username for 5 minutes |

**Known limits** (be aware, not hidden): the question bank is downloaded to phones, so answer keys are present on-device and a determined student could read them. The server defences above limit what that is worth (repeat window, daily cap, speed flag, budgets, administrator approval) but cannot eliminate it. The login throttle is in-memory per process and resets on restart.

## 3. Database schema (server, SQLite) — see `server/src/db.js`
`users(id, role, username, password_hash, display_name, grade, guardian_name, guardian_consent, active)` ·
`config(key, value)` ·
`questions(id, module, subject, grade, difficulty 1-3, text, options[4], correct_index, explanation, points, active)` ·
`quiz_sessions(... client_session_id UNIQUE per user, total, correct, flagged, xp_awarded, sp_awarded, result_json)` ·
`session_answers(session_id, question_id, chosen_index, correct, module, subject, rewarded)` ·
`question_rewards(user_id, question_id, last_rewarded_at)` · `activity_days(user_id, day_key)` ·
`point_transactions(id, user_id, kind XP|SP, amount, reason, ref_type, ref_id, idempotency_key UNIQUE, actor_id, created_at)` — **append-only** ·
`redemptions(id, user_id, sp_amount, rupiah, rate, status, decided_by, payment_ref, paid_by, debit_tx_id UNIQUE ...)` ·
`audit_log(id, actor_id, action, target, detail, created_at)` — **append-only**.
Balances are always `SUM(amount)` over the ledger; there is no editable balance column.

Phone schema (`app/lib/core/local_db.dart`): `questions`, `outbox` (finished quizzes: pending/synced/rejected), `seen` (for no-repeat), `kv` (cached profile, adaptive difficulty, avatar).

## 4. Points and levels
SP: daily quiz 10 · correct answer 2 · chapter 30 · daily mission 20 · weekly challenge 100 · 5-day streak 50.
XP: per-question points + bonuses (daily 20, chapter 50, mission 40, weekly 200, streak 100). XP is never redeemable.
Levels: Beginner 0 · Explorer 500 · Smart Learner 1,500 · Genius 3,000 · Mastermind 6,000 · Legend 10,000.
Badges: Math Genius, English Champion, Science Master, Reading Hero, Consistent Learner, Mystery Solver, Financial Expert (thresholds in `rules.js`).
Rates, tiers, budgets and limits are admin-editable in the dashboard; every change is audited.

Bonus conditions (server): daily quiz ≥5 questions; chapter ≥4 questions and ≥60%; mission ≥5 and ≥60%; weekly ≥15 and ≥70%; streak = ≥5 questions answered on each of 5 consecutive days (WIB), paid at every 5th day.

## 5. Question format (`content/questions/*.json`)
```json
{"id":"BR-SMP-001","module":"brain","subject":"Mathematics","grade":"SMP9","difficulty":1,
 "text":"…","options":["a","b","c","d"],"correctIndex":2,"explanation":"…","points":10}
```
`module`: brain · english · science · history · money · mystery. `grade`: SMP9 · SMA11. IDs must be unique; `npm run validate-questions` checks everything, including duplicate text.

## 6. API summary
Public: `POST /auth/login`, `GET /health`, `GET /admin` (dashboard page).
Student: `GET /me`, `/me/transactions`, `/me/analytics`, `/questions`, `/questions/version`, `POST /sync/session`, `GET /rewards/info`, `/rewards/mine`, `POST /rewards/redeem`.
Admin: `/admin/overview`, `/admin/students` (GET/POST), `/admin/students/:id` (GET/PATCH), `…/transactions`, `POST /admin/points/adjust`, `/admin/redemptions` (+ `/:id/approve|reject|pay`), `/admin/config` (GET/PUT), `POST /admin/questions/import`, `/admin/audit`.

## 7. Offline behaviour and conflict handling
Quizzes are played from the on-phone bank and written to the outbox immediately. Sync pushes each outbox row; the server is idempotent, so a lost response just means a harmless retry. A row the server rejects permanently (too old >14 days, wrong grade, unknown question) is marked *rejected* and shown to the student. Network errors, 429 and 5xx keep the row for retry. If a question was removed on the server while the phone was offline, that one session is rejected rather than guessed at.

## 8. Roadmap status
| Phase | Status |
|---|---|
| 1 Foundation (DB, auth, profiles, grade) | Backend done and tested. App screens written, uncompiled |
| 2 Game engine (quiz, 6 modules, adaptive difficulty, XP/SP) | Server done and tested. App engine written, uncompiled |
| 3 Gamification (missions, levels, badges, daily/weekly) | Server done and tested. App UI written, uncompiled |
| 4 Rewards (redemption, approval, ledger, budgets) | Done and tested end-to-end on the server; app screen uncompiled |
| 5 Analytics + admin dashboard | Server and dashboard built; dashboard UI not browser-tested |
| 6 Production (APK, device testing, optimisation) | **Not done** — see `docs/TESTING.md` |

Not in V1 by design: bank transfers, ads, purchases, public leaderboards (they would expose student identities; a leaderboard would need pseudonymous names and guardian opt-in first).
