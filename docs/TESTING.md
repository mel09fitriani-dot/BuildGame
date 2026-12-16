# Testing report

Date of last run: 2026-12-15/16. Environment: Linux container, Node 22.23, **no Flutter, Dart or Android SDK, and no route to download them**.

## What was actually run

| Check | Result |
|---|---|
| `npm run validate-questions` | 48 questions, 0 invalid; 4 per module per grade |
| `npm test` (backend, real HTTP against the real server code, in-memory SQLite) | **21 / 21 passed** |
| Real server process started with `node src/server.js`: `/health`, `/admin` page (200, text/html), admin login, `/admin/overview` | Passed |
| `npm run import-questions`, `npm run backup` against a file database | Passed |
| Structural check of all Dart files (balanced brackets, relative imports resolve) | Passed |

Backend tests cover: wrong password; student blocked from admin API; anonymous blocked; forged token; login lockout; server-side grading (client-supplied score ignored); grade/module mismatch; replayed uploads pay once; repeat-question farming; too-fast flagging; future-dated and stale uploads; daily/chapter bonuses paying once; daily SP cap; 5-day streak; ledger and audit log immutability (UPDATE/DELETE rejected by DB triggers); admin adjustment needs a reason, is audited, cannot overdraw, and students cannot use it; full redemption flow with exactly-one deduction and no deduction before payment confirmation; guardian-consent, balance, tier and one-open-request rules; rejection frees reserved points; monthly budget and per-student limit; configurable conversion rate and non-editable internal settings; question import (atomic rejection, no code change); per-student analytics.

Two real defects were found and fixed by these tests: an ambiguous SQL column that made `/me` return 500 whenever a student had quiz history, and a few tests with wrong assumptions (not product bugs).

## What was NOT run (so nothing below is claimed to work)
- The Flutter app has **never been compiled, analysed, or run**. Expect compile or analyzer errors on the first CI run.
- No APK exists. No install test on any device or emulator.
- The admin dashboard's buttons and forms were not clicked in a browser.
- No performance, battery or low-RAM measurement was done. The design choices are lightweight (no images, one tiny animation, 4 small dependencies, no background services) but that is intent, not measurement.
- No load test; no penetration test; no accessibility review.
- Question content has not been reviewed by teachers or checked against the Kurikulum Merdeka scope for Kelas 9 / Kelas 11. Treat the 48 questions as samples.

## Device test checklist (run after the CI build is green)
Use a real low-end phone (2 GB RAM) and at least one small-screen device.
1. Install the APK; sign in with a student created in `/admin` (needs internet once).
2. Turn on airplane mode: play a daily quiz, a chapter and a practice quiz → results show "pending", app stays responsive.
3. Turn internet on → pending items become verified; SP/XP on Home change; no duplicate on repeated "Sync now".
4. Replay the same chapter → no extra SP. Kill the app mid-sync and reopen → no duplicates.
5. Rewards: without guardian consent the Redeem buttons are disabled; record consent in `/admin`, redeem a tier, approve, confirm payment → SP deducted once.
6. Rotate the phone, switch to a 5" screen and a large font setting → no overflow or clipped buttons.
7. Sign out with pending quizzes, sign in again → they sync.
8. Watch memory (Android Studio profiler or `adb shell dumpsys meminfo id.smartquest.smart_quest`) during a 10-minute session.
