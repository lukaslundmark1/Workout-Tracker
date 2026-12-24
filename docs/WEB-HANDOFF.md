# Handoff: make the web app match Training β

Updated 2026-12-24 after **v0.38** (live). **All five agreed steps are done and live** (v0.31 → v0.35), plus v0.35.1 (backups
keep β's extras in both apps). Nothing from the list is open; the next session starts from Lukas's feedback (see the end). Read `../CLAUDE.md` first (how Lukas works,
the web app's rules and tests), then this file. The "Fully native app" entries in `DECISIONS.md` say why β works the way it
does; `../ios-native/HANDOFF.md` has β's code map and look rules. **β's code is the reference** (when docs and code disagree,
the code wins). **Don't change anything in `ios-native/`** for web work (v0.35.1 was the exception: Lukas asked for a
fix in both apps, made and tested in both).

## The goal (Lukas, 2026-11-30)
Make the web app (`app.js` + `index.html`) look, feel and behave as close as possible to Training β, the native SwiftUI app.
β is his main app; the web app is the second version, for the browser and as a home-screen PWA, and friends may use either.
His rules for this work:
- **One small release per step** (bump `APP_VERSION`). **Don't push without his OK**: pushing goes live for everyone. Let him try
  each step first through the local-IP preview in Safari (CLAUDE.md → "Letting Lukas try a change").
- Rules both apps share (PRs, suggestions, the schedule, timers, anything that saves data) must give **exactly the same results**.
  Check the JS against β's own test cases (`ios-native/TrainingTests`); `dev/test-shared.py` already runs the ones ported so far.
- **Same Firebase data and backups in both apps.** Don't change the data format in a way that breaks either app or anyone's
  saved training. β's extras (`w` on items and sets, `moved` on a day's workout, `away` on a day, `sessions` on a day, `v` on
  sets) must survive the web app.
- **Ask before any big UX decision** (the open ones are marked ⚠️ below), with concrete options.
- Don't bring back anything he removed (CLAUDE.md lists them).
- Replies: technical is fine, but high level and short: what changed, the approach, assumptions/trade-offs, what he needs to do.

## Where it stands
- **Step 1 = v0.31** and **step 2 = v0.32 ("Scoreboard that plays")** are committed and live (DECISIONS → "Web app: the
  Scoreboard that plays look (v0.32)"). Lukas tried v0.32 on his iPhone and approved it on 2026-11-30.
- **Step 3 = v0.33 is committed and live** (Lukas approved it on 2026-12-01). What changed: DECISIONS → "Web app: days hold
  workouts, Move, the pausable timer (v0.33)".
- **Step 4 = v0.34 is committed and live** (Lukas tried it in Safari and said push on 2026-12-01; DECISIONS → "Web app:
  sheets, the Finish card, the calendar from the month name (v0.34)"). Lukas chose to hide the tab bar on sheet screens like β.
  He reported two things he doesn't like, fine to fix in step 5 (they're its first two items): opening the calendar looks
  very buggy, and the highlight when you tap an exercise.
- **Step 5 = v0.35 is committed and live** (Lukas tried it and said push on 2026-12-01; DECISIONS → "Web app: the rest of
  the β list (v0.35)"). Lukas chose menus like β for Settings.
- **v0.35.1 is committed and live** (5084984, Lukas asked for it on 2026-12-01): importing a backup keeps β's extras in both
  apps, and β's plan footnote says Move (DECISIONS → "Backups keep β's extras; β's plan footnote").
- **v0.35.2 (2026-12-21):** last time, suggestions and PR chips use one workout's sets and match by set number, and bodyweight
  exercises get a real percentage in the summary, in both apps (DECISIONS → "Last time is one workout's sets").
- **v0.36 (2026-12-23):** no muscle groups or equipment on screen, like β (DECISIONS → that name). Live; Lukas
  hasn't said how it feels yet.
- **v0.37 (2026-12-23):** the pink theme, like β (Settings → Color; DECISIONS → "Pink theme"). Live (Lukas said push);
  not heard yet how it looks on her phone. His girlfriend uses the web app, so for this it matters more than β. All tests pass; blue is
  pixel-identical to v0.36 on 17 of 18 screens (Settings has the new row). Not seen in pink: friends screens while signed in.
- **v0.38 (2026-12-24, live: Lukas said push before trying it, for the sync fix; not heard yet how it feels):** Swap, Delete workout, add into a workout, β's dragging, smaller differences, and a
  round of sync fixes, one of which could empty an account (DECISIONS → "Web app: Swap, Delete workout, …"). Tested: every dev script,
  test-day in WebKit too, sync also against the real SDK in the emulators, screenshots in dark, light and pink. Not checked: a real
  iPhone, the friends screens on screen, Android.
- **Still different from β on purpose:** on a day opened from History there's no History button or Finish (one screen per depth); Today's
  Add is a page, not a half-height sheet; no video linking and no sample training; the web keeps Google sign-in, Erase, the shared
  exercise database and embedded videos, which β doesn't have. New editors don't open the keyboard by themselves.
- **Colours:** on a filled `--tint` / `--green` / `--today` use `var(--on-tint)`, not `#fff`; today's date is `--today`, not `--red`.
  No fixed colours in screens, and the pink block stays last in the CSS.
- The list below is done. What's left is only what the web can't do (next section).
- **Not yet heard:** how v0.35 feels on his iPhone (the calendar opening, the row press, pulling the pad down, the action
  sheets, the Settings menus). Ask first thing.
- **Android:** Lukas's girlfriend may use the web app on Android (Chrome → ⋮ → Add to Home screen / Install app; β is
  iPhone-only). The manifest is installable (192/512 icons, standalone) and haptics use `navigator.vibrate` there, but **the
  app has never been checked on Android**: if she reports problems, test with Playwright's Chromium in an Android viewport
  (`is_mobile`, `has_touch`, an Android user agent) and look for iOS-only assumptions (`IS_IOS`, safe-area insets, the
  `switch` haptic trick, the custom number pad).
- After v0.31 is live, Lukas can delete the old "Training" app (the Capacitor one, not "Training β") from his phone.

## The agreed list (one release each, all done)

### ✅ Step 2 · v0.32: the "Scoreboard that plays" look (done, see DECISIONS)
β reference: `UI/Theme.swift` (`Font.num`, `numFont`, `NumText`, `Grad`, `Burst`, `BounceOnce`, `Motion`), `UI/Log/SetRow.swift`
(tints, roll, PR chip), `UI/Log/LogView.swift` (`LandIn`), `UI/Today/DayExerciseList.swift` (`PRSticker`, `WorkoutBar`),
`UI/Summary/SummaryView.swift`. Rules from β's HANDOFF-HISTORY → "Look": flourish only in moments, one-shot animations, always a
Reduce Motion path, every gradient checked on white.
- **Numbers:** heavy SF Rounded digits everywhere numbers show (`--rounded`, weight 800–900, tabular). Text like
  "70 kg × 8, 8, 7 · 1 to go": digits bold, words smaller and grey, "×" grey (β's `NumText`). Today rows, Last time, set boxes,
  the pad's value, the summary stats, week-strip dates, the chart headline.
- **Set boxes:** done = green tint (β: `Grad.done` at low opacity behind, digits green→mint gradient), PR = orange tint with
  yellow→orange digits. v0.31 only made PR digits orange (`--pr`) and drew the chip; replace with the gradient look.
- **Gradients** (`Grad`): done green→mint (light mode: deeper green #1f9947 → teal #008787), PR yellow→orange (light: orange →
  #db5c00), chips/stickers flat yellow→orange with black text, Finish buttons blue→indigo (`PrimaryButton(finish: true)`).
- **Moments:** a small one-colour streak burst on a tick (green), a PR (orange, bigger) and the summary check; digits roll up on
  a tick (reps a beat after weight); rows land one by one when an exercise opens; one-shot icon hops (summary check, things
  arriving). Off with Reduce Motion (`reduceMotion()` in app.js).
- **Summary look:** gradient check with burst, kg lifted in the done gradient, "=" sign instead of "Same" (Lukas prefers it),
  PR values in the PR gradient. The title already matches β ("Workout complete" today, "Workout summary" on other days).
- Today's day progress bar is replaced by a per-workout bar in step 3; in this step keep the day bar but give it the done gradient.

### ✅ Step 3 · v0.33: days hold workouts, Move, the pausable timer (done, live 2026-12-01)
Lukas chose "exactly like β" (2026-12-01): all five old buttons gone, per-workout Move, old moved days still read the same.
Everything below is in v0.33; the Finish pop-up keeps the web's current look until step 4. Left out on purpose: nothing.
β reference: `Model/Groups.swift`, `Model/Sessions.swift`, `Model/Plans.swift` (`planIndexOf`, `purgeStale`, `clearEmptyDay` in
Groups.swift), `UI/Today/DayExerciseList.swift` (`WorkoutGroupView`, `LongPressDrag`), `UI/Today/MoveSheet.swift`,
`UI/Today/CalendarSheet.swift` (`MonthGrid`, `CalendarDay`), `UI/Common/Sheets.swift` (`FinishSheet`), DECISIONS → "Finish per
workout", "days hold workouts, Move replaces Move back", "reorder, trash, pausable timer".
- **The decision (made):** this takes "Can't make it today / Move back a day / Undo move / Do X today / Do it today" off the
  web, as Lukas did in β. Moving is per workout: a month calendar, only that workout moves, the rest of the plan stays.
- A day's exercises grouped by workout: a header per workout (fold arrow, open by default; folded shows "4 exercises · 3 of 12
  sets"), "Other exercises" for single ones ("Exercises" when it's the only group), a progress bar per workout under its header
  (replaces the day bar), reorder within a workout only, the same exercise allowed in two workouts with separate sets.
  Port `normalized`, `groups`, `groupOf`, `setsOf(ex, k, g)`, `groupSets`, `addExercise`/`addWorkout`, `removeExercise`,
  `reorderExercises`, `clearEmptyDay` (β's version: an emptied planned day is pinned with `away: ""`, not a moved rest day),
  `canMove`, `moveGroup`. New sets get `w` (the group). The exercise screen says "Exercise 2 of 8 · Legs".
- Each workout's own timer and Finish ("Finish Pull", then "Finished in 42 min" + "Workout summary" per workout): port
  `sessions`, `span`, `setSession(k, g, s)` (replace v0.31's web-only `setSession(d, next)` with β's model), `canFinish`,
  `isFinished`, `dayDuration`, per-workout summary (`summary(k, g)`), stale sessions per workout.
- **Pausable timer:** the exercise screen's top-right shows "Start" when the workout's timer isn't running; tap = start, tap =
  pause (orange ⏸, frozen), tap = carry on; **only Finish ends a workout**. Pause is kept on the device only (β: `tt.paused`,
  key `day|group` → paused-at ms); resuming moves the start later by the paused time. Finish while paused ends at the pause.
  "Finish …" shows on Today whenever today has exercises in that workout (β: `canFinish`).
- Plan schedule: β's `planIndexOf` and `purgeStale` are already matched in v0.31. Regenerate nothing in ios-native; prove the
  web matches by porting β's `DayGroupsTests` / `SessionTests` cases into `dev/test-shared.py`, and run `dev/fuzz-schedule.py`
  against v0.32 (the old walk must still give the same schedules for days without the new fields).
- Long-press (0.3 s) to pick a row up, ≡ drags straight away; haptics on pick-up/pass/drop where the web can.

### ✅ Step 4 · v0.34: sheets, dark-mode sheet colours, Finish pop-up, calendar from the month name, tab icons (built, see DECISIONS)
Lukas chose "like β: hide it" for the tab bar (2026-12-01). Everything below is in v0.34; the week strip already matched.
Left for later: β's real sheet physics (rubber-band, stacking more than two) can't be copied; a third-level screen shows the
tab's first screen behind it, not the sheet under it.
- **⚠️ Sheets:** in β the exercise screen, History, summary, calendar, plan view, editors, profiles and the exercise page are
  sheets: they slide up over everything, **cover the tab bar**, have a grabber and a ⌄/✕, and use iOS's sheet colours in dark mode
  (#1c1c1e background, #2c2c2e cards; light mode unchanged). The main tabs stay black. The web draws these as black pages with
  the tab bar visible. Ask Lukas about hiding the tab bar on those screens. Closest web version: keep the existing slide-up and
  pull-to-close, add the sheet colours, the grabber, a rounded top edge with the page behind showing at the top and shrinking
  slightly. (Apple's real sheet physics and stacking can't be copied exactly.)
- **Finish / Duration pop-up** (β `FinishSheet`; v0.33 already made the web's sheet per workout, with β's numbers, so this
  is the look only): short, only as tall as its content; "2 sets logged · 10 sets not ticked", the
  switch, then one row "Started 20:36 · [1 h 05 min]" like an iOS Settings row; tapping the value opens the hour/minute wheels in
  the same card (open at first when editing a finished workout's duration). Over the exercise screen it darkens the page.
- **Calendar from the month name:** tapping "Nov – Dec" (with a blue ⌄ next to it) opens a sheet of months you scroll through
  (first trained month or a year back → a year ahead; dot = trained, ring = planned, selected day blue, today red, a Today
  button). The separate calendar button and calendar page go.
- **Week strip:** the selected day (not today) is a white capsule with black text in dark mode (check light mode in β).
- **Tab bar icons:** filled like β's (person.2.fill, a dumbbell, list.bullet, gear.fill; Today keeps the date page).

### ✅ Step 5 · v0.35: the rest (done, live 2026-12-01)
Everything below is in v0.35. Left out on purpose: in the exercise screen opened from History, the History button,
Finish and Add exercise (they lead to Today's screens; the web keeps one screen per depth). Importing a backup keeps its
inline confirm.
**Fix first (Lukas, 2026-12-01, on v0.34 in Safari on his iPhone):**
- **Opening the calendar "looks very buggy".** It looked fine in Chromium, so see it in WebKit/Safari first (Playwright's
  `webkit`, or ask Lukas for a screen recording). Likely causes, in `renderCalendar()` (app.js) and `go()`: the jump to the
  start month is a `window.scrollTo` in a `requestAnimationFrame` while the sheet slides up (Safari may paint the top months
  first, or scrolling the page mid-slide shows); months off screen use `content-visibility: auto` and may pop in during the
  slide; ~37 months are laid out at once. Ideas: build the list so the start month is already in place (e.g. draw only the
  months from the start month on, then add the earlier ones above once the slide has finished, keeping the scroll position
  steady), or open it without the scroll jump. β: `UI/Today/CalendarSheet.swift` (starts at its month with `scrollPosition`).
- **The highlight when you tap an exercise** (Today rows; "same thing here", i.e. fine to fix now). Find exactly what flashes:
  the row's `:active` background (`var(--card2)`), the iOS tap highlight, or the press scale. β's rows don't flash grey; check
  `UI/Today/DayExerciseList.swift` for how a row reacts to a press and match it (the calendar days in β scale to .88 on press).
  If unsure what he means, ask him for a screenshot.

**Then:**
- Exercises tab: **Add exercise right under the search field**; rows say "Last logged today / yesterday / Sat 28 Nov".
- Exercise page: **chart ranges 3M / 6M / 1Y / All** under the chart (remembered; default All; "Latest" is always the latest
  session; change and Best are for the range; "No sessions in the last 3 months."). β: `ExerciseDetail.swift`, DECISIONS →
  "Add exercise at the top, chart ranges".
- **History → day:** a day card in History opens that day's exercise screen on top (› on each card; friends' history isn't
  tappable); past days show "Thu 29 Oct · Exercise 1 of 4". **Summary → History:** tapping an exercise in the summary opens its
  History on top (closing returns to the summary).
- Number pad: pull it down to close (> 70 pt or a flick), it keeps its contents while sliding away.
  **Bug Lukas reported on v0.32:** today a downward swipe on the pad also drags the whole exercise page down (pull-to-close,
  `pullToClose()` in app.js, starts on the pad too). A swipe that starts on `#numpad` must move only the pad, never the page. An empty field flashes red
  for 0.55 s when you tick it.
- Deletes (workout, plan, end plan, remove friend, delete account) ask with an iOS-style action sheet instead of "tap again".
  The red trash on Today rows keeps "Delete" on the first tap (Lukas chose that in β).
- Rest pill style ("REST 0:09 Barbell row" with ✕). Friends empty state: plain blue people icon.
- Settings (Lukas chose menus like β, 2026-12-01): β uses drop-down menus for Units / Appearance / Week starts on; the web uses segmented switches. Closest web
  version: a small menu drawn like iOS's. Ask whether he wants it or prefers the switches.

### The web can't do these exactly (closest options, told to Lukas 2026-11-30)
- **Videos on sets:** a browser can't reach the iPhone's Photos library. Closest: a small video icon on sets that have videos
  (`v`), saying "play in Training β". Never drop or change `v`.
- **Haptics:** Safari gives one light tick per tap (the switch trick from v0.29.1); no success/warning/error patterns, nothing
  on swipes or drags. Nothing more to do.
- **120 Hz:** a home-screen web app on iPhone runs at 60 Hz.
- **Liquid Glass and Apple's sheets:** closest is the web's blur tuned to β's look, and its own sheets (step 4).
- **Native menus:** Settings draws its own small iOS-style menu (v0.35); not Apple's real one.

## Small things noticed on the way
- ✅ (v0.35.1, 2026-12-01) β's plan screen footnote said "Move back a day"; it now has the web's wording (tap Move on the workout).
- ✅ (v0.35.1) Backups keep β's extras in both apps (`w`, `v`, `moved`, `away`, `sessions`), same cleaning rules
  (app.js `backupSet` / `backupDays`, β `Clean.backupSet` / `Clean.backupDays`), checked by β's SanitizeTests fixture in
  both apps (`dev/test-shared.py` runs it against app.js).

## How to work on it (what worked this session)
- Test tools: see CLAUDE.md → Testing (a venv with Playwright + Pillow and acorn in the scratchpad; run dev scripts with the
  venv's python). Start servers in the same command as the tests; `lsof -ti :8765 | xargs kill` frees a port (one port per
  `lsof -i`, `:8765,:8767` doesn't work on macOS).
- Before/after: serve `git show HEAD:<file>` copies on 8766 (`git archive <commit> | tar -x -C <dir>` is quickest) and run
  `dev/difftest.py 8766 8765` (both v0.33+) and `dev/fuzz-schedule.py 8766 8765 600`.
- `dev/test-shared.py` fixes the page clock to 2026-11-11 (Playwright `clock.set_fixed_time`), so β's date-based tests port
  as they are. Model code the tests call must live outside screen code (that's why the tick became `toggleSet`).
- Screenshots: `dev/screenshots.py <tag> light,dark` writes to `shots/` in the current folder; run it from the scratchpad.
  A contact sheet (several screenshots side by side, scaled to 900 px high, with Pillow) makes comparing quick.
  For moments (pad, tick, PR, summary) write a short Playwright script that reuses `SEED` from screenshots.py
  (`exec(open(...).read().split('async def main')[0], ns)`).
- **Looking at β:** use the second Simulator (iPhone 17 `E641F2E5-E089-4733-A07E-CFB29E612F7F`), never the booted one (Lukas
  may be using it). `ios-native/dev/run-sim.sh launch <UDID>` after `xcrun simctl uninstall <UDID> io.github.lukaslundmark1.training.native`
  gives fresh sample data dated around today. Drive it with the iOS Simulator tool (taps with `duration: 0.15`; device points
  402 × 874; a tap during a sheet's slide is often lost, take a screenshot first). `xcrun simctl ui <UDID> appearance light|dark`.
  Detach the panel and `xcrun simctl shutdown <UDID>` when done. For motion, record (see CLAUDE.md → Working on Training β).
- Port logic by translating β's Swift line by line, then put β's test cases into `dev/test-shared.py`.
- Write Playwright test output to a file (`> log 2>&1`), don't pipe it into `tail` under `timeout`: the browser keeps the pipe
  open and the command seems to hang (cost the v0.34 session a lot of time).
- **Check motion mid-way, not only where it ends** (v0.35): the v0.34 calendar looked right at rest but was broken while it
  slid. Take several screenshots in a row right after the tap, and log `scrollY` / positions per `requestAnimationFrame`.
  Playwright's `webkit` (installed) is Safari's engine; use it when Lukas sees something Chromium doesn't.
- `touching` (fingers on the screen) is counted by document listeners; a touch that ends on an element that was replaced
  mid-gesture never reaches them. Gestures that swap the screen must update it themselves (pull-to-close does since v0.35).
- A test that needs both apps (v0.35.1): `ios-native/TrainingTests/Fixtures/messy-backup.cleaned-by-app-js.json` is made by
  running `cleanBackup()` from app.js in the page (Playwright `evaluate`) on `messy-backup.json`; β tests run on the second
  Simulator with `xcodebuild test … -destination 'id=E641F2E5-E089-4733-A07E-CFB29E612F7F'` (73 tests, ~3 min in the
  background); shut it down afterwards.

## A prompt to start the next session
> Read CLAUDE.md and docs/WEB-HANDOFF.md. The web app now matches Training β as far as the agreed list goes (v0.38).
> Ask Lukas how v0.38 feels on his iPhone and fix what he reports, one small release at a time, letting him try each locally first.
