# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Training tracker: instructions for Claude Code

Read this first, then `docs/DECISIONS.md` (the full feature and design history; every "why" is there) and `dev/README.md` (test tools and performance rules).

This project was built in claude.ai sessions up to v0.26 and moved to Claude Code on 2026-11-11. Everything you need is in this repo; nothing from those sessions (project docs, preview page) carries over.

## What this is
A workout tracker and planner for **Lukas** (the owner), his girlfriend and friends, made to look and feel like a native Apple app. **Two apps, one set of data.** Since 2026-11-30 Lukas's main app is **Training β**, the fully native SwiftUI app in `ios-native/`; it is also the reference for how things look and work. This web app (browser and home-screen PWA) comes second: it should look, feel and behave as close to β as the web allows, and friends may use either one. Since v0.31 the old Capacitor shell (`native/`) is retired. Judge web changes on an iPhone in Safari first. Plain JavaScript with no framework and no npm dependencies for the app itself. The only build step is `build.py`. The backend is a free Firebase project.

- Repo: `lukaslundmark1/Workout-Tracker`, branch `main`. The web app's files are at the root. Pushing to `main` deploys it.
- Live site (GitHub Pages): https://lukaslundmark1.github.io/Workout-Tracker/
- Current version: **v0.38** (`APP_VERSION` in app.js). Bump it for every release Lukas will notice.
- Firebase project `workout-tracker-705ae`, free Spark plan. Auth is Google + email/password; Firestore is in europe-north1. Lukas changes console settings himself. Tell him exactly what to click.

## How Lukas works (important)
- **Replies can be technical, but keep them high level and short** (since 2026-11-30): what changed, the approach and any assumptions or trade-offs, and what he needs to do. No line-by-line code walkthroughs.
- **He wants a say in features and UI.** Ask before any big UX decision and offer concrete options. Small things and bug fixes he reports: just do them.
- **Pushing:** pushing from this Mac works (HTTPS, his fine-grained token is in the macOS keychain). Bug fixes and small requested changes have been pushed directly. For bigger features, or whenever he says "don't push until I approve", let him try it locally first (see "Letting Lukas try a change") and push only after he says so.
- He tests on his **iPhone in dark mode**: β from Xcode, the web app in Safari or from the home screen. After a push he fully closes and reopens it. Since v0.26 it may also reload itself a second or two after opening. He sends screenshots of problems.
- **He rejects over-engineering.** Things removed at his request: plate calculator, keep-screen-on, countdown rest timer (replaced by a stopwatch that counts up), Exercises section on profiles, an end-of-workout page, muscle groups and equipment on screen. Scheduling took three tries; the current design is the one he accepted. Don't bring removed things back.
- He wants it to feel native, not "websitey". That's why the app has its own number pad (iOS adds a toolbar and AutoFill to web inputs), spring animations and haptics.
- Commit messages: a short summary line, then bullet points. Web releases: `v0.35: <what>`; β work: `native: <what>`; docs only: `docs: <what>`.

## Keeping the handoffs good (Lukas asked for this, 2026-12-23)
`ios-native/HANDOFF.md` (β) and `docs/WEB-HANDOFF.md` (web) are what the next session knows. Do this without being asked:
- **Starting:** check the state it describes against `git log` / `git status` and the code before relying on it. Fix what's wrong.
- **Finishing any work that changes what it says:** update it in the same commit. Correct facts in place instead of adding a dated note beside the old one. Say what wasn't checked, what's waiting for Lukas and what's next.
- **Keep only what the next session needs:** state, open points, rules, traps, how to test. β's finished work goes in `ios-native/HANDOFF-HISTORY.md`, the why of a choice in `docs/DECISIONS.md`. Never drop a rule or trap just to make it shorter.
- **Nothing worth telling the next session?** Leave it alone.

## Files
- `index.html`: the page, all the CSS, and the Content-Security-Policy meta tag. **No inline `<script>` and no `onclick=""`**, because the CSP blocks them. All code lives in app.js.
- `app.js`: all the code (one classic script). Rough order:
  1. storage (sets are saved per month)
  2. dates (memoised formatters)
  3. helpers and the **set index `ix()`**
  4. icons
  5. state, `render()`, `bgRender()`, `go()`, `ghost()` (screen transitions)
  6. the polish layer (glass top bar, count-up numbers)
  7. tab bar
  8. Today tab (days hold workouts: `normalized`, `groups`, `gSets`, `moveGroup`)
  9. exercise log page
  10. number pad (state `np`)
  11. PRs, toasts, rest stopwatch
  12. workout summary
  13. `swipePager`
  14. per-workout timers (`sessions`, `setSession(k, g, s)`, pause) and Finish
  15. picker and calendar
  16. progress, history and chart
  17. Exercises tab
  18. plans and scheduling (`planSchedule`), the Move sheet
  19. Workouts tab
  20. cloud sync (`COLS`, `syncOps`, `pushChanges`)
  21. settings
  22. friends
  23. gifts (sending workouts and plans)
  24. security (`clean*` sanitizers, delete account)
  25. profiles
  26. exercise database
  27. pull-to-close
  28. sheets
  29. boot
- `firebase-346e04e6.js`: the Firebase web SDK bundled with esbuild. If you rebuild it, give it a new content-hash filename, update the `import('./firebase-….js')` in app.js, and delete the old file. A stale cached copy once caused "fb.getDoc is not a function".
- `sw.js`: the service worker. The app page is served **cache-first** from the current cache, so launch is instant and works offline. A new deploy changes sw.js, which then installs in the background. app.js reloads into the new version only if no one has touched the app yet.
- `firestore.rules`: security rules. **They only take effect when Lukas pastes them into Firebase console → Firestore → Rules → Publish.** Whenever you change them, tell him to do that, step by step. He confirmed on 2026-11-11 that the current rules are published.
- `build.py`: **run `python3 build.py` once before every commit that changes app.js, index.html or sw.js.** It stamps `app.js?v=<hash>` into index.html, rewrites the file list in sw.js, bumps the cache name so installed apps update, and checks the CSP is still there.
- `dev/`: test tools that aren't part of the app (details in `dev/README.md`).
- `ios-native/`: "Training β", the fully native SwiftUI app (iOS 26+) using the same Firebase data; Lukas's main app and the reference for the web app. See "Working on Training β" below.
- (`native/`, the Capacitor shell that loaded the live site, was retired in v0.31 together with the `NATIVE` code in app.js. It's in git history if ever needed.)

## Rules that keep things working
- **Same results in both apps:** rules the web app shares with β (PRs, suggestions, the plan schedule, timers, anything that saves data) must give exactly the same results. β's own test cases are run against app.js by `dev/test-shared.py`; add to it when you port more. Both apps read and write the same Firestore documents and backups (DECISIONS → Fully native app: accounts and sync): never change the format in a way that breaks either one. β's extra fields (`w`, `moved`, `away`, `sessions`, `v`) must survive a round trip through the web app.
- **Logged sets:** always look them up through the index: `setsOf(exId, day)`, `setsOn(day)`, `hasSets(day)`, `exSets(exId)`, `exDates(exId)`, `prevDateOf(exId, day)`. Never filter `data.sets` in screen code. Add sets with `data.sets.push(...)`. Remove sets by assigning a new array (`data.sets = data.sets.filter(...)`). Never splice or reorder in place. Editing weight or reps of an existing set in place is fine.
- **Saving:** call `save()` after changing data. It saves on the phone and schedules a cloud sync.
- **Sync must never delete by mistake:** a record missing on this device counts as deleted by you, so what was last synced (`tt.sync.<uid>`) may only be used when this device's data belongs to that account and loaded whole (`claimLocalData`, `loadedWhole`). Run `test-sync.py` after touching any of it.
- **Storage format:** `tt.v1` holds everything except sets (`sets: []` plus `setMonths`). Each month's sets live in `tt.v1s.YYYY-MM`. Old saves with sets inside tt.v1 still load. Don't break either format: people's training data is on their phones.
- **Background redraws:** anything that redraws because of sync, sign-in or friends must call `bgRender()`, not `render()`. It waits until no finger is on the screen, nothing is scrolling, animating or being typed, and no sheet is open (so callers don't check that themselves).
- **Plan schedule:** it's cached by a fingerprint of what it reads (`schedSigNow`). If you make `planSchedule()` depend on something new, add that to the fingerprint.
- **Outside data:** anything from friends, the shared database, received gifts or imported backups goes through the `clean*` sanitizers, and all text shown is passed through `esc()`. If you add an outside service, it must be allowed in the CSP.
- **Editing app.js:** make targeted edits. Never do wide cut ranges or blind regex renames. One over-wide edit deleted helper functions and crashed the Plans tab (v0.21), and a rename once changed text in the UI.
- **Look and feel:** keep the iOS look. Movement uses the weighted springs `var(--ease-screen|sheet|soft)` with `var(--dur-…)` (see DECISIONS → Motion; app.js timeouts must match), nothing should change instantly, and actions get a `haptic(kind)` ('select', 'impact', 'success', 'warn', 'error'). Glass floating controls, and respect reduced motion. Colours: blue = actions, red = destructive/today/badges, green = done/active, orange = personal records (the pink theme changes some of these: DECISIONS → Pink theme).

## Testing
Needs Python 3 with Playwright and Node (for `dev/scan.js`). The dev scripts use Chrome at `/usr/bin/google-chrome` if it's there, otherwise Playwright's own Chromium. On this Mac (Python 3.9) a virtual environment in the session's scratchpad works well (it's gone after a reboot; reinstalling takes a minute):
```
python3 -m venv <scratch>/venv && <scratch>/venv/bin/pip install playwright pillow && <scratch>/venv/bin/python -m playwright install chromium
mkdir -p <scratch>/nm && cd <scratch>/nm && npm i acorn acorn-walk     # for dev/scan.js (run it with NODE_PATH=<scratch>/nm/node_modules)
```
Then run the dev scripts with `<scratch>/venv/bin/python`.
If these aren't installed yet, tell Lukas what you're installing and why (he may need to approve).
Before every push:
1. `node --check app.js` and `node dev/scan.js` (lists undeclared or unused names).
2. `python3 build.py`
3. Serve the repo (`python3 -m http.server 8765`) and run `python3 dev/crawl.py`. It opens every screen and sheet in light and dark mode. The only expected output is `log redirected to day`.
4. Run `dev/test-shared.py` (rules shared with β) and the scenario tests that match the change: `test-numpad.py`, `test-schedule.py`, `test-day.py`, `test-send.py` and `test-sync.py` (these two need the mock server on 8767, see dev/README), `test-gestures.py`, `test-motion.py`, `test-swipe.py`.
5. For refactors, serve the previous version (`git show HEAD:app.js` etc. into a temp folder) on another port and run `python3 dev/difftest.py OLD_PORT 8765`. It compares every screen with the same data. `dev/perf.py` measures speed and `dev/fuzz-schedule.py` stress-tests plan scheduling.
6. Take screenshots (`dev/screenshots.py`) and actually look at them, in light and dark.

Start the local servers in the same command as the tests if your shell kills background processes. Make sure no old server is still holding the port, or you'll be testing stale files.

## Letting Lukas try a change before it goes live
Serve the repo on this machine (`python3 -m http.server 8765 --bind 0.0.0.0`) and give him `http://<this computer's local IP>:8765` to open in Safari on his iPhone, on the same Wi-Fi. Sign-in won't work there, because only the github.io domain is authorised in Firebase, but everything else does. If he wants to test it as the installed web app, push and he reopens it.

## Making the web app match β (since 2026-11-30)
Lukas asked for the web app to look, feel and behave as close to β as possible, in small releases he tries locally first. The agreed list is done (v0.31 to v0.35.1). For more web work, start with **`docs/WEB-HANDOFF.md`**: what was matched, what the web can't do, and how to test against β.

## Working on Training β (`ios-native/`)
Active work since 2026-11-12. Start with `ios-native/HANDOFF.md` (where it stands, rules, code map, how to test; keep it to what's true now, finished work goes in `HANDOFF-HISTORY.md`), then `docs/NATIVE-REBUILD.md`. Don't touch the web app for β work, and don't touch `ios-native/` for web work. Lukas gets a new β build on his phone by pressing ▶ in Xcode, or automatically within ~4 days: this Mac re-signs and installs the latest commit on `main` by itself (`ios-native/README.md` → "It renews itself"), so don't commit half-finished work to `main`.
- Build only: `ios-native/dev/run-sim.sh`. Build, install and launch: `ios-native/dev/run-sim.sh launch <UDID>` (`CONF=Release` for the optimised build, e.g. performance checks with `-perfData 104 -perfLog 1`).
- Tests: `xcodebuild test -project ios-native/Training.xcodeproj -scheme Training -destination 'platform=iOS Simulator,name=iPhone 17'`; one test: add `-only-testing:TrainingTests/<Class>/<method>`. Expected values for ported logic come from app.js itself (run it in node), not by hand.
- **Lukas may be using the booted Simulator.** Use a second one (iPhone 17 `E641F2E5-E089-4733-A07E-CFB29E612F7F`), drive it with the iOS Simulator tool, and shut it down afterwards.
- If builds fail with "There is no Info.plist found at …/SourcePackages/artifacts/…", macOS cleaned part of the build folder: `rm -rf "$TMPDIR/training-native-dd"` (Debug) or `rm -rf "$TMPDIR/training-native-ddr"` (Release), and build again.
- **Sheets:** follow the rules at the top of `Training/UI/Common/SheetFlow.swift` (one movement, `onDismiss` instead of delays); `SheetRulesTests` enforces them.
- Animations: record with `xcrun simctl io <UDID> recordVideo --codec=h264 --force out.mp4` (stop with `kill -INT`), then `swift ios-native/dev/frames.swift out.mp4 <existing dir> 20 4` and `swift ios-native/dev/montage.swift <dir> <first> <last> <step> <cropTop> out.png`, and look at the frames. Screenshots alone hide hitches.
- Colours: sheets use iOS's own sheet colours in dark mode (#1c1c1e / #2c2c2e via `Color.bg` / `Color.card`); the main tabs stay black. Small pop-ups over the exercise screen are drawn by the page (`PopUpHost`), not sheets; views inside close with the `popUpClose` environment value, never `dismiss` (which would close the exercise screen). The why is in HANDOFF and DECISIONS.

## Open items and ideas he hasn't decided on
- Not confirmed: the admin doc `admins/<his uid>` in Firestore (lets him remove anyone's shared database entries), and the account hardening steps (2-step verification on Google and GitHub, restricting the Firebase API key to the github.io site, etc.; see DECISIONS.md → Security).
- Coaching switch: a friend can add workouts to your calendar (per-friend permission, off by default).
- More tracking types (time, distance, bodyweight).
- What friends can see (body weight later?).
