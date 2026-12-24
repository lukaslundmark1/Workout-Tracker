# Training tracker: decisions log

The feature and design history, with the reasons. See `CLAUDE.md` (repo root) for how to work on the project and how Lukas likes to work. Add new decisions here as you make them.

## Platform
- PWA (installable web app). Works on iPhone (Safari → Add to Home Screen) and Android (Chrome → Install app).
- Code: GitHub repo `lukaslundmark1/Workout-Tracker`, branch `main`, all files at the repo root. Pushing to main deploys to GitHub Pages: `https://lukaslundmark1.github.io/Workout-Tracker/`.
- Backend: **Firebase project `workout-tracker-705ae`, free Spark plan** (free for two people, never pauses).
  - Auth: Google + email/password. Email-link sign-in is enabled in the console but not used.
  - Authorised domain: `lukaslundmark1.github.io`. Firestore is in europe-north1.
  - **Security rules live in the repo as `firestore.rules`.** Lukas pastes them into Firebase console → Firestore → Rules → Publish whenever they change. He confirmed on 2026-11-11 that the latest rules are published.
  - Admin = a doc `admins/<user id>`, created by hand in the console. It lets that account remove anyone's shared database entries. Not confirmed whether Lukas has created it.
  - Firebase web SDK bundled locally as **`firebase-<hash>.js`** (currently `firebase-346e04e6.js`).
  - Sign-in, sync and friends were confirmed working with a real friend on 2026-11-10.
- Data on the device:
  - **Since v0.26, `tt.v1` holds everything except the sets** (`sets: []`, plus `setMonths: ['YYYY-MM', …]`). Each month's sets are in `tt.v1s.YYYY-MM`. Older saves (sets inside tt.v1) still load and are split on the next save. Write order is months → tt.v1 → remove stale months, so a failure part-way never loses data.
  - `exercises: [{id, name, track, instructions, video, lib?, muscle?, equip?}]`
  - `workouts: [{id, name, items: [{exId, sets}]}]`
  - `days: { 'YYYY-MM-DD': { items, workouts: [{id, name}], plan?: {id, index}, pinned?, rest?, absorb?, session?: {start, end?} } }`
  - `sets: [{id, exId, date, slot, weight (kg), reps, ts}]`. **Only ticked sets are logged.**
  - `plans: [{id, name, weeks (0 = ongoing), days: [{workoutId | null}]}]`
  - `activePlan: {planId, begin, start} | null` (old `shifts` from v0.17 and earlier are ignored since v0.19)
  - `settings: {units, theme, weekStart, defaultSets, name, code, accent?}` (`accent: "pink"`; blue = no `accent` at all)
  - Other keys: `tt.lib` = cached copy of the shared database; `tt.rest` = running rest stopwatch (device only); `tt.sync.<uid>` = sync bookkeeping (includes `from`, see Performance); `tt.owner` = which account owns the data on this device.

## Build and deploy
- **Files (since v0.23):** `index.html` (page + CSS + Content-Security-Policy), `app.js` (all code; never inline `<script>` or `onclick=""`), `firebase-<hash>.js`, `sw.js`, `firestore.rules`, `build.py`.
- **Before every deploy, run `python3 build.py`.** It stamps `app.js?v=<hash>` into index.html, rewrites the sw.js ASSETS list, bumps `CACHE` on every run, and checks the CSP is present. v0.26 shipped as `tt-v36`, `app.js?v=24121872da`, commit `6bb9b86`.
- Before pushing, run the screen crawl (`dev/crawl.py`). It caught a v0.21 crash where an over-wide edit deleted helpers.
- Whenever the Firebase bundle changes, rebuild it with esbuild and **give it a new content-hash name**. Update the import in app.js and delete the old file.
- **Service worker (v0.26):**
  - The app page is served **cache-first from the service worker's own cache**: instant launch, no network wait, works offline. Other files are cache-first too.
  - A new deploy means a new sw.js, which installs in the background (skipWaiting + clients.claim).
  - app.js reloads into the new version automatically if the update lands within 20 s of opening, before the first tap, and with no sheet or number pad open. Otherwise the new version is used at the next launch.
  - `registration.update()` runs whenever the app comes back to the foreground.
  - Before v0.26 the page was network-first, so every launch waited on the network.

## Performance (v0.26)
Lukas asked on 2026-11-11 for a full performance and native-feel pass. Measured with `dev/perf.py`: 2 years of data (about 10,000 sets), CPU slowed 4x. Milliseconds until the frame is drawn, before → after:

| Screen or action | Before | After |
|---|---|---|
| History | 355 | 32 |
| Exercise detail | 331 | 35 |
| Tick a set | 91 | 35 |
| Save | 57 | 16 |
| Open exercise | 58 | 26 |
| Switch tab | 76 | 46 |
| Today | 47 | 22 |
| Database | 84 | 49 |
| Move-back sheet | 60 | 30 |
| Sync check | 73 | 38 |

With two months of data, most things are 1.3–2x faster and the move-back sheet is 8x faster.

What changed:
- **Set index `ix(src)`:** Maps by exercise, by day and by exercise+day, plus each exercise's dates. Helpers: `setsOf`, `setsOn`, `hasSets`, `exSets`, `exDates`, `prevDateOf`. The index stays valid while it's the same array with the same length; sets added with push are slotted in incrementally. Rule: add sets with push, remove them by making a new array. Editing weight or reps in place is fine.
- **Dates:** formatters are made once (Intl.DateTimeFormat) and each day's text is memoised; month names are precomputed; `dk()` is faster.
- **Plan schedule cache:** cached by a fingerprint of what it reads (`schedSigNow`): today, the plan, which workouts exist, and each stored day's rest/pinned/plan/workouts/trained markers. The fingerprint is computed once per task. The walk through past days is kept (`pastWalk`), so changes from today on only redo the future. Verified identical to v0.25 with `dev/difftest.py` and 1,200 random steps of `dev/fuzz-schedule.py`.
- **Saving:** sets are stored per month (see above), and only months that changed are rewritten. Change detection compares object identity plus weight/reps/slot, with no stringify.
- **Sync:**
  - A set's hash is remembered until its weight, reps or slot changes.
  - Sync bookkeeping is written 1.5 s later; it's flushed when the app is hidden or the user signs out, and cancelled on wipe.
  - Unsynced changes are sent immediately when the app is hidden.
  - **The listener query is stable between launches** (`cloud.sync.from`, which moves on about once a month). Firestore can then answer from its last result plus what changed, instead of reading every cached record from IndexedDB at every launch.
- **Firebase start:** it loads just after the first frame, at a moment no finger or scroll is active (2 s at most).
- **History:** drawn 12 cards at a time, with more added as you scroll near the end (IntersectionObserver). Redrawing the same screen keeps the number already shown.
- **Chart:** colours are CSS variables in style attributes (no getComputedStyle). The halo on the latest point pulses 3 times instead of forever.
- **`bgRender()`:** redraws triggered by sync, sign-in, friends or the shared database wait until no finger is down, there's been no scroll for 150 ms, no screen transition is running and the number pad is closed. Several requests become one redraw.
- **Smaller redraws:** the tab bar is only redrawn when the tab or the badge changes. The number pad only updates the number while you type.
- **Swipes:** the swipe pager builds the neighbouring pages ahead of time, while nothing is moving, so a swipe starts on its first frame.
- **Screen transitions:** the transition snapshot (`ghost`) only copies what's on screen and is a screen-sized window (`contain: strict`). Its top bar stays sticky.
- **Scrolling:** pull-to-close's non-passive touchmove handler is only attached on deeper screens and open sheets, so the main tabs scroll without waiting for JavaScript.
- **CSS:**
  - `html { touch-action: manipulation }`: no double-tap zoom delay.
  - No text selection or iOS callout on buttons, cells, chips, the week strip, the number pad, etc.
  - Glass controls that sit in the page (move buttons, set stepper) use the solid colour the blur would give (`--glass-solid`).
  - Hidden glass layers (the scrolled-header bar at the top, the toast, the rest pill) are `visibility: hidden`, so nothing is blurred while they're off screen.
  - `:has()` rules were replaced with body classes `has-pdots` and `rest-on`.
  - `content-visibility: auto` on history cards and database rows.
- **Bug fixed while testing:** count-up numbers could flash a negative value for one frame.
- **Ideas not done:** minifying app.js (small gain, adds a build dependency); a launch image.

## Fixes from the full review (v0.27, 2026-11-11)
Lukas asked Claude Code for a review of the whole app ("rebuild if you have to"). The verdict was **no rebuild**: the app is fast, tested and feels native, and a rebuild would risk people's data. Lukas approved fixing what the review found:
- **New day while the app is open:** iPhone often resumes the app instead of reopening it, so it used to keep showing yesterday as "today" (and sets ticked in the morning went on yesterday). Now `checkNewDay()` runs when the app comes to the foreground and every minute: the selected day follows to the new today, stale sessions are closed and the rest stopwatch stops. **Exception:** a workout that's still active (a set or start in the last 3 hours, e.g. training past midnight) keeps you on that day until it's finished or idle; `closeStaleSessions()` also leaves such a workout running.
- **Rejected cloud saves are retried:** records are still marked as synced when sent, but if Firestore turns the batch down the marks are taken back and the push is retried (15 s, doubling up to 5 min, also when the app comes back to the foreground). Before, a rejected save was never sent again until the record changed.
- **"Tracked by" removed from the exercise form:** it showed Weight × Reps but couldn't be changed. New exercises are weight × reps; existing ones keep their `track`. Bring it back if more tracking types are added.
- Review decisions: Lukas chose **exercise notes**, a **smarter finish time** and a **Today icon showing today's date** as next features. He does **not** see a white flash at launch in dark mode (no launch image needed). Not chosen for now: progress hint, muscle groups on the Exercises list.
- Longer-term note: localStorage is limited to about 5 MB; with sync bookkeeping that's several years of heavy logging. Moving sets to IndexedDB is the fix if it ever gets close.

## Notes, finish time, Today icon (v0.28, chosen by Lukas in the review)
- **Exercise notes:** `exercise.note` (up to 200 characters), e.g. "seat on 4". Shown on the exercise's log screen under Last time (tap to edit in a small sheet; "Add a note" link when empty), editable in the exercise form, shown on the exercise's page in the Exercises tab. Private: not included when sending workouts/plans or sharing to the database. Kept in backups (`cleanExercise`).
- **Smarter finish time:** if the last ticked set was more than 15 minutes ago, the Finish sheet ends the workout at that set ("Started 17:50 · ends at your last set, 18:42") instead of now. A running timer now keeps its start time and the duration sets the end (before, the end was always "now" and the start moved).
- **Today tab icon:** a page showing today's date (like the iPhone Calendar app icon) instead of a calendar with a dot, so it no longer looks like the calendar button. The tab bar redraws when the date changes.

## Motion with weight and haptics (v0.29, asked for by Lukas)
Lukas asked for slide-ups and slide-downs that are a bit slower and "feel like they have weight", nothing happening instantly, and haptics like Apple's.
- **Springs:** `--ease-screen`, `--ease-sheet` and `--ease-soft` in index.html are CSS `linear()` curves sampled from real spring physics (response/damping .52 s/.86, .48 s/.84, .42 s/.9). They accelerate, glide, go a hair past the end (about 4 px on a screen) and settle. `--dur-*` is the time to come fully to rest (.69 s, .64 s, .49 s); app.js waits the same (`SCREEN_MS`, `SHEET_OUT_MS`, `SWIPE_MS`, `PULL_MS`). Safari older than 17.2 falls back to the iOS curve. Measured: the old slide-up covered 75% of the distance in the first 0.1 s; the new one 30%, most of it by 0.3 s, at rest by 0.7 s.
- **Uses:** screens sliding up/down, sheets, the number pad, the tab bar stepping aside, the rest pill, swipes between exercises/days, pull-to-close, the week selection capsule, tab switches, rows moving while dragging.
- **No more instant changes:** a new set row grows in; removing a set, an exercise from a day, a workout row or a plan day folds it shut first (`collapseOut`); an unticked set's ring settles back; ticked set numbers fade to full; the week arrows slide the new week in from its side; calendar months slide; switching Plans/Workouts or picker segments and library filters eases the content in (`state.soft`); Instructions opening eases in; the active page dot grows.
- **Haptics (`haptic(kind)`):** 'select' light tick (tabs, segments, chips, switches, week days, page dots, wheel rows as they pass the middle, steppers, chart scrubbing, dragged row passing another, page turns), 'impact' (ticking a set, starting the timer, deleting a row, picking up a row to drag, pulling past the close point), 'success' double (finish workout, PR, all sets done, sent, friend request, plan started), 'warn' (arming any "tap again to delete"), 'error' triple (ticking a set without numbers). iPhone: ticks from a hidden system switch (iOS 18+); Android: vibration patterns. Segments, chips, switches, week days and page dots get theirs from one document-level listener.
- **iPhone haptics fixed (v0.29.1, 2026-11-11):** Lukas felt no haptics at all. Cause: iOS 26.5 stopped playing the switch haptic when the switch is toggled from code (`label.click()`), which every earlier version relied on. Now (like the ios-haptics library) each control that should tick gets an invisible `label.hx` laid over it with a hidden `<input type=checkbox switch>` inside; the real tap lands on the label, the label flips the switch with a trusted click, and iOS ticks. A MutationObserver adds the labels to whatever is drawn (`HX_SEL` lists the controls). Because most taps redraw the screen (which would remove the label before it flips its switch), the tapped label moves to `body` during that click and is removed right after. Click handlers that look at `e.target` must use `e.composedPath()` instead (the number pad does). Limits on iPhone: one tick per tap (no double/triple patterns), and no ticks for things that aren't taps (wheel rows passing, pulling past the close point, dragged rows, swipes); those still tick on Android and older iPhones. The app's own on/off switches got the `switch` attribute so they tick natively. Tested as an iPhone in the test browser: every listed tap flips its switch once and still does its job; the feel itself can only be checked on a phone. Needs iOS 18+ and Settings → Sounds & Haptics → System Haptics on.
- **Bugs found and fixed while testing:** (1) pull-to-close lost the rest of the gesture once the screen underneath was drawn (touch events go to the element first touched, and it had been removed), which left a frozen snapshot of the old screen on top; it now also listens on that element. A finger that stops before lifting no longer counts as a flick. (2) The number pad's "tab bar steps aside" CSS used `pad-open` while app.js sets `np-open`, so it never applied (since v0.25).
- dev/test-gestures.py now pulls slowly for the short-pull case, swipes from the title (a swipe starting on a set field is ignored on purpose) and checks no snapshot is left behind; before, it passed while testing the wrong thing.

## Native iPhone app (v0.30, 2026-11-11)
Lukas asked for a free way to have it as a real iOS app (for real haptics). Options discussed: stay a web app; a native shell installed with a free Apple ID (re-sign every 7 days, max 3 such apps per phone, own phones only); or the $99/year developer program (TestFlight for friends / App Store). He has a MacBook and chose the native shell. Details and build steps: `native/README.md`.
- **Capacitor 8 shell in `native/`** that loads the **live site** (`server.url`), so every push reaches it with no rebuild; Lukas only re-runs it from Xcode weekly. Offline works because the live site is an app-bound domain (`WKAppBoundDomains` + `limitsNavigationsToAppBoundDomains`), which lets the service worker run in WKWebView. `www/offline.html` is shown only if the first-ever load fails.
- **app.js:** `NATIVE` is true only inside the shell (Capacitor's injected bridge). Then `haptic()` uses the Haptics plugin (selectionChanged / impact MEDIUM / notification SUCCESS, WARNING, ERROR), the invisible haptic labels are not added, and `applyTheme()` sets the status bar style. The Google sign-in button is hidden in the app (Google blocks sign-in in embedded web views); a note explains using "Forgot password?" to add a password to a Google account. Everything else is unchanged; the web app behaves exactly as before.
- iPhone only, portrait only, plain launch screen in the system grouped background colour (matches the app in light and dark), icon redrawn at 1024 px.
- Not testable here (no Mac/iPhone): the Xcode build, real haptics, offline inside the app, sharing a backup file from inside the app. Tested in the browser with a stand-in bridge: each action calls the right native haptic, status bar follows the theme, no errors; web test suite unchanged.

## Fixes after the first days in the iPhone app (v0.30.1, 2026-11-11)
Lukas: "Works. Lots of bugs." From now on the app is **iOS first** (the native app), the web page second.
- **Slide-up became instant after switching tabs:** the tab-switch animation class (`tab-in`) was never removed, and `#app.tab-in` out-ranked `.enter-up`/`.under`, so every later screen appeared instantly. It's now removed when done, `go()` clears it, and the CSS lets a sliding screen win.
- **New Exercise sheet "shoots up, scroll down a lot":** every tap inside an open sheet (a chip, a switch) redrew it, replaying its slide-in from below and resetting its scroll to the top. An open sheet now redraws in place (`.still`, scroll kept); a different sheet replacing it starts at the top without sliding in again.
- **Keyboard:** the native app has `@capacitor/keyboard` with `resize: native` (the app shrinks above the keyboard instead of iOS shifting the page; the keyboard's toolbar is hidden). While typing, the tab bar, rest pill and page dots step away (`body.kb-open`, from focus in Safari and from the plugin's keyboard events in the app). The page behind a sheet goes back to where it was when the keyboard closes and when the sheet closes.
- **Feels less like a web page:** pressing and holding no longer selects text or pops up callouts (except in fields, instructions and the friend code); inside the app, pinch and double-tap zoom are off.
- dev/test-motion.py checks both reported bugs.
- The native project changed (new plugin), so Lukas rebuilds once: fresh ZIP → `npm install`, `npx cap sync ios`, `npx cap open ios`, set the Team again, ▶.

## Fast swiping (v0.30.2, 2026-11-11)
Lukas sent a screen recording: swiping quickly back and forth between days made everything freeze slightly and jump around.
- **Cause:** after letting go, the page glides for ~0.4 s and only then is the screen redrawn for the new day. A new swipe during the glide started on the old page, and the redraw then landed under the moving finger (jump, two days overlapping).
- **`swipePager` rebuilt like an iPhone pager:** pages are numbered from the one on screen (…, -1, 0, 1, 2, …) and built on demand as they come into view, so quick flicks in a row go on to further days/exercises. Touching while it glides catches the row exactly where it is (read from the running transform) and you carry on; the screen is redrawn only once it has come to rest. A flick settles on the next page in the flick's direction, otherwise the nearest page (30% from rest turns one). Touching a gliding page doesn't count as a tap on it. Measured: the new day's title glides in and stays put through the redraw (no backward jumps).
- **Header steadied:** the Today button only shows when you're looking at another week (in this week today is in the strip, in red). Before, it popped in and out, and the month name shortened, on every swipe away from or back to today.
- dev/test-swipe.py covers fast swiping.

## 120 Hz in the iPhone app (native shell, 2026-11-11)
Lukas: the app feels like 60 fps, not 120. Cause: WebKit draws web content inside apps at about 60 fps even on ProMotion screens (the WebKit setting `PreferPageRenderingUpdatesNear60FPSEnabled`; Safari's own feature flag doesn't apply to apps). Fix, in `native/ios/App/App/AppDelegate.swift`: `AppViewController` (a `CAPBridgeViewController` subclass, set as the custom class in Main.storyboard) switches that setting off through WebKit's private `_features` / `_setEnabled:forFeature:` before the web view is created, guarded so it does nothing if the setting is missing. Info.plist also has `CADisableMinimumFrameDurationOnPhone` (lets the app's native parts run above 60 Hz). Private API is fine here because the app is installed from Xcode, not the App Store; it would need rethinking for App Store/TestFlight. Another app measured 60 → 120 rAF/s on iOS 26.5 with the same switch. Not testable here (no Mac/iPhone): needs a rebuild in Xcode; Xcode's log prints "Training: drawing at the screen's full refresh rate" when it worked.

## Fully native app, step 0: prototype (ios-native/, 2026-11-11)
Lukas asked to see what the app would be like fully rebuilt for iOS (`docs/NATIVE-REBUILD.md`). Built on his MacBook with Claude Code, tested in the iOS Simulator.
- **New SwiftUI app in `ios-native/`** ("Training β", bundle id `io.github.lukaslundmark1.training.native`), installed next to the current app. iOS 26+, no third-party code. The web app and `native/` are untouched.
- Prototype scope: tab bar, Today (week strip, swiping days, rings, progress, Finish, Add), the exercise screen (Last time, note, instructions, ticking, the app's own number pad, add/remove set, page dots, swiping), rest stopwatch, PR and "all sets done" toasts, Finish sheet. Made-up sample data only; no Firebase yet.
- Records use the web app's exact JSON shape (backup-compatible); ticking, suggestions, PRs, the pad's typing rules, Finish and stale sessions are ported line by line and unit-tested against app.js's results.
- Native choices made for the prototype: native Liquid Glass tab bar and buttons; removing an exercise is a long-press menu instead of the trash button.
- **Exercise screen slides up from the bottom (Lukas, 2026-11-11):** "whenever you click on an exercise, it comes up from the bottom. When you click off or swipe down, it goes back down", with Apple's weight and springs. It's a real iOS sheet (large, grabber visible, ⌄ button top left), so the slide, the finger-following pull-down and the spring back are Apple's own, and pulling down works together with scrolling. The first try (a zoom out of the tapped row) was replaced. The number pad, rest stopwatch and toasts live inside that sheet.
- **Step 1 + 3 done the same day:** backup import/export (Settings) with the `clean*` sanitizers ported (`Sanitize.swift`, checked to give exactly what app.js gives on a messy file), and the plan schedule ported line by line (`Plans.swift`) with the Today plan buttons and the Move back sheet. Verified by replaying 1,500 random plan changes recorded from app.js's own plan code (`ios-native/dev/schedule-fixtures.js`): every schedule, Up next, preview and stored day matches. A deliberately planted bug makes that test fail, so it really checks. Sample data now has a Push Pull Legs plan.

## Fully native app: Workouts tab (2026-11-11, asked for by Lukas)
- Plans | Workouts switch (remembered), lists as native inset-grouped lists; the active plan first with a green "Active".
- The plan screen and the workout/plan editors slide up from the bottom as sheets (like the exercise screen). Editors close with ✕ / ✓ only (no pull-down, so a half-made workout isn't lost by accident); their lists are in edit mode, so iOS's own red ⊖ removes and ≡ reorders (the same controls the web app draws). Delete / End plan ask with an iOS confirmation instead of "tap again".
- Same rules as the web app: name required; a plan needs at least one workout day; starting on day N sets `start = first − N`; starting or ending a plan drops untouched future plan days and moved rest days but keeps trained/started ones; deleting a workout turns its plan days into rest days; deleting the active plan ends it. "Coming up" rows open that day in Today.
- Not yet: "Send to a friend" (comes with Friends) and the full exercise form ("New exercise" from a workout makes one with just its name until the Exercises tab is built).

## Fully native app: Exercises tab, page dots fix (2026-11-11, asked for by Lukas)
- **Page dots "hopped" in** when an exercise opened (Lukas). A screen recording, frame by frame, showed them starting at the top of the sliding sheet and springing down to the bottom: the page was set just after the screen appeared, and the dots' "spring when the page changes" animation moved the whole row from where the half-laid-out screen had put it. Now the page is known before the screen is drawn, and the spring only grows/shrinks the dots themselves. Re-recorded: the dots ride up with the sheet at its bottom edge and never jump.
- Exercises tab as in the web app: list with search (always visible) and database matches; the exercise database (130 built-in, chips for muscle group and equipment, "In your list"); the exercise form (chips wrap; "From the exercise database…" / "Sign in to share…" note; delete asks with the number of logged sets); the exercise page and History slide up as sheets.
- Chart: Swift Charts with the web app's look (monotone line, soft fill, dots up to 24 sessions, ringed latest point, the same "nice" axis steps, first/last date labels, "12k" for big volumes), draws in once from the left, and dragging across it shows the session's value, date and best set with a tick per point.
- Existing exercises with a common name are linked to the database at start (muscle group and equipment filled in), like the web app. Shared database entries and sharing your own come with sign-in. YouTube videos open in YouTube (no embedded player yet).

## Fully native app: Add exercise at the top, chart ranges (2026-11-11, Lukas)
- Exercises tab: **Add exercise sits right under the search field** ("once you have a lot of exercises that's too much scrolling to make a new one").
- **Chart ranges 3M / 6M / 1Y / All** (Lukas: "all time, 3 months, 6 months, 1 year"), a segmented switch under the chart, remembered between screens and launches; default All. "Latest" is always the latest session; the change ("+15.6 kg since …") and Best are for the range shown. A range with no sessions says "No sessions in the last 3 months." Native app only for now (the web app's chart has no ranges).

## Fully native app: reorder, trash, pausable timer, workout summary (2026-11-11, Lukas)
- **Reorder on Today:** drag ≡ (follows the finger at once) or press and hold a row (0.3 s), with the iPhone's haptics: a firm tap on pick-up, a tick for each row passed, a soft tap on drop. The lifted row grows slightly with a shadow; the others slide out of the way on springs; the day pages hold still while dragging. The order is stored on the day like the web app's drag.
- **Red trash on each row** (like the web app): removes the exercise from that day; with logged sets the first tap turns it into a red "Delete" (warning haptic, back after 3 s), the second removes it and its sets for that day. Emptying a planned day yourself still makes it a moved rest day. The long-press menu was dropped (long press now picks the row up).
- **Timer:** tap Start; tap to pause (orange ⏸, time frozen, grey); tap to carry on. Tapping no longer opens Finish; **only Finish workout ends a workout**. Finish workout now shows on Today whenever today has exercises (and on a day whose timer is running). Because the shared data format has no "paused" (and the web app must keep working), the pause is stored on the phone only; resuming moves the session's start later by the paused time, so the duration the web app shows is right. Finishing while paused ends the workout at the moment it was paused. The web app's timer is unchanged.
- **Workout summary** (port of the web app's): slides up after Finish, and from a "Workout summary" button on a finished day. Check pops in, numbers count up, PRs, each exercise's best set ▲/▼ % against last time (rounded like JS), tap an exercise to open it, Done. "Same" is shown as a grey = sign (Lukas: nicer than the word), between the green ▲ and the red ▼.

## Fully native app: quick deletes, workout search (2026-11-11, Lukas)
- **Bug: deleting exercises quickly made them come back.** A row that's fading out could still be tapped, so a quick tap landed on it instead of the row sliding up. Once the day was empty, that tap "emptied" it again: the moved rest day was dropped and the plan filled the day back in. Fixed twice over: removing an exercise that's no longer on the day does nothing, and a leaving row ignores taps (quick taps reach the next row). Reproduced and checked on a second simulator; test added.
- Today → Add: on the Workouts side the search says "Search workouts" and filters your workouts (typing used to jump to Exercises); the Exercises side says "Search exercises".

## Fully native app: accounts and sync (2026-11-11, step 2 of the plan)
- **Same account, same data:** email + password sign-in to the same Firebase project; every record syncs both ways in the web app's exact document format (`u` on every write, `{deleted, u}` tombstones, `meta/settings` + `meta/active`). A line-by-line port of app.js's sync (first-sign-in merge where the account wins, hash per record, stable listener query, batches of 400, retry 15 s → 5 min). Checked against the web app with both talking to Firebase's local emulators: sets, edits, deletes, workouts, days, plans (the same schedule in both after a Move back), settings and the friend code.
- **Sign-in sheet** like the web app's (email, password, Create account, Forgot password?, friendly errors; the Google note). Native password AutoFill works. No Google button (needs the GoogleSignIn SDK; only if Lukas asks).
- **Settings:** name with the initial avatar, account row with a status badge (green "Backed up", "Syncing…", orange "Offline — will sync later", red "Sync problem"), Sign out (sheet with "Remove my training from this phone", on unless offline), Default sets, Delete account (password, then an iOS confirmation instead of "tap again"; "Export a copy first").
- **The made-up sample training is never uploaded:** the first account to sign in on the phone starts from its own training. "Start over with the sample data" is only offered before any account has signed in on the phone.
- **Safer than the web app in one case:** what was last synced is only trusted if the phone's data already belonged to that account. In the web app, if person B signs out with "Remove my training" and person A (who used the phone before) signs in again, A's whole account is tombstoned. Not fixed in the web app yet (ground rule: don't touch it in the rebuild); Lukas told.
- Needs Lukas to register the iOS app in Firebase (`GoogleService-Info.plist`); until then sign-in is greyed out with a note.

## Fully native app: Finish per workout, scrolling, drag limits (2026-11-11, Lukas)
- **Each workout on a day has its own timer and Finish** (Lukas: "separate finish workouts for each of them. Even on a day where you have already worked out, you should still be able to work out"). "Finish Pull" sits under Pull's exercises; once finished, the header says "Finished in 42 min" (green) and a "Workout summary" button shows that workout's summary. The first set ticked in a workout starts that workout's timer; the exercise screen's timer is the timer of the workout on screen. Stored as `sessions` on the day (native only); the day's shared `session` spans them so the web app still shows in progress / finished. The day only reads "Finished" when every workout is.
- **Scrolling with a finger on an exercise works again:** press-and-hold to pick a row up is now the iPhone's own long press (a finger that moves first scrolls the page; a quick tap still opens the exercise). ≡ still drags straight away.
- **A dragged exercise stops at its workout's first and last place**, however far the finger goes.

## Fully native app: days hold workouts, Move replaces Move back (2026-11-11, Lukas)
- **A day's exercises are grouped by workout** (Lukas: "days to be able to have multiple workouts… exercises clustered within a workout"). Each workout is a header (arrow to fold it, open by default; folded shows "4 exercises · 3 of 12 sets") above its card. Exercises added on their own go in **"Other exercises"** at the bottom ("Exercises" when it's the only group). Reordering is within a workout. The exercise screen says which workout ("Exercise 2 of 8 · Legs").
- **The same exercise can be in two workouts on one day, with separate sets** (Lukas chose this over showing it once). History, charts, PRs and the summary still count a day's sets per exercise.
- **Move (per workout) replaces Can't make it today / Move back a day / Undo move / Do X today / Do it today.** It opens a month calendar (ring = planned, dot = trained, the workout's day in blue); tap a day and it moves there, next to whatever that day has (Lukas: add alongside). Only a workout with nothing logged can move. Moving a plan workout moves **only that workout**; every other planned day stays on its date (Lukas). Emptying a planned day yourself now skips it the same way (nothing else moves).
- **Native app only** (Lukas). Stored with small extras the web app keeps but ignores: `w` on a day's items and on sets (the workout), `moved` on a day's workout, `away` on a day. The web app will show those days differently: moved plan workouts may appear on their old days, and an exercise in two workouts shows as one with the sets merged. Days the web app moves the old way are still read correctly (the 1,500 replayed web plan changes still pass).

## Fully native app: Friends, profiles, sending workouts and plans (2026-11-12, step 6 of the plan)
- **A port of the web app's Friends in the same Firestore documents** (`codes`, `links`, `gifts`, friends' `users/…` read through the published rules), so a Training β user and a web-app user can be friends, see each other's training and send each other workouts and plans. Checked end to end against the web app on Firebase's local emulators: code reserved, request (both directions), accept (with or without sharing), the friend's profile, workouts, an exercise's graph and full history, sharing off (the rules then refuse the read), send a workout and a plan both ways, add (plan added, not started; names get "(friend)" when taken; exercises reused by database id or name), decline, unsend, remove friend, a name change reaching the code and every link.
- **Same layout as the web app,** with native pieces: the Friends tab is an inset list (your profile, Inbox, your friend code with Share invite (the iOS share sheet) and Copy code, Requests with Accept / ✕, Friends, Sent with "Waiting" / ✕), + adds a friend. The red number on the tab is requests + things sent to you. A friend's page and your own profile slide up; inside them All workouts → a workout → an exercise's graph slide in from the side (the chart and history are the Exercises tab's own, fed with the friend's sets). Pull down (or ↻) reloads a friend's training. Remove friend asks with an iOS confirmation instead of "tap again".
- **Send to a friend** is at the bottom of the workout editor (sends what's in the editor, like the web app) and the plan screen; a friend's page has "Send a workout or plan" with the history of what you've sent (Waiting / Added / Declined, ✕ to unsend). Adding something a friend sent opens the Workouts tab at it.
- Everything from another person is cleaned like the web app's (`Clean.*` for friends' training; gifts with the web app's limits: names 60, instructions 2000, 60 items, 120 days, sets 1–10). The import matches app.js exactly on a messy gift (test made from app.js's own code).
- **One fix not in the web app:** if the phone is briefly offline when Friends starts, the friend code is fetched again a few seconds later (the web app shows an error until reopened).
- Big blue buttons now look dimmed when they can't be pressed (everywhere in the β app).

## Fully native app: calendar from the month name (2026-11-12, Lukas)
- Tapping the month name at the top of Today opens a calendar sheet (a blue ⌄ next to the name shows it can be tapped; Lukas asked for an icon so it's obvious). Months scroll from the first month trained (at least a year back) to a year ahead; same marks as Move (dot = trained, ring = planned), the selected day blue, today red, a Today button. Tap a day to go there. Jumps over 14 days now land at once instead of scrolling through every day between.

## Fully native app: videos linked to sets (2026-11-12, Lukas)
- **Where videos live:** options were (1) link to the video in Photos, (2) copy into the app's own iCloud space, (3) keep inside the app. Lukas chose 1: free, no extra storage, works with the free Apple ID (2 needs the $99 account for iCloud), and with iCloud Photos the link survives a new phone because the set stores Photos' **cloud identifier** (same on every device on that iCloud account; `local:<id>` fallback when Photos can't give one). Firebase Storage was ruled out (needs the paid plan; videos are big). Deleting the video from Photos breaks the link (the player says so).
- **Per set** (Lukas). Stored as `v: [ids]` on the set document; absent when empty, so existing sets keep their sync hash. No rule change (sets have no field limits). The web app keeps the field (it stores incoming sets as they are) and doesn't show it; friends can't see videos; backups (`Clean.backup`) drop it.
- **UI:** "Link video" next to "Add a note" on the exercise screen → choose the done set(s) → Photos picker (videos only, several at once) → each chosen video goes on each chosen set. A blue video icon under the set number plays them; History shows thumbnails (with length) on those sets. The player swipes between a set's videos; ⋯ → "Unlink from this set". Untick + tick again keeps a set's videos (in memory). Needs Photos access (asked once); with "some photos only", picked videos may not play. Sound: the player switches the app to movie playback (`AVAudioSession` `.playback`) while open, so a video has sound with the phone on silent (iOS's default for apps muted it; Lukas reported no audio), and hands the sound back to other apps when it closes.

## Fully native app: History days open the exercise screen (2026-11-12, Lukas)
- Tapping a day in an exercise's History (from the exercise screen's "Last time" or the Exercises tab) opens that day's exercise screen on top, on that exercise (the workout it was logged in, if it's in two); swiping down or ⌄ goes back to History, like the summary → History. Each day card has a ›; a friend's history isn't tappable. The exercise screen now shows the date ("Thu 29 Oct · Exercise 1 of 4") when it isn't today.

## Fully native app: number pad kg ↔ Reps switch (2026-11-12, Lukas)
- Lukas: switching kg ↔ Reps was smooth with empty fields but choppy once a value was typed or logged. Cause: two animation rules on the pad (a 0.15 s fade keyed on the value, the spring keyed on the field); a switch that also changed the number shown took the fast one, so the capsule snapped across in ~4 frames. Now one rule: a switch (field, set or exercise changed) springs, typing a digit fades quickly. Checked frame by frame: the capsule now takes ~8 frames either way.
- "Next set ›" was cut to "Next..." at the standard text size on a 6.3" phone: the switch is a little narrower and the button text never truncates.

## Fully native app: performance and battery (2026-11-12, Lukas: "animation performance could be better")
- **Measured, not guessed:** a made-up training history (`-perfData 104` launch argument: 2 years, ~10,000 sets, its own file, sync off) and a log of dropped frames, slow work and redraw counts (`-perfLog 1`), both in `Model/Perf.swift`, plus Instruments' Time Profiler from the command line. The Simulator's timings jump ±150 ms between identical runs (the Mac is busy), so wins were confirmed by CPU time summed over repeated runs, not single frame drops.
- **▶ in Xcode now builds the optimised (Release) app** (shared scheme). It built the Debug app, which runs Swift and the Firebase SDK unoptimised: the same work was 2–5x slower (plan walk 14.5 → 2.6 ms, set index 14 → 6 ms, saving 10,000 sets 1.4 s → 25 ms). Tests stay on Debug.
- **The store:** "did the sets change?" is an O(1) storage check (was a compare of every set on every change); ticking/unticking/editing a set updates the set index in place (was a full rebuild, twice per tick); days as shown and the best-before-a-day used for PRs are remembered until the data changes; day maths is integer arithmetic on the keys instead of Calendar (~100x faster, same answers checked for every day 1995–2055); formatted dates are remembered. A tick's own work went 6–14 ms → 1–3 ms.
- **Today's pagers keep a window of pages** (±35 days, ±10 weeks) instead of 1,201 days and 181 weeks: SwiftUI measured every page on each change (~4 ms). The window moves only when scrolling has stopped near its edge, with the page put back in the same pass (moving it mid-scroll made the page jump 20 days). Jumps beyond an animated scroll land at once, as before; side effect: no 800-day limit.
- **Charts:** the draw-in was a mask animated from the chart's own state, so Charts redrew and animated every mark on every frame for 0.9 s, on top of the sheet sliding up. Now a card-coloured cover slides off in its own view (looks the same). Over 100 sessions the line is drawn from 100 shape-keeping points (first, last, best and lowest always kept); dragging still reads every session. Charts' CPU while opening an exercise: ~300 ms → ~30 ms.
- **Battery:** the running timer's blinking dot was a SwiftUI animation that redrew the app every frame while the exercise screen was open (~2.5% CPU, and the screen never dropped to a low refresh rate); now a Core Animation blink at ≤ 30 fps (0.2%). The timer and rest clocks tick when the shown second changes (the rest pill ticked twice a second; a paused timer doesn't tick). Saving the data and the sync state happens on one background queue, in order (an older save can no longer land on top of a newer one); stale plan days are tidied once after a burst of changes instead of comparing all data on every redraw.
- **Calendar months are plain rows** instead of a lazy grid in every month. Still left: opening the calendar measures every month above the one it opens on (~170 ms with 2 years); fixing it means rebuilding how the month list scrolls, not done.
- Not changed: opening a sheet costs ~100–200 ms of the system's own work on the first open; the sync push still checks every record's hash (~4 ms per change with 10,000 sets) because skipping it safely is risky.

## Fully native app: dark mode like the web app (2026-11-12, Lukas; sheet part undone 2026-11-13)
- Lukas: dark mode should look like the web app's; some menus were too light. Cause: iOS draws sheets one shade lighter
  in dark mode, and half-height sheets as grey see-through glass, while in the web app the exercise screen, History,
  summary, calendar, plans, editors and profiles are black pages with #1c1c1e cards.
- Sheets that are pages in the web app now use the page colours (`.pageColors()`, base interface level); pop-ups keep
  the web's sheet colours (#1c1c1e / #2c2c2e) and are solid at half height (`.sheetColors()`). Pop-ups that were a step
  lighter (note, Finish, set count) now match the web. Add exercise / workout uses the pop-up shade: a black half sheet
  had no visible edge over the dimmed page. Light mode is unchanged. Apple's menus and dialogs stay as they are.
- Also decided: keep the red trash icon on Today rows; keep the rest stopwatch as a floating pill for now (the
  strip above the tab bar is an option for later).

- Finish / Duration pop-up: Lukas said it was "the old grey colour" when opened from the stopwatch after finishing, and the
  layout was "a little too high". Shown two options (short floating pop-up vs a full-height black page), he chose the
  short pop-up: only as tall as its content, wheels shorter (150 pt) and without the lighter box behind them.
  It still turned the exercise screen grey (iOS lightens a sheet when another sheet opens over it), so on the exercise screen
  the pop-up is drawn by the page itself and darkens the page instead, like the web app.
- 2026-11-13: the black sheets were undone. iOS darkens the edge of a sheet behind another sheet to about #141415, which
  matches Apple's grey sheets (Lukas checked Calendar: "both sheets are the same exact colour") but showed as a lighter
  strip on black (History / Add exercise over the exercise screen). Lukas: "I want consistency", so all sheets use iOS's
  own sheet colours (#1c1c1e / #2c2c2e); the main tabs stay black. The page-drawn pop-ups and the new Duration row stay.
  Note and Link video work the same way now. Then the Duration part was redone (Lukas: wheels too low, "clunky"): one
  row "Started 20:36 · [1 h 05 min]" like an iOS Settings row; tapping the value opens the wheels inside the same card.

## Fully native app: "Scoreboard that plays" look (2026-11-14, Lukas)
- Lukas wanted more personality than a stock Apple app, with the flourish only in the moments that matter. Shown three mocked-up
  directions (bolder Liquid Glass, lively celebrations, scoreboard numbers), then three mixes; he chose the scoreboard look with lively
  motion, PRs shown in their set row (no pop-up), the per-workout bar without a "5/12 sets" count, and toned-down confetti (small
  one-colour streak bursts instead).
- Heavy rounded digits for numbers; done/PR tinted set boxes; gradients on the existing colour meanings; bursts on tick, PR and the
  summary; rolling digits; rows landing when an exercise opens; one-shot icon hops. Off with Reduce Motion. Details in ios-native/HANDOFF-HISTORY.md.
- Review fixes he picked: darker done gradient in light mode, week-strip dates grow less at large text. VoiceOver: not a concern for him.

## Fully native app: PRs per set and last week's values (2026-11-20, Lukas)
- **A set that beats the same set last time is a PR** (set 2 against set 2 of the last session of that exercise), even when
  another set that day has a higher estimated 1RM. Lukas: "the second set should also count". Beating = heavier with at least
  as many reps, more reps at least as heavy, or heavier with fewer reps when the estimated 1RM went up (he chose to count that).
  Lighter with more reps doesn't count. A set with no set of its own last time can only be a best ever.
- Look (he picked it from three options): every such set gets the orange PR look in its row with a chip saying what improved
  ("+1 rep", "+2.5 kg" against last time's set); the day's best ever (the old PR rule, unchanged) gets a trophy in its chip
  ("🏆 +2.5 kg", against the best before that day). Both get the orange burst and PR haptic.
- Also on Today's PR sticker and in the summary's Personal records (trophy line for a best ever with "Also set 2 +1 rep",
  ↑ line "Beat last time: set 3 +1 rep" otherwise). History and charts still mark best-ever sets only. β only; the web app
  still has one PR per exercise per day.
- **Suggested values:** a row keeps its own set from last time when you tick the set above it (it used to copy the set
  just ticked). Only a row with no set of its own last time copies the closest done set above it, then last time's last set.

## Web app: Swap, Delete workout, add into a workout, and safer sync (v0.38, 2026-12-24, Lukas)
Lukas: "the web app should be as identical as possible to the β app when it comes to features. Look for bugs as well and fix the root cause."
- **The same as β** (rules: "Fully native app: Swap, Delete workout, add into a workout"): Swap next to Add a note, a red trash can
  next to Move, "Add exercise" on the last page goes into that page's workout. β's own test cases run in `dev/test-shared.py`.
- **Adding and swapping from the exercise screen is a sheet over it** (database included), as in β, so it also works on a day opened from
  History. Today's "Add exercise / workout" stays a page; it now searches workouts too and lists their exercises.
- **Dragging a row** uses β's maths (`Reorder`): exactly under the finger, glides into its place. "Delete" is a trash can again after 3 s.
- **Smaller ones:** import asks with what's in the backup, errors under their field, the chart and Plans | Workouts are remembered
  (`tt.stat`, `tt.wSeg`), β's note sheet, Cancel on a new exercise goes back to the sheet it came from, a new workout can be sent.
- **Sync could empty an account.** What's missing on a device counts as deleted by you, and the web trusted what was last synced even when
  the data had been replaced (someone else signed in and out with "Remove") or couldn't be read. Now that record is only used when the
  data is that account's and loaded whole; otherwise everything is downloaded and merged. β had the first half already.
- **Also fixed at the root:** a first download that failed or was still running could overwrite the account's settings (nothing is sent
  until all of it is here); after switching accounts the phone's storage kept the other person's data; changes that arrived while a sheet
  was open were never drawn (`bgRender` waits instead of callers skipping it); edits to a set or note that sync had just replaced were
  lost; numbers typed in kg were read as lb when another device switched units; deleting an account that failed half-way stopped sync; a
  friend's page that couldn't load retried without end; odd gifts could break the Friends tab (cleaned on arrival: `cleanGift`,
  `cleanLink`); quick deletes in a row were ignored; the database's Edit mode stuck after pulling it down.

## Pink theme (both apps, web v0.37, 2026-12-23, Lukas, for his girlfriend)
- **Settings → Color: Blue (default) or Pink**, separate from Appearance: pink has its own light and dark. He chose from five
  looks on the real screens (Blush, Hot pink, Sakura, Berry night, Rose gold): "mix 2 and 4, light mode can have slightly more
  pink", then the **even mix** of three.
- Dark: plum-black page #0c040d, plum cards #231226, neon pink #ff5fae into violet #c088ff. Light: pink page #fde9f4, white cards,
  magenta #cc1478 into violet #8a2fd0. Finish, progress and "done" all use pink → violet.
- **Meanings:** done / active and today's date are pink too (red and green looked out of place). Delete and errors stay red,
  records stay orange. Text and ticks on the bright pink of dark mode are dark plum: white was too faint.
- **It's part of the synced settings** (like Appearance), so it follows the account. Blue writes nothing, so documents and backups
  of everyone else are unchanged.
- The app icon and the launch screen stay as they are.
- **Web:** `applyTheme()` sets `data-accent="pink"` on the page and one block at the end of the CSS swaps the colour variables
  (the same values as `Pink` in β's Theme.swift: change both together). His girlfriend uses the web app.

## No muscle groups or equipment on screen (both apps, web v0.36, 2026-12-23, Lukas)
- He never used them and they looked clunky. From options for each part he chose: the exercise database is **just search, A–Z**
  (no chip rows), the exercise form has neither field, and database rows show only the name. Not chosen: a filter button, muscle
  headings, one combined search without a database screen, folding the form, menu rows.
- The database screen's search still understands them ("chest", "legs machine"): names with the text first, then exercises whose
  muscle group or equipment matches (`Library.search`).
- **The data stays:** `muscle` / `equip` are still saved, synced, sent in gifts and copied from the database, so the format is
  unchanged and the web app keeps working. Editing in β leaves them as they are; exercises made in β have none.
- **Web (v0.36):** the same, with the same search (`libSearch`; β's test cases run in `dev/test-shared.py`). Sharing to the database
  no longer asks for a muscle group (the rules allow an empty one, so nothing to publish). Shared entries keep a line saying who
  added them ("Added by you"), because you can remove your own.

## Last time is one workout's sets (both apps, web v0.35.2, 2026-12-21)
- **Last time, the suggested values and the PR chips compare with one workout's sets:** the same workout's if it was done that
  day, otherwise the day's first with the exercise. Sets used to be mixed when last time had the exercise in two workouts
  (100 kg in Push and 60 kg in Legs suggested 100, 60, 100). Best-ever PRs, History and the summary's arrows still look at the
  whole day.
- **A set is compared with the set of the same number,** not the same place in the list: skipping set 2 last time made set 3
  count as set 2. Old sets without distinct numbers still go by place.
- **The summary's arrow for bodyweight exercises** (0 kg, so an estimated 1RM of 0) compares the most reps; going from no weight
  to some shows +100%. Before, β crashed when the summary opened and the web showed no real percentage.

## Fully native app: how sheets close (2026-12-21, Lukas)
- Lukas: after Swap → New exercise the pop-up stayed up while the rest slid away. The form and the sheet under it were closed
  separately, so iOS ran two animations after each other. "Make sure these types of bugs never happen again."
- **The rules** (in `UI/Common/SheetFlow.swift`): one movement (only the lowest sheet that should go is closed, by whoever opened
  it); what comes next opens when the old sheet has really gone, never after a guessed delay; a page keeps showing what it
  showed while it slides away; a confirmation is attached to its own button. `SheetRulesTests` fails if the code breaks the first two.
- Found by the same check and fixed: finishing a workout opened from History left the summary stuck behind it; the Finish sheet
  turned into "Duration" while closing; removing a friend showed your own name on their page; "Delete?" bubbles pointed at the
  top of the page instead of their button.
- **Why a form can't be saved** now shows under the field it's about; it was the form's last row, behind the keyboard.

## Fully native app: the "100× faster" pass and where the ceiling is (2026-12-12, Lukas)
Lukas asked for animation fluidity and performance at least 100× better, or proof that the ceiling is reached.
- **Measured with a fixed benchmark** (`-perfScript <repeats>` with `-perfData 104 -perfLog 1`, `Model/PerfScript.swift`): the
  app plays the same 21 steps by itself (swipe days, open an exercise, swipe pages, tick/untick, pad, calendar, tabs, chart)
  on a fixed day, and measures each: main-thread and app CPU, frames dropped, time lost to them. Commands go by
  notification (a store property redrew the screens and skewed the numbers). It includes a **control: an empty sheet**.
- **Fixes (all checked: same layout point for point, frames of the tick, calendar fling, light + dark, 79 tests):**
  `MinHeightLayout` (yesterday's fold fix) laid each Today page out three times per pass, ⅔ of the app's own CPU on Today;
  pager pages get the pager's height (`containerRelativeFrame([.horizontal, .vertical])`): the pagers measured a page's
  whole content to find its height in the first frame of a swipe/open (swiping back to a full day 3 dropped frames → 1);
  calendar months above the one it opens on are blanks of their exact height until they come on screen (`MonthSlot`);
  a set's digits change colour by fading a new text in (a colour change on a `numericText` text redrew it, blur and all,
  on the CPU every frame); numbers drawn many times use `Text(verbatim:)` (interpolated `Text("…\(x)")` is a localised
  key, parsed and looked up on every draw; the app has no translations); chart points worked out once.
- **Results (Simulator, median of 5):** calendar open: lost 184 → 115 ms, CPU −34%; exercise open 126 → 110 ms lost;
  tick/untick −16–19% app CPU; swiping back to a day 50 → 26–33 ms lost. Several steps already lose 0 frames (day swipe, page
  back, pad open/typing/close): every frame is on time, nothing left to gain.
- **Why 100× can't be reached (the proof):** (1) an *empty* sheet already loses ~46–50 ms opening and closing (UIKit's sheet
  presentation); with the 6 sheet steps at that floor and 0 everywhere else, the benchmark's total lost time could go from
  958 ms (start) to 286 ms at best: 3.3×, not 100×. (2) Training's own code (view bodies, store, model) is 3–5% of main-thread
  time after the fixes (Time Profiler, per step); removing it entirely would make the main thread ≤ 5% faster. The rest is
  SwiftUI / UIKit / Core Animation drawing and animating what's on screen. (3) Fluidity can't exceed every frame on time.
- Not done: a check on the phone itself (Instruments' Animation Hitches only works on a device; the Simulator's numbers
  vary ±15% and are not a phone's). `-perfData` no longer touches the sample-data flag, so it's safe to run on his phone.

## Fully native app: Swap, Delete workout, add into a workout (2026-12-11, Lukas)
- Lukas: you should be able to add and swap exercises in a workout that's planned for a day, and delete a whole workout at
  once. He turned down three mocked-up layouts (a ⋯ menu per workout, an Edit mode, row menus) and chose this himself:
- **Adding:** from Today's "Add exercise / workout" an exercise still goes to Other exercises; from "Add exercise" on the
  exercise screen's last page it goes into that page's workout.
- **Swap** sits next to Add a note and Link video on the exercise screen. It replaces the exercise in the same place with the
  same number of sets, on that day only (the saved workout and the plan don't change). Not once a set is logged for it in
  that workout (those sets belong to the old exercise).
- **Delete workout:** a red trash next to Move ("deleting a workout should be easy"). One tap when nothing is logged; with
  logged sets it asks once more with a red "Delete", like a row's trash, and the sets go too. A deleted planned workout
  counts that day as skipped; the rest of the plan stays where it is (same as emptying the day).
- **Dragging rows like Apple's lists:** the row you hold always stays exactly under your finger and the others move out of
  its way (Lukas: the earlier version, where the held row moved with the list, looked buggy). It lifts (grows a little,
  shadow fades in) and on letting go glides into its place while lowering, like iOS. Lukas: "feels right".
- No data format change. The web app has the same since v0.38.

## Backups keep β's extras; β's plan footnote (web v0.35.1, 2026-12-01, Lukas)
- **Importing a backup keeps β's extras in both apps** (it used to drop them, so a restored backup lost which workout each set
  and exercise belonged to, set videos, moved workouts and per-workout timers): `w` on sets and on a day's exercises, `v` on
  sets (at most 20 ids, each 1–300 characters), `moved` on a day's workout, `away` on a day (a date, else ""), `sessions`
  (at most 20, keys in JS sort order, cleaned like `session`). Only the backup path keeps them; friends' training is cleaned
  as before. The shared fixture (`ios-native/TrainingTests/Fixtures/messy-backup*.json`) has messy versions of every extra;
  its expected file is regenerated from app.js, β's SanitizeTests compares against it, and `dev/test-shared.py` now runs it
  against app.js too, plus an export → import round trip in each app.
- **β's plan screen footnote** said "tap "Move back a day"" (gone since Move per workout); it now reads like the web's:
  "Can't make a day? Open it in Today and tap Move on the workout: only that workout moves, the rest of the plan stays where it is."

## Web app: the rest of the β list (v0.35, 2026-12-01, Lukas)
Step 5 of `docs/WEB-HANDOFF.md`. Lukas chose (2026-12-01) **menus like β** for Settings.
- **Opening the calendar looked buggy (Lukas, v0.34 in Safari).** Cause, seen in both WebKit and Chromium: the page was
  scrolled down to the start month while the sheet was still sliding up, so every earlier month showed above the sliding sheet
  (the web scrolls the whole page, not the sheet). v0.34 only checked where it ended. Now the calendar draws only the months
  from its start month on (`state.calFrom`), so it slides up like any other sheet at scroll 0; once nothing is moving (no
  finger, no gliding scroll, no slide) the earlier months are inserted above and the scroll position moves by exactly their
  height, so nothing on screen shifts. Today inserts them at once. `content-visibility` on months is gone: its estimated
  heights were ~20 px off per month in WebKit, and Safari has no scroll anchoring, so months would jump while scrolling up.
  Cost: a full redraw of the calendar is 48 ms at 4× slowed CPU with two years (was 17); opening draws only ~13 months.
- **Tap highlight on Today's rows (Lukas didn't like it):** it was the generic `.cell:active` grey box, which on these rows
  covers only the middle (not ≡ or the trash) with square corners. β's row is a plain SwiftUI button, so now the row's content
  dims to .5 while pressed (back over .3 s) and nothing else; a row picked up for dragging is back at full strength.
- **Number pad:** pull it down to put it away (β: past 70 px, or a flick, i.e. where it would glide to in half a second of its
  speed is past 200 px); it follows the finger down, barely moves up, keeps its contents while sliding away, and a short pull
  springs back. A swipe that starts on the pad never moves the page any more (pull-to-close ignores `#numpad`, the pad cancels
  its touch moves, `touch-action: none`). A key under a swiping finger doesn't press. An empty field on a tick flashes red for
  0.55 s (in fast, out slow), as β, instead of staying red until you type.
- **Exercises tab:** Add exercise sits right under the search field; rows say "Last logged today / yesterday / Sat 28 Nov".
- **Chart ranges 3M / 6M / 1Y / All** under every chart that has the stat switch (exercise page, History, a friend's
  exercise), remembered on the device (`localStorage['tt.range']`, β's key), default All. "Latest" is always the latest
  session; the change and Best are for the range; an empty range says "No sessions in the last 3 months." The range start is
  today minus the months, a day past the month's end becoming its last day, like Swift's Calendar (31 May − 3 months = 28 Feb).
- **History → day:** your own History cards (from the exercise screen or the exercise page; not a friend's) have a › and open
  that day's exercise screen on top ("Fri 27 Nov · Exercise 1 of 4"), swipe between that day's exercises, and closing it comes
  back to History. The web keeps one screen per depth, so this is its own view, `dlog` (depth 3, `renderLog` under another
  name): while open it borrows `state.selected / logExId / logG` and `leaveDlog()` puts them back when you leave it (`go()`,
  pull-to-close, the new-day check). Left out on purpose there, because they lead to screens that belong to Today: the
  History button, Finish and Add exercise.
- **Summary → History:** an exercise (or PR) in the summary opens its History on top; closing comes back to the summary
  (`state.histBack`). It used to open the exercise screen.
- **Deletes ask with an iOS action sheet** (β's confirmationDialog, `confirmAction()`): delete workout ("Used in Upper Lower.
  Those days will become rest days." when it is), delete plan, end plan, remove friend, delete exercise ("Delete Bench press
  and 42 logged sets?"), erase all data, delete account. Replaces "tap again". The red trash on Today's rows keeps "Delete" on
  the first tap (Lukas chose that in β). Importing a backup keeps its inline confirm row.
- **Settings:** Units, Appearance and Week starts on are rows with the value and ↕; tapping one opens a small iOS-style menu
  growing out of the value with a ✓ on the current choice (Monday/Sunday spelled out, like β).
- **Rest pill** like β's: "REST 0:09 Barbell row" on one line, the name using the remaining width, ✕ that shrinks when
  pressed, a little narrower, solid enough that list text doesn't show through. **Friends (signed out):** a plain blue
  people icon instead of the green tile.
- **Fixed on the way:** after pulling a screen closed, the "finger on the screen" count stayed at 1 (the touch ended on an
  element already replaced, so the document never heard it), which held background redraws until the next touch.
- Tests: `test-gestures.py` also checks the calendar's slide (start month first, earlier months after, view unchanged), the pad
  swipe (short springs back, long closes, the page doesn't move) and History → day → pull back.

## Web app: sheets, the Finish card, the calendar from the month name (v0.34, 2026-12-01, Lukas)
Step 4 of `docs/WEB-HANDOFF.md`. Lukas chose (2026-12-01) to hide the tab bar on the deeper screens **like β**.
- **Sheet screens:** every screen above a tab's first one (`DEPTH >= 1`: exercise screen, History, summary, calendar, add
  exercise, database, plan view and editor, workout editor, exercise page, profiles) is drawn as a page sheet: `sheet-mode` on
  `<html>` (set by `syncSheetMode()` at the end of every `render()`) gives `#app` a top margin (`--sheet-top`: the safe area,
  at least 12 px), a rounded top (`--sheet-r` 36 px), a grabber, iOS's sheet colours in dark mode (`--bg` #1c1c1e, `--card`
  #2c2c2e, `--card2` #3a3a3c inside the sheet; light mode unchanged) and slides the tab bar away (like the number pad does).
- **What's behind:** `#behind` keeps a snapshot (a `ghost()`) of the screen the sheet came from, scaled to .96 and dimmed to .8
  over black (light mode: grey above the sheet, dark mode: black, as β). A sheet opened on a sheet stacks: the first snapshot
  hides and the sheet under it shows 8 px above the new one (`translateY(-8px) scale(.95)`, .72). Going back, the screen
  underneath comes forward from exactly there (`@keyframes under / underSheet`, `underAt()` for pull-to-close). At rest only
  the strip above the sheet and around its corners is drawn (`#behind.strip`, a CSS mask), above the page so it stays put while
  the sheet scrolls (the web scrolls the whole page, not the sheet). Only the tab's first screen and the latest sheet are kept;
  going back from a third-level screen shows the first screen behind (good enough, β pushes those inside one sheet anyway).
  The top bar of the root snapshot is hidden so its buttons don't peek out above the sheet.
- **Pull-to-close** also works by dragging a sheet's top bar when it's scrolled down (iOS lets you drag a sheet's bar); the
  tab bar comes back only once the pull closes (`dock-hold`).
- **Calendar:** the month name on Today has a blue ⌄ and opens the calendar (the calendar button is gone). It's β's
  CalendarSheet: ✕, "Calendar", Today; months from the first trained month (at least a year back) to a year ahead, opening on
  the selected day's month (or the shown week's); past days grey, today red, the selected day a blue rounded square, dot =
  trained, ring = planned. Months off screen skip layout (`content-visibility`) with their exact height (84 + 50 px a row), so it
  opens in the right place; 26 ms at 4× slowed CPU with two years of training.
- **Finish / Duration** (β's FinishSheet look): one short card. Counts, the switch, then "Started 20:36 · [1 h 05 min]" like an
  iOS Settings row; tapping the value opens the hour/minute wheels in the same card (open at first for a finished workout's
  Duration); footnote "Ends at your last set, 20:15." or "The timer wasn't running." The numbers are the same as v0.33.
- **Tab bar icons** filled like β's: two people, a dumbbell (Workouts), a list (Exercises), a gear; Today keeps its date page.
- **Week strip:** already matched β (white capsule, black text for a selected day that isn't today; black/light grey in light
  mode), nothing changed.
- Tests: `test-gestures.py` checks the calendar, top-bar drag and a sheet on a sheet; `test-send.py` closes a sheet before
  tapping the tab bar (it's hidden on sheets now).

## Web app: days hold workouts, Move, the pausable timer (v0.33, 2026-12-01, Lukas)
Step 3 of `docs/WEB-HANDOFF.md`. Lukas said yes (2026-12-01) to doing it **exactly like β**: "Can't make it today", "Move
back a day", "Undo move", "Do X today" and "Do it today" are gone from the web. Ported line by line from β's
`Model/Groups.swift`, `Sessions.swift`, `summary` (Library.swift) and the Today/Log UI; see "Fully native app: days hold
workouts, Move replaces Move back" and "Finish per workout" for the why.
- **Model** (app.js → "days hold workouts" and the session section): `normalized`, `groups`, `groupOf`, `gSets(exId, k, g)`
  (β's `setsOf(ex, k, g)`; the web's `setsOf` keeps its third parameter for the set index), `groupSets`, `logStart`,
  `addExercise`, `addWorkout`, `removeExercise`, `reorderExercises`, `clearEmptyDay` (β's: an emptied planned day is pinned
  with `away: ""`, nothing else moves), `canMove`, `moveGroup`, `dayLabel`; `sessions`, `span`, `setSession(k, g, s)` (replaces
  v0.31's `setSession(d, next)`), `isFinished/isRunning(k, g?)`, `canFinish`, `setsLeft(k, g?)`, `dayDuration`, `lastSetTs`,
  pause (`tapTimer`, `elapsed`, `clock`, `tt.paused` in localStorage, this device only), `summary(k, g?)`, `untickedSets(k, g)`,
  and `toggleSet` (the tick, taken out of the screen code so β's tests can run it). `closeStaleSessions` is β's (per workout,
  ends at the last set, no longer deletes an empty timer).
- **`dayOf` and `ensureDay` return the day normalized** (every item has `w`, items in workout order). `dayOf` returns the
  stored object when it already is, otherwise a copy, so reading never changes what's stored; `ensureDay` stores it.
  New sets get `w`; planned (virtual) days get `w`; drafts are keyed `exId|day|group`; the exercise screen pages through
  the day's items (`state.logG` says which workout, the pad remembers it).
- **Today:** one section per workout (fold arrow, name, "In progress" / "Finished in 42 min" / folded "4 exercises · 3 of 12
  sets", a glass "Move" capsule while nothing in it is logged, its own done-gradient bar, rows, then "Finish Pull" or
  "Workout summary"). Folding is a CSS grid-rows transition, no redraw; folded state is for this visit only (like β).
  Reorder within a workout: ≡ drags at once, or press and hold a row 0.3 s (touch events like pull-to-close; mouse
  for desktop); a drag holds the day swipe still and swallows the tap that ends it.
- **Move sheet:** "Move Pull", the hint stays under the title, 8 months (one before → six after) opening on the workout's
  month; ring = planned, dot = trained, its day in a blue pill. Toast "Pull moved to tomorrow".
- **Exercise screen:** "Exercise 2 of 8 · Legs" (and "Thu 29 Oct · " on other days, as β); the timer is the page's workout's:
  Start → running (tap: pause, orange ⏸ and the time frozen; tap: carry on, the pause doesn't count) → "✓ 42 min" (tap:
  Duration). Only Finish ends a workout. "Finish Legs" on that workout's last page or when its sets are all done.
- **Finish/Duration sheet** works per workout (title "Finish Pull", counts that workout's sets, ends at the pause if paused);
  its look is step 4. Picker: a workout already on the day is ticked and greyed; "Added" means in Other exercises.
- The plan view's footnote now says to use Move. β's `PlanViews.swift` still has the old "Move back a day" sentence (left
  as is: no changes in `ios-native/` during web work).
- Backups: neither app's backup import keeps `w`/`moved`/`away`/`sessions`/`v` (both sanitizers drop them, so the apps
  agree); own cloud sync keeps everything.
- Checked: β's DayGroupsTests and SessionTests in `dev/test-shared.py` (106/106), 600 random plan steps against v0.32
  (identical schedules, using the old move ways as data changes), the crawl, every scenario test (test-schedule rewritten
  for Move), perf unchanged, screenshots light and dark.

## Web app: the "Scoreboard that plays" look (v0.32, 2026-11-30)
Step 2 of `docs/WEB-HANDOFF.md`, ported from β's `Theme.swift` (`Grad`, `NumText`, `Burst`), `SetRow.swift`, `LandIn` and
`SummaryView.swift`. CSS only plus three small helpers; no data or rule changes.
- **Gradients as CSS tokens** (`--grad-done`, `--grad-pr`, `--grad-chip`, `--grad-action`, with β's light-mode variants that
  stay readable on white). Chips and the Today PR sticker use `--grad-chip`; Finish buttons (`.go-finish`, not `.finish`, which
  is an old class) use blue → indigo; Today's day bar is the done gradient with a glow (it becomes per workout in step 3).
- **Numbers:** heavy SF Rounded (800) everywhere numbers show. `numText(text, cls)` is β's `NumText`: digits bold, "×" grey,
  words smaller and grey; used on Today rows (done gradient when all sets are in), Last time, summary rows and PR values,
  History sets. Set boxes are 46 px with 24 px digits like β.
- **Set boxes:** done = green tint, digits in the label colour; PR = orange tint and PR-gradient digits. The fields stay
  readonly `<input>`s: the gradient is a two-layer background (`background-clip: text, padding-box`), checked in WebKit.
- **Moments (one-shot, off with Reduce Motion):** `burstHTML()` on a tick (8 green/mint streaks; a PR gets 10 bigger orange
  ones) and on the summary check (14, as it lands); digits roll up on a tick (reps 0.05 s after weight); Last time and the set
  rows land one by one when an exercise is opened (not when swiping between exercises or coming back from History); the
  toast icon hops once.
- **Summary:** check in the done gradient with a glow and a springy pop, kg lifted in the done gradient, "=" instead of "Same".

## Web app: shared rules like β, native shell retired (v0.31, 2026-11-30, Lukas)
Lukas: β is now his main app and the reference; the web app should look, feel and behave as close to it as the web allows,
in small releases he tries first. The full difference list and the order he agreed to are in `docs/WEB-HANDOFF.md`. Step 1:
- **PRs per set** (β's rule, DECISIONS → "PRs per set and last week's values"): `beatsSet`, `chipText`, `prChip`, `setPRs`.
  The exercise screen marks every PR set (orange numbers and a chip, "🏆 +2.5 kg" for the day's best ever), Today rows get a
  "PR" sticker, and the summary's Personal records list the best ever with "Also set 2 +1 rep" or "Beat last time: …".
  **No more "New personal record" pop-up** (the PR haptic stays). History and charts still mark best-ever sets only.
- **Suggested values:** a row keeps its own set from last time when you tick the set above it; only a row with nothing of its
  own copies the closest done set above. "Log the unticked sets as shown" on Finish follows it.
- **Number pad:** closes after ticking the last set (a bug: it stayed on screen with nothing to type into); a tick that can't
  log (an empty field) keeps the pad where it is, like β.
- **Days changed in β read correctly:** a plan workout β moved to another day (`moved`) no longer counts as doing the plan early
  (the two apps showed different plans for the coming days); the day it moved from (`away`) is never tidied away and says
  "Pull moved to Wed 2 Dec"; "Undo" is hidden on both days (it would lose or double the workout). When this app starts,
  finishes, resumes or changes the duration of a day, β's per-workout timers (`sessions`) follow (`setSession`): before,
  a day finished on the web could still show a workout running in β.
- All checked with β's own test cases (`dev/test-shared.py`, 37 checks), 600 random plan steps against v0.30.2 (identical),
  difftest (only the expected changes), the crawl and every scenario test.
- **`native/` (the Capacitor shell) retired:** the folder and the `NATIVE` code are gone (native haptics, status bar, keyboard
  plugin, zoom lock, the hidden Google button). On iPhone the web app keeps the one-tick-per-tap haptics from v0.29.1 and
  runs at 60 Hz (the shell's 120 Hz switch went with it). Lukas can delete the old "Training" app from his phone (frees one
  of the 3 free Apple ID slots).
- `build.py` didn't run on the Mac's Python 3.9 (a backslash inside an f-string); fixed.

## Cloud sync design (v0.11)
- Local-first. Firestore paths: `users/{uid}/{exercises,workouts,days,sets,plans,meta}/{id}`. `meta/settings` holds the settings and the active plan. Each doc has a `u` (updated) time; deletes are tombstones.
- Push: diff each record's hash against what was last synced, send in batches, debounced 600 ms.
- Pull: listeners on `u > from` (stable, see Performance). Last writer wins per record.
- First sign-in merges the two copies; the account's copy wins on a clash. The data on a device belongs to one account (`tt.owner`).
- Known risk: Google popup sign-in may fail in the installed iPhone app. Email + password always works.

## Security (v0.23)
- **CSP meta:** `default-src 'self'; script-src 'self' https://apis.google.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://*.googleapis.com https://workout-tracker-705ae.firebaseapp.com; frame-src https://workout-tracker-705ae.firebaseapp.com https://accounts.google.com https://www.youtube-nocookie.com; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'`. Any new outside service must be allowed here.
- **XSS fix:** friend data used to go into HTML unescaped. Now all outside data is cleaned on the way in (`cleanSet`, `cleanExercise`, `cleanDay`, `cleanBackup`, `cleanLibEntry`, gift import sanitizers) and numbers in set text are coerced.
- **Rules:** only app collections under `users/{uid}/{col}/{doc}`; field whitelists and length limits on codes, library, gifts and links; creating a link can only include the creator's own share switch.
- **Sign out sheet:** "Remove my training from this phone" (on by default, off when offline). It clears the local storage keys, including the per-month `tt.v1s.*` keys since v0.26, clears Firestore's IndexedDB cache, then reloads.
- **Settings → Delete account:** re-authenticates, then deletes users/{uid}/* docs, links, gifts to and from you, your library entries and your friend codes, then the Auth user, then wipes the device.
- Deleted records are overwritten with `{deleted, u}` tombstones; no data is kept.
- **Account-side steps recommended to Lukas (2026-11-11), not yet confirmed:** 2-step verification on Google and GitHub; restrict the Firebase API key to the github.io site; email enumeration protection; a password policy; disable the unused email-link sign-in; remove `localhost` from authorised domains; optionally App Check later.

## Design direction
- Heavily inspired by Apple: modern iOS look with a glass tab bar, round glass buttons, capsules, floating sheets and rounded numerals. Appearance setting: Auto / Light / Dark.
- Colours: blue = actions; red = destructive, today, badges, warnings; green = completed-set tick, finished, active, switches on, in progress; orange = personal records.
- Navigation: deeper screens slide up, and the back button is a down chevron. Pull down to close slid-up screens and sheets (not editors). Swipe horizontally between exercises; the page follows your finger and bounces at both ends. Page dots (exercises only), no arrows.
- **Feel (v0.20, "things should have weight"):**
  - iOS spring curve `cubic-bezier(.32,.72,0,1)` for screens, sheets and swipes; sheets slide away when closed.
  - Buttons press in fast and spring back; list rows highlight under the finger.
  - The tab bar selection and segmented-control thumbs slide; switches stretch while held; wheels curve like a drum.
  - Ticking a set pops and draws the check, with a light haptic.
  - The reduced-motion setting is respected.

## Polish pass (v0.24, approved by Lukas)
- The sticky top bar turns to glass with a compact centred title after you scroll past the large title. A gradient (`#dockfade`) fades content above the tab bar.
- Today: a progress ring per exercise, a thin workout progress bar, compact set text ("77.5 kg × 8, 7, 6 · 1 to go"), and empty/rest-day states with an icon.
- The week strip's selection capsule slides; switching tabs fades in with an icon pop; scroll position is remembered on back and per tab; tapping the active tab scrolls to the top.
- Chart: smooth monotone curve, draws in once per screen open, pulsing halo on the latest point (3 pulses since v0.26), haptic tick while scrubbing.
- Numbers count up when a screen opens; card shadow in light mode; gradient primary button; sheet grabber; shimmer skeletons while loading; History dates are relative ("Yesterday").

## Tab bar
- Friends | Workouts | **Today (centre)** | Exercises | Settings. The Friends tab shows a red count badge for incoming requests and gifts.

## Number pad (v0.25)
- The weight and reps fields are readonly inputs (`inputmode="none"`). Tapping one opens the app's own pad (`#numpad`, state `np`). Lukas chose this over just suppressing AutoFill. On 2026-11-11 he said "the number pad is alright".
- Header: "Set N" · a kg/Reps switch · Next (Reps › → Next set › → Done). Value row with −/+ steps (2.5 kg / 5 lb, 1 rep). Keys 1–9, "." (weight) or hide (reps), 0, delete.
- The first key replaces the value. Ticking a set moves the pad to the next set's weight. Editing a finished set saves when you leave the field.
- The tab bar slides away while the pad is open; tapping outside closes it. Hardware keyboards work.

## During a workout (v0.18)
- **Rest stopwatch** (counts up): starts when you tick a set of an exercise with **2 or more sets** and restarts on each ticked set. It turns off on that exercise's last set, on Finish, or with ✕. Today only. A countdown rest timer, a plate calculator and keep-screen-on were tried and **removed at Lukas's request**.
- **Personal records:** a day's best set (estimated 1RM, Wathan formula) that beats every earlier day. The first-ever session doesn't count. Shown as an orange "PR" with a "New personal record" toast.
- An "All planned sets done" toast appears when the last planned set of the day is ticked.

## Finishing a workout (v0.14 → v0.18)
- Only ticked sets are logged. There's no end-of-workout page.
- The timer and Finish belong to today only. The first set ticked today starts the timer. A workout left running on an earlier day is closed automatically at its last logged set. *(Since v0.33: per workout, and tapping the timer pauses it; see "Web app: days hold workouts, Move, the pausable timer".)*
- **Finish sheet:** "N sets logged · M not ticked", a switch "Log the M unticked sets as shown", and duration wheels.
- **Workout summary** after Finish: stats, PRs, and each exercise's best set with ▲/▼ % compared with last time.
- Tapping the finished timer opens a Duration sheet with **Resume workout** (today only).

## Today tab
- Swipe the day left or right for the previous or next day; it follows your finger with the neighbouring day peeking in. Crossing into another week moves the week strip.

## Day labels
- Under the date: the workout name(s), "Custom workout", "Rest day", "Rest day (moved)", "Nothing logged" or "No workout planned". A past day that was planned but not trained adds "· not trained".

## Plans and scheduling (v0.19.1, Lukas's third and accepted iteration)
- Workouts tab has a **Plans | Workouts** switch. A plan is an ordered rotation of workouts and rest days, lasting N weeks or ongoing. Only one plan is active.
- The schedule is computed by walking day by day from the plan start:
  - Rest days pass with time.
  - **A missed workout waits for you.**
  - Training the due workout moves the plan on.
  - Training a different plan workout does it early, and its next turn is skipped.
- *(Until v0.33; since then Move, per workout, like β: see "Web app: days hold workouts, Move, the pausable timer". Days
  moved this old way still read the same.)* **"Can't make it today" / "Move back a day"** opened a sheet with up to 3 choices, each with a 7-day preview:
  - **Just this workout**
  - **The rest of the week/round**
  - **Everything from here**

  Stored as `{rest: true, absorb: 'next' | 'round' | undefined}`. "Undo move" removes it.
- On a rest day: **"Do <next workout> today"** (stored as a `pinned` copy), with "Undo".
- Removing all exercises from today's or a future planned day yourself: until v0.33 it counted as moving it back with
  'next'; since v0.33 (β's rule) the day is skipped (pinned, `away: ""`) and nothing else moves.
- Plan screen: the rotation with **Up next**, **Coming up** (next 10 days), and End plan. In the calendar and week strip, a ring = planned and a dot = trained.

## Exercise database (v0.17)
- 130 built-in exercises (ids `b:<normalized name>`). Shared entries are in Firestore `library/{id}` (ids `s:<doc id>`). Picking one copies it into your own exercises, linked with `lib`. Lukas (admin) can remove anything; people can remove their own.
- Muscle groups: Chest, Back, Shoulders, Arms, Legs, Glutes, Core, Full body. Equipment: Barbell, Dumbbell, Machine, Cable, Bodyweight, Kettlebell, Other.

## Friends (v0.13) and profiles (v0.16)
- No roles: each person controls their own share switch. The friend code is derived from the account id. Firestore: `codes/{CODE}`, `links/{uidA_uidB}`.
- Profiles show stats and the last 3 workouts → See all (by month) → workout detail → exercise graph and history. Friend data is cached for 1 minute and covers the last 4 months.

## Sending workouts and plans (v0.22)
- Firestore `gifts/{id}`: `{from, to, fromName, toName, kind, name, payload, status, u}`. Only friends can send; only the recipient can change the status; either side can delete.
- An Inbox sits at the top of the Friends tab; the gift sheet has Add / Decline. Everything received is sanitized.

## Next for friends
- A **"Can add workouts to my calendar"** switch per friend (off by default): the coaching mechanic.
- No push notifications on the free plan, only the in-app badge.

## Open questions
- Has the admin doc `admins/<uid>` been set up? Have the account hardening steps been done?
- More tracking options (time, distance, bodyweight, etc.)
- What friends can see (body weight later?)
