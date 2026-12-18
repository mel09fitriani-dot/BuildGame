# SMART QUEST — LEARN • PLAY • ACHIEVE • REWARD

Offline-first educational game for Indonesian students: **Junior Quest** (Kelas 9 SMP) and **Senior Quest** (Kelas 11 SMA).
Six modules, adaptive difficulty, XP/levels/badges, and Smart Points (SP) that an administrator can pay out as real money.

## Honest status

| Part | State |
|---|---|
| Backend (`server/`) — auth, validation, ledger, redemption, budgets, analytics | **Built and tested**: 21 automated tests pass, and the real server process was started and smoke-tested |
| Admin dashboard (`server/public/admin.html`, served at `/admin`) | **Built**; served and loaded by the real server. Its buttons were **not** exercised in a browser |
| Question bank (`content/questions/*.json`) | **48 sample questions** (4 per module per grade), all machine-validated. A real launch needs hundreds more, reviewed by teachers |
| Flutter app (`app/`) | **Source written, NOT compiled, NOT run.** The authoring environment had no Flutter/Android SDK and could not download them |
| **Installable APK** | **Not built yet.** Nothing here claims otherwise. Build it with the workflow below |

## Get the APK (no local install needed)

1. Push this folder to a GitHub repository.
2. Open **Actions → Build SMART QUEST → Run workflow**, enter the HTTPS address of your server.
3. The workflow runs the backend tests, `flutter analyze`, `flutter test`, then builds the APK.
   Download `smart-quest-apk` from the run page.

**Expect a first-build fix-up round.** Because the Dart code was never compiled, `flutter analyze` may report errors on the first run. Send them back and they get fixed. Until that run is green, treat the app as unverified. Then install the APK on a real phone and go through the checklist in `docs/TESTING.md`.

Local build (Flutter stable installed):
```bash
cd app && bash tool/prepare_android.sh && flutter pub get
flutter build apk --release --dart-define=API_URL=https://your-server.example.com
```
The APK is signed with the debug key by default. Create your own keystore before distributing it broadly.

## Quick start on your own laptop (Indonesian guide)
See `deploy/laptop/PANDUAN.md` (Windows/Mac/Linux launcher + free stable HTTPS address via Tailscale Funnel). The app now asks for the server address on its login screen, so the APK does not have to be rebuilt when the address changes.

## Run the server

Requires Node 22.5+ (uses the built-in `node:sqlite`; no npm dependencies).
```bash
cd server
export SMARTQUEST_SECRET="$(openssl rand -hex 32)"   # keep this secret and stable
export ADMIN_USER=owner ADMIN_PASSWORD='choose-a-long-password'   # first start only
npm run import-questions        # loads content/questions/*.json
npm start                       # http://localhost:8080  ·  dashboard at /admin
npm test                        # 21 tests
```
Docker: `docker build -f server/Dockerfile -t smartquest .` then run with a volume on `/data` and the same environment variables.
**Put it behind HTTPS** (Caddy, nginx or your host's load balancer). Passwords and tokens must not cross the internet in plain text.

Backups: `npm run backup` writes a consistent snapshot into `./backups`. Schedule it (cron) and copy the files off the server.

## Adding questions without touching code
Add or edit JSON files in `content/questions/` (format in `docs/ARCHITECTURE.md`), then either run `npm run import-questions` or paste/upload the file in the dashboard's **Questions** tab. The whole upload is rejected if any question is invalid. Phones download the new bank next time they are online.

## How the money rules work
1. The phone plays quizzes offline and saves them locally. It only ever *estimates* points, shown as "pending".
2. When online, the server **re-grades every answer from its own answer key** and awards points. The phone never sends a score.
3. Student requests a reward → needs recorded guardian consent, enough verified SP, a valid tier, and room in the per-student monthly limit. The SP are *reserved*.
4. Administrator approves (monthly budget is checked), pays the student **outside the app**, then presses *Confirm payment* with a payment reference.
5. Only that confirmation deducts the SP, exactly once (a unique idempotency key makes a second deduction impossible).

The app never moves money. V1 deliberately has no bank integration.

## Folders
```
app/        Flutter app (student)          server/   Node backend + admin dashboard
content/    Question bank (JSON)           docs/     Architecture, schema, testing report
.github/    CI: tests + APK build
```
