# Handoff: Training β (native SwiftUI app), next up: hear how the bug-fix pass feels

Updated 2026-12-21 after a bug-fix pass (next section), pushed the same day. The web half of it is v0.35.2, live.

**Next session, first thing:** check that the renewal still works by itself (`log.txt`): the copy on his phone (`bc0a22b`,
installed 21 Dec) runs out Mon 28 Dec 22:21, so it should renew from 25 Dec on.

He said "everything feels good" on 2026-12-12 about the fold, adding from the last page and the PR chips. He hasn't said how
the speed-ups feel, and may not have had them on his phone yet. The web app is left alone for now (his choice, 2026-12-11).

**How to work:** small UI changes are "just do them"; verify each on the second Simulator in light + dark, record anything
that moves and look at the frames, run the tests, commit. Ask before pushing unless he says otherwise. **Read in this
order:** `../CLAUDE.md` (how Lukas works), this file, `../docs/NATIVE-REBUILD.md` (the original plan and the data format), the
"Fully native app" entries in `../docs/DECISIONS.md` (every choice and why), `README.md` here. The web app (`../app.js`) is the
reference for shared rules: when docs and code disagree, the code wins. `../dev/README.md` → performance rules and
`../docs/DECISIONS.md` → "Performance (v0.26)" describe how the *web* app was made fast; the same ideas (index, caches, no work
during gestures) apply here.

## Bug-fix pass: sheets that linger, "last time" with two workouts (2026-12-21)
Rules and why: DECISIONS → "How sheets close" and "Last time is one workout's sets".
- **Sheets:** the rules are at the top of `UI/Common/SheetFlow.swift` (with `Kept`, `WhileThere`, `logSheet`, `FormError`).
  `SheetRulesTests` reads the source and fails on a sheet that closes itself *and* its opener, a new `asyncAfter`, or
  `onAppear { dismiss() }`. A delay that isn't about sheets: raise the count in that test, on purpose.
- **Exercise screen:** the add/swap sheet belongs to `LogView`, not to a page (`openAdd`); pages are identified by place, so a
  swap crossfades instead of drawing both exercises over each other. `LogRoute.g` nil = the workout it was logged in.
- **Shared rules:** `Store.lastTime` / `Store.sameSet` / `WorkoutSummary.Delta(from:to:)` = `lastTime` / `sameSet` / `deltaPct`
  in app.js; the same cases run in both (`dev/test-shared.py`).
- **Checked frame by frame:** swap (new and existing exercise), add from Today and from the last page, new exercise from the
  Exercises tab and in a workout, finish from Today, from the exercise screen and via History, new plan, delete plan, delete
  exercise. Each in light or dark, not all in both. **Not checked on screen:** the friends sheets (gift, accept, remove a
  friend) and deleting an account, which need a signed-in account.
- **Testing trap:** reading the accessibility tree (`inspect`, `read_screen`) while the exercise screen slides up makes its
  pager land on page 1. Only the tool does this; wait until it has settled.

## Open: the app expired and Xcode keeps signing out (2026-12-11 → 20)
- **Latest: renewed 21 Dec, good until Mon 28 Dec 22:21.** The 20 and 21 Dec renewals had failed with "No Accounts" while Lukas
  still saw himself signed in: Xcode had been open since 11 Dec and its *saved* account list was empty (that list is all the
  renewal sees). Quitting and reopening Xcode and signing in filled it. Whether the saved sign-in lasts is still unknown.
- **▶ may not extend the 7 days:** Xcode reuses the profile it has until that runs out. The script puts it aside first, so
  renew with `--force`.
- **Fixed 21 Dec:** the script took a phone listed as "connected" (something on the Mac is using it) for unreachable.
- **What happened:** from 11 Dec 17:21 every auto-install build failed with "No Accounts: Add a new account in Accounts
  settings": Xcode had no Apple ID. The copy on the phone expired 14 Dec 16:08 and stopped opening. His training is still
  on the phone; installing the same app again keeps it. Never delete the app to fix this.
- **It came back, then went again:** Xcode had an Apple ID on 15 Dec 22:47. Builds worked on 15 and 16 Dec, but both installs
  failed with "Connection reset by peer" (Wi-Fi to the phone). By 17 Dec 05:31 the account was gone again, and on 19 Dec
  Xcode's list is still empty. So signing in once may not last.
- **Likely cause (found 2026-12-19):** the renewal itself. On 17 Dec it started while the Mac was asleep on battery, waking for
  2 seconds at a time. At 03:31 its `xcodebuild` got an empty login from the keychain ("Invalid credentials in keychain …
  missing Xcode-Username") and Xcode was signed out afterwards. The logs from 11 Dec are gone, so that time is a guess.
- **Changed in `dev/auto-install.sh`:** it only renews with the Mac unlocked and its screen on; it uses a signature already on
  the Mac if that outlasts the phone's copy by a day (no Apple ID needed); the notification says when Xcode is signed out.
- **Reading the Mac's logs:** use `/usr/bin/log show`. In zsh plain `log` is a built-in and silently finds nothing.
- **To fix:** Lukas signs in himself (Xcode → Settings → Accounts → +). Then, phone unlocked and preferably on a USB cable:
  ▶ in Xcode, or `"$HOME/Library/Application Support/TrainingAutoInstall/auto-install.sh" --force` (ask first: it installs on
  his phone). Check `log.txt` and `last-install.txt` beside it.
- **Is an account there?** `plutil -p ~/Library/Preferences/com.apple.dt.Xcode.plist | sed -n 1,9p` (an empty
  `IDE.Identifiers.Prod` list = signed out).
- **Offered, not answered:** make auto-install warn at the first failed build. Today it only does so with under a day left,
  so three days of failures passed silently.

## Waiting for Lukas
- **Measure on his phone?** Offered 2026-12-12, no answer. Every number so far is from the Simulator (±15%). `-perfData` uses
  its own file and no longer touches the sample-data flag, but ticking *today's* sets in that mode still writes the shared
  rest-stopwatch setting (the benchmark uses a past day, so it doesn't). Only with his OK, and the app must be signed first.
- **Pushing:** `../CLAUDE.md` says small fixes "have been pushed directly"; this file and `../docs/WEB-HANDOFF.md` say ask first.
  Follow "ask first" until he picks one, then make the files agree.
- **"Before every push" in `../CLAUDE.md` → Testing** lists web checks only. Does he want them for β-only pushes too?

## Performance pass: "100× faster" and the ceiling (2026-12-12, merged and pushed)
Lukas asked for 100× better fluidity/performance or proof of the ceiling. Details, numbers and the proof: DECISIONS →
"the 100× faster pass". **Benchmark:** `CONF=Release ./dev/run-sim.sh launch <UDID> -perfData 104 -perfLog 1 -perfScript 5`
then read `Documents/perf-results.json` from `simctl get_app_container … data` (~2.5 min for 5 repeats). Compare builds
with the same benchmark; the empty-sheet control step is the floor for any sheet. Under Instruments, *launch* the app with
`xctrace record --launch -- <app path> <args>` (attaching by pid hung twice); each step is a signpost interval, so samples
can be split per step. Rules learned: give pager pages both dimensions; no colour changes on `numericText` texts (fade a
new text in); `Text(verbatim:)` for numbers in lists; a custom `Layout` must place with the proposal it measured with.
**Results** (Simulator, 104 weeks of data, median of 5): time lost opening the calendar 184 → 115 ms, opening an exercise
126 → 110 ms, swiping back to a full day 50 → 33 ms; a tick 272 → 227 ms of app CPU. All steps together lost 958 → 832 ms; the
floor is 286 ms (an empty sheet costs ~50 ms each way), so at most ~2.9× is left, and Training's own code is 3–5% of it.
**What's left, and why it wasn't done:** chart open/close (~80/65 ms over the floor; drawing the chart after the sheet lands
would be visible, ask him) · calendar open (~65 ms, mostly the navigation bar and first months) · exercise open (~60 ms) · a
tick drops 1 frame (every page and Today read all of `data`; fixing it means splitting how the store reports changes, big and
risky) · switching tabs drops 1 frame (the Exercises list is sorted again each time). **Tried and dropped:** building only the
visible exercise page on open made no measurable difference.
**Benchmark traps:** a run must use one fixed day (it crossed midnight once and measured another day); build first, then
measure with nothing else running; install the old and new builds in turn and compare medians of 5.

## Folding a workout while scrolled down glides (2026-12-11)
Lukas: folding a workout on Today while scrolled down "jumps abruptly" to the top. Cause: the page gets shorter at once,
and a ScrollView whose offset no longer fits snaps without animating. Fix in `DayPage` (TodayView.swift): the content
is never shorter than the bottom of what's on screen (`hold`, a small `MinHeightLayout`, updated only at rest), and when
the page shrinks, `pos.scrollTo(y:)` glides to the new end with `Motion.soft`, together with the fold; the hold
lets go when the glide ends. Same for deleting a workout or an exercise. Checked frame by frame on the Simulator
(fold at the bottom, and slightly scrolled so the page ends up shorter than the screen). Learned the hard way:
`.frame(minHeight:)` stretched the content, so its measured height followed the hold (feedback loop); `scrollTo(y:)`
already counts the bottom inset (adding it overshot by the tab bar's 83 pt, then jumped back).

## Swap, Delete workout, add into a workout, dragging like Apple (2026-12-11)
Lukas asked for these as "bug fixes" and chose the placement himself (after rejecting three mocked-up options: a ⋯ menu,
an Edit mode, always-visible row menus). Rules and why: DECISIONS → "Swap, Delete workout, add into a workout".
- **Add into a workout:** `Store.addExercise(_:to:group:)` (Groups.swift). Today's "Add exercise / workout" still adds to
  Other exercises; the exercise screen's last-page "Add exercise" passes the page's workout (`AddSheet(group:)`,
  `LibraryView` mode `.day(k, g)`, which takes an optional `choose` closure so AddSheet does the adding or swapping).
  A group that isn't a workout on that day falls back to Other.
- **Swap** (LogView, next to Add a note / Link video, or next to Link video when there's a note): `AddSheet(swapping:)` →
  `Store.swapExercise(_:for:group:on:)` replaces the item's `exId` in place (same sets, same `w`), day only. Greyed out
  once a set is logged for it in that workout (`canSwap`); the picker shows "Current" / "In workout".
- **Delete workout:** red trash next to Move in `WorkoutGroupView` (every group, Other exercises too). Nothing logged → one
  tap; logged sets → first tap arms a red "Delete" (3 s), second deletes, like a row's trash. `Store.removeGroup(_:from:)`
  = removing its exercises one by one (sets, session, pause, drafts, rest pill, fold state; an emptied planned day is
  skipped via `clearEmptyDay(byUser: true)`).
- **Dragging rows on Today (DayExerciseList):** the row you hold is a **floating copy** (`floating`) drawn over the card
  at `drag.y` with no animation, so it's exactly under the finger; the real row stays in the list invisible (opacity 0:
  its UIKit long press / ≡ drag must keep running, so it can't be replaced) and marks the gap the others spring around.
  `Reorder` now keeps `start`/`y` (the copy's top) and puts the row before the first neighbour whose middle it hasn't
  passed. Lift: the copy appears unanimated over the row, then (next run loop) `raised` grows it 1.03 with a shadow
  (`.smooth(0.25)`); drop: it glides to `slotY` and lowers in one `.smooth(0.3)` animation with
  `completionCriteria: .removed`, then the real row takes over in a no-animation transaction. **Don't use a spring's
  default completion for hand-overs** ("logically complete" fires while it's still moving: that was the choppy drop).
  The old version moved the real row and compensated with an offset; neighbours animating on a 0.42 s spring got
  covered by a quick drag (Lukas's recording); making them faster made it "significantly worse".
- Tests: 79 pass (`DayGroupsTests` +5 for add/swap/delete, `ReorderTests` rewritten for `y`/`slotY` + dragging up).
- **The web app has none of this** (no Swap, no Delete workout, its last-page add goes to Other). The data format is
  unchanged (`w` on items as before), so days edited in β read correctly on the web. Port it if Lukas asks.
- Not done: auto-scroll when dragging near the screen edge (Apple does it; β never has). Only matters for a workout
  taller than the screen.

## PRs per set + last week's values (2026-11-20 → 24, pushed 2026-11-30)
Lukas asked for two things; both built, checked in the Simulator (light + dark) and covered by tests (72 pass).
- **PR per set:** `Store.beats` (set N vs set N last time) + `Store.setPRs(exId, k, sets)` → `[setId: SetPR]` (chip, `best`
  = the old `prFor` best ever → trophy in the chip). Used by `SetRows` (exercise screen), Today's `PRSticker`, the tick's PR
  haptic and `summary()` (`WorkoutSummary.PR` now has `best?` and `ups`). History/charts (`prSets`) unchanged on purpose.
  Rules and his choices: DECISIONS → "PRs per set and last week's values".
- **Suggestions:** `Store.suggest` order is now typed → same set last time → closest done set above → last time's last set.
  "Log the N unticked sets as shown" on Finish follows it.
- The divider between set rows is drawn behind each row (`.background(alignment: .top)` in `SetRows`), so a chip poking
  up over the line covers it (Lukas sent a screenshot of the line crossing "+1 rep").
- Not felt on the phone yet: ask how the PR chips feel (too many orange rows?).

## Look: "Scoreboard that plays" (2026-11-14 → 20, commits after `c266c19`, pushed 2026-11-30)
Lukas asked for more flourish in the moments that matter, picked a mix of two mocked-up directions (scoreboard numbers + lively
celebrations) and approved an 8-step list. All built, checked in light/dark and frame by frame, tests pass.
- **Numbers:** `Font.num` / `.numFont(size, weight, cap:)` / `NumText` (Theme.swift): heavy SF Rounded digits that follow Dynamic Type
  up to `cap` (1.5; week strip 1.15). Done set boxes tint green, PR boxes orange. Colours as gradients: `Grad.done`, `Grad.pr`
  (both darker in light mode for contrast), `Grad.prFlat` (chips), `Grad.action` (Finish buttons: `PrimaryButton(finish: true)`).
- **Moments:** `Burst` (one-shot streak ring, keyframes, own small view) on a tick (green), a PR (orange, bigger) and the summary
  check; digits roll up on a tick (`SetRow.roll`); PR chip "+5 kg / +1 rep / PR" over the weight (`Store.prChip`, `chipText`, tested);
  `PRSticker` on Today rows; `WorkoutBar` under each workout (replaced the day bar); `LandIn` rows land one by one when an exercise
  opens; `BounceOnce` / `summaryHop` one-shot SF Symbol hops. Everything is skipped with Reduce Motion (checked).
- **Removed at Lukas's request:** the "New personal record" pop-up (the PR shows in its row; haptic kept). He said VoiceOver doesn't matter.
- Symbol effects in the system toolbar don't show (tried on the timer's Start icon): don't put flourishes there.
- Left as is (pre-existing): most text uses fixed sizes, so at large text sizes numbers grow and labels don't. Lukas didn't pick
  this one from the review; offer it again only if he raises text size.
- Rules for more of this: flourish only in moments (tick, PR, open, finish, something arriving), never on idle screens; one-shot
  animations only (keyframes / `.nonRepeating` symbol effects), each in its own small view; always a Reduce Motion path
  (`Motion.reduced` → no burst/roll/hop, plain fade); new gradients need a light-mode variant checked on white.
- How it was decided: HTML mockups (Today + exercise screen, dark) rendered with a tiny WKWebView snapshot script, sent as
  images. Playwright's Chromium lacks SF Rounded, so WebKit was used. Those scripts lived in the session scratchpad and are gone;
  recreate if he wants mockups again (it took ~15 minutes).

## Cleanup and redraws (2026-11-14, 4 commits after `8de76cf`, pushed 2026-11-30)
Lukas asked for cleanup and speed with nothing visible changing. Done, and checked against the previous build with the
same data and the same scripted taps (Release, `-perfData 104 -perfLog 1`): every recorded animation (open an exercise,
swipe pages, untick / tick, pad up, typing, kg ↔ Reps) matches frame for frame.
- **Set rows don't read the store.** `SetRows` (LogView.swift) works out a `SetRowState` per row (values, active field,
  fresh, red flash, PR, just ticked) and `SetRow` is `Equatable` (`.equatable()`), so only rows whose state changed redraw.
  The pad's bottom room + keeping the field in view is `PadRoom`; page dots / stopwatch / pad are `LogBottom`. Neither
  LogView nor LogPage reads `store.pad` any more: a key press used to redraw every page and every row.
- **RootView doesn't read the data.** The appearance setting (`Appearance`) and the toast-over-tabs check (`RootToast`)
  are small views; they made the whole tab view redraw on every tick, sync and exercise-screen open/close.
- `popUpClose` is a `PopUpClose` value (Equatable by host) instead of a closure (compiler warning: dependents redrew on
  every update). Views still call `popUpClose()`.
- Tidy: removed `DayKey`, `DayPage.capsule`, `Fmt.weekdayShort`, `Cloud.usesPassword`, `Store.justUnticked` (set, never
  shown); `.clippedCard()` = `.card()` + the rounded clip; `Color.padBg` is `popBg`; `sheetColors()` calls `pageColors()`.
- Numbers (same data, same taps, from opening an exercise on): view redraws 260 → 191, set-row redraws 60 → 23, tab view
  7 → 0; opening the pad 1 row instead of 4, typing 4 rows instead of 16. Dropped frames after the open 435 → 315 ms (the
  Simulator's noise is ±150 ms). Opening an exercise is still ~100–500 ms in the Simulator: the Time Profiler shows almost
  no time in our code there; it's the system presenting the sheet.
- Left as is: each tick still redraws Today (TodayView, DayPage, WeekStrip, the group and its list) behind the exercise
  screen, because they read the data; and each data change redraws the exercise pages (LogPage) once or twice. Both are
  cheap now, but they're the next place to look. The one compiler warning left (Cloud.swift, `batch.commit` callback) is
  on purpose: offline, a sync must not wait for the server.
- **Identical before/after runs:** the `-perfData` training is random per install. Save `training-perf.json` from the
  app's data container (`xcrun simctl get_app_container <UDID> io.github.lukaslundmark1.training.native data` →
  `Library/Application Support/`) and copy it back in after each fresh install, before launching. To build the old
  version, `git checkout <commit> -- Training`, build, copy the .app aside, `git checkout HEAD -- Training`.

## Dark mode: Apple's sheet colours (2026-11-12, changed back 2026-11-13)
- Tried on 2026-11-12: sheets that are full pages in the web app drawn black with #1c1c1e cards (a `BaseLevel` trait
  override). **Undone on 2026-11-13 at Lukas's request ("I want consistency").** When a sheet opens on top of another,
  iOS darkens the edge of the sheet behind to about #141415 whatever its colour (measured). On Apple's grey sheets
  (#1c1c1e) that's invisible (Calendar, Mail; Lukas checked with a recording); on black it showed as a lighter strip.
- Now every sheet uses iOS's own sheet colours in dark mode: #1c1c1e background, #2c2c2e cards (`Color.bg` / `Color.card`
  resolve that way inside sheets). The main tabs aren't sheets and stay black, like Apple's apps.
- `.pageColors()` and `.sheetColors()` (UI/Theme.swift) both just give the sheet a solid background (iOS 26 otherwise
  draws partial-height sheets as see-through glass). Keep using them on new sheets.
- Don't use `secondarySystemBackground` / `tertiarySystemBackground` for sheet backgrounds or cards (#2c2c2e / #3a3a3c
  in a sheet); use `Color.bg` / `Color.card`.
- **Finish / Duration pop-up (2026-11-12, Lukas):** a short pop-up sized to its content. Duration is one row like an iOS
  Settings row: "Started 20:36" on the left, the value in a capsule on the right ("1 h 05 min"); tapping it shows the
  hour/minute wheels inside the same card (open at first when changing a finished workout's Duration, closed when
  finishing). A footnote only when it ends at the last set or the timer wasn't running. Lukas had found the old layout
  (header + sentence + loose wheels) clunky and the wheels too low.
  Animation details (all checked frame by frame): the value text is two copies faded into each other (changing a Text's
  colour mid-animation redraws it apart from its capsule); the wheels (UIKit) jump to their place instead of moving with
  the card, so they fade in 0.22 s late and out fast.
- **Pop-ups over the exercise screen aren't sheets:** iOS pushes a sheet back and switches it to lighter (elevated) colours
  when another sheet opens on top of it, so the black exercise screen went grey behind them (Lukas's screen recording).
  SwiftUI can't turn that off (`presentationBackgroundInteraction` doesn't help). LogView draws Finish / Duration, Note and
  Link video itself with `PopUpHost` (UI/Theme.swift): slides up, pull down or tap outside to close, darkens the page
  (black 50%, like the web's backdrop), rides above the keyboard. Views inside call `popUpClose` from the environment
  instead of `dismiss` (which would close the exercise screen) and use `Color.popBg` / `Color.popCard` (pop-up colours
  that don't depend on the interface level). Finish draws its own `PopUpBar` and sizes itself (so opening the wheels is
  one movement); Note and Link video keep their NavigationStack and get a measured height (`.popUpHeight`). From Today,
  Finish is still a normal sheet. History and Add exercise from the exercise screen are still full sheets.

## Where things stand
- **Auto-renew (2026-11-24):** an hourly launchd job on this Mac re-signs and installs the latest commit on Lukas's iPhone
  over Wi-Fi when under 3 days of the free 7-day signature are left (README → "It renews itself"; `dev/auto-install.sh`).
  So **every commit on `main` reaches his phone within ~4 days, without ▶**: don't commit half-finished work to main.
  Log: `~/Library/Application Support/TrainingAutoInstall/log.txt`. It worked on 24 Nov, 29 Nov, 3 Dec and 7 Dec; since 11 Dec
  it fails (see "Open: the app expired" above). On
  29 Nov the install failed twice before working an hour later (the phone was listed but not ready, probably locked);
  the hourly retry covers that, nothing to fix. It builds `main` from its own mirror, updated by `.git/hooks/post-commit`
  (only commits on `main`; hooks aren't in git, so after a fresh clone run `dev/auto-install.sh --setup` again).
  Commits made another way (a merge, a rebase, `git pull`) don't run post-commit: re-run `--setup` to refresh the mirror
  (or just push to it, as the hook does: `git push --force "$HOME/Library/Application Support/TrainingAutoInstall/repo.git" main:main`).
- Built and tested in the Simulator (iPhone 17, iOS 27.2, light and dark); 86 unit tests pass (2026-12-21). Lukas has the project
  open in Xcode with his Team set; ▶ still works for an instant install, otherwise auto-renew brings commits within ~4 days.
- Pushing β work only publishes the `ios-native/` folder on GitHub Pages; it doesn't change the web app.
  Commit style: `native: <what>` + bullets. Pushing from this Mac works (HTTPS, token in the keychain).
- `GoogleService-Info.plist` is in `Training/` (Lukas registered the iOS app in Firebase on 2026-11-11), so sign-in works.
  Whether he has signed in with his real account on the β app is unknown: ask before testing anything that would touch it.
- Lukas tests on his iPhone and reports by feel (he sent a screen recording for the kg ↔ Reps bug). He confirmed
  videos work on the phone (2026-11-12); History → day not confirmed yet.

Feature session (2026-11-12, all verified in the Simulator, light + dark; details under "Done" below):
- **Calendar** from the month name on Today; **videos on sets** (Photos links, `LoggedSet.v`); **History → day** opens
  that day's exercise screen on top; past days show their date on the exercise screen; video player plays sound on silent.
- **Number pad kg ↔ Reps:** one animation rule (`switching ? Motion.soft : .easeOut(0.15)` keyed on field + set +
  value); two rules made a switch that changed the number snap in ~4 frames. "Next set ›" no longer truncates.
- History computes PRs once per list (a per-card `prSets` slipped in with History → day; fixed).

Polish session (2026-11-12, earlier; all verified in the Simulator, light + dark, frame by frame where it moves):
- **Rest stopwatch** no longer covers content: `RestRoom` (in `UI/Common/Floating.swift`) adds bottom room to each tab's
  list while it shows. It has to sit on the List inside the NavigationStack (on the NavigationStack it does nothing).
  The pill got a solid-ish card backing like the toast.
- Plans list: "Active" sits next to the name (`Row(tag:)`). Exercise database: filter chips are a `safeAreaBar` under the
  search field, edge to edge. Exercises tab says "Last logged today / yesterday". Settings no longer says "prototype".
  Removed the unused `ComingSoon` view.
- **Workout summary:** tapping an exercise opens its History *on top* of the summary (a sheet from `SummaryView`);
  closing it returns to the summary. (It used to close the summary and open the exercise screen.)
- **Number pad:** (1) slides fully off (transition offset = its height + safe bottom + 24; `.move(edge:)` left its top row
  peeking out). (2) **Swipe down to close** (drag on the pad, follows the finger, > 70 pt or a flick closes, else springs back;
  a swipe starting on a key doesn't type it: `dragged` flag). (3) Keeps showing its last contents while it slides away
  (`lastShown`): it used to empty instantly on close, leaving only a pressed Done button to fall on its own.
- **Press animations are scoped** (`PressStyle`, `CardPressStyle`, `KeyStyle` use `.animation(_:body:)`): the old
  `.animation(value: isPressed)` also animated the button's *position* when a tap moved it away, on the press spring.
- **Ticking a set with an empty field:** the field flashes red (stroke + light fill) for 0.55 s and fades back
  (`Store.bad` cleared after a token-checked delay; `SetRow` animates it). A failed tick no longer moves the pad to the next set.
- Answered 2026-11-12: **keep the red trash icon** on every Today row (no swipe to delete). **Keep the rest stopwatch as a
  floating pill for now**; iOS's `tabViewBottomAccessory` (the Music-style strip above the tab bar) stays an option he may want later.
- Known small quirks, not fixed: the Exercises tab's title starts small (inline) and only turns large after pulling down
  (searchable drawer + iOS 26; `.navigationBarTitleDisplayMode(.large)` / `defaultScrollAnchor` didn't help). On the
  exercise screen, when the list scrolls up for the number pad, the big exercise name slides under the ✓/timer buttons.

Done (steps 0–4 of NATIVE-REBUILD §8, plus extras Lukas asked for):
- **Today:** week strip (sliding capsule), swipe days, plan-driven days and labels. **A day's workouts are foldable groups**
  (arrow, open by default), each with **Move** (month calendar; only that workout moves, the rest of the plan stays on its
  dates) and its **own timer and Finish** ("Finish Pull", then "Finished in 42 min" + "Workout summary"). Single exercises
  go in "Other exercises". The same exercise can be in two workouts with separate sets. Rings, progress bar, Add exercise /
  workout, drag to reorder within a workout (≡ or press-and-hold; stops at the workout's edge; a floating copy follows the finger, see 2026-12-11), red trash.
  Removed at Lukas's request: Can't make it today / Move back a day / Undo move / Do X today / Do it today.
  Code: `Model/Groups.swift`, `Model/Sessions.swift`, `UI/Today/` (DayExerciseList has WorkoutGroupView + LongPressDrag).
- **Exercise screen** (sheet): Last time → History, note, instructions, set rows, ticking, own number pad, add/remove
  set, page dots and swiping, rest stopwatch, toasts, the timer of the workout on screen (tap start / pause / carry on).
- **Finish sheet** and **workout summary** per workout (counts up, PRs, ▲ / ▼ / = against last time).
- **Workouts tab:** Plans | Workouts, workout editor, plan view (Up next, Coming up), plan editor, start/end plan.
- **Exercises tab:** search + Add exercise at the top, the 130-entry database with filters, exercise form, exercise page
  with Swift Charts (Est. 1RM / Heaviest / Volume / Reps; 3M / 6M / 1Y / All; scrub), history with PRs.
- **Accounts and sync:** email + password (create, forgot password), live two-way sync with the web app in its format,
  status badge, sign out with "Remove my training from this phone", delete account. Details below.
- **Settings:** name, account, units, appearance, week start, default sets, import/export backup, delete account.
- **Friends** (2026-11-12): Friends tab, friend code, requests, a friend's profile (stats, workouts, an exercise's graph),
  your own profile, sharing switch, remove friend, sending workouts/plans (inbox, add/decline, unsend, history). Details below.
- **Calendar** (2026-11-12): tap the month name on Today (blue ⌄ next to it) → a sheet of months
  (first trained month or a year back → a year ahead; dot = trained, ring = planned, selected day blue, today red, Today
  button); tap a day to go there. Jumps over 14 days land at once instead of scrolling through every day (also Today).
  `UI/Today/CalendarSheet.swift`: `MonthGrid` + `CalendarDay` are shared with MoveSheet. A lazy list needs
  `scrollPosition(id:)` for its start month (`scrollTo` on appear did nothing); `@Environment` read outside `body` crashes.
- **Videos on sets** (2026-11-12): "Link video" next to "Add a note" → pick done set(s) → Photos picker
  (videos) → linked. Stored as Photos cloud identifiers in `LoggedSet.v` (synced; web app keeps it, doesn't show it).
  Blue icon under a set's number plays; History shows thumbnails; player can unlink. Code: `Model/Videos.swift`
  (`linkVideos`/`unlinkVideo`, `VideoLibrary`: ids ↔ PHAsset, thumbnails, player items), `UI/Log/VideoViews.swift`,
  `VideoTests`. Test videos in the Simulator: record its screen with `simctl io recordVideo`, then `simctl addmedia`.
  Sound plays on silent (`VideoLibrary.movieSound`, the player sets `.playback` while open; not checkable in the Simulator).
  Not verified: a real iCloud Photos library / switching phones (the Simulator has no iCloud Photos).
- **History → day** (2026-11-12): tapping a day card in History opens that day's exercise screen as a
  sheet on top (`HistoryList.openLog`, `Store.logStart`); closing returns to History. Past days show their date above the
  exercise name. Exercise screens can stack, so `Store.logOpen` is now a count (`logDepth`).
- Not done: shared exercise database (browse shared entries, "Share to the database" on your own), embedded YouTube player, Google sign-in (only if asked), `#add-CODE` invite links opening the β app (they open
  the web app; the β app would need associated domains).

## Performance session (2026-11-12, commit `a745eb9`; details and numbers in ../docs/DECISIONS.md → "Fully native app: performance and battery")
Lukas: nothing felt slow, but "animation performance could be better"; then: optimise everything with lots of fake data.
Done, all verified in the Simulator (dark + light) and by tests; **not yet felt on his phone**: ask once how it feels
(opening, swiping days, ticking, opening an exercise). ▶ now builds Release: if Xcode shows two "Training" schemes, the
shared one is right.

Rules for UI changes that keep it fast (learned this session):
- Don't put an animation's state in the same view as something heavy (a Chart, a long list): the whole view re-renders
  every frame. Give the animation its own small view (`DrawInCover` is the example).
- No endless SwiftUI animations (phaseAnimator, repeatForever, symbol effects) on screens that stay open: they redraw every
  frame and keep the display at full refresh. Use Core Animation (`PulseDot`) or nothing.
- No lazy grids/stacks inside lazy stacks for small fixed content (calendar months are plain rows now). Don't make the Today
  pagers' ForEach range big again; their windows recentre only when scrolling is idle.
- A view that reads `store.pad` (or anything else that changes on every key press) must be small: give big views their
  values as plain parameters instead (`SetRowState`), and keep `RootView` / `LogView` free of data reads (2026-11-14).
- Store lookups: use the cached helpers (`dayOf`, `setsOf`, `index`, `prevBest`); a new cache must be cleared in
  `data.didSet` and call `access(keyPath: \.data)` when it answers without reading `data`.
- After a visual change, a quick check that nothing regressed: `CONF=Release ./dev/run-sim.sh launch <UDID> -perfData 104
  -perfLog 1` + the log stream (below) shows dropped frames and which views redrew.
- **▶ builds Release** (`Training.xcodeproj/xcshareddata/xcschemes/Training.xcscheme`): the Debug build ran Swift and
  Firebase unoptimised, 2–5x slower. `dev/run-sim.sh` / `run-emu.sh` build Debug explicitly; `CONF=Release dev/run-sim.sh
  launch <UDID> [args]` builds what ▶ builds.
- **Store:** O(1) "sets changed?" (`SetsID`), set index updated in place on tick/untick/edit (`commitSets`,
  `SetIndex.insert/remove/update`), `dayMemo` (dayOf), `prevBestMemo`, integer day maths in `Day0`, memoised `Fmt` dates,
  `purgeStalePlanDays` once per burst from the store (not `onChange(of: store.data)` in TodayView), saves on a serial
  background queue (`FileWriter`, also for the sync state). Caches that skip reading `data` call
  `access(keyPath: \.data)` so views still redraw when it changes: keep that if you add another.
- **Today pagers are windowed** (`dayWin`/`weekWin`, recentred only when scrolling is idle, with `proxy.scrollTo` in the same
  no-animation transaction; far jumps get a new window). Don't recentre mid-scroll: the page jumps.
- **Charts:** `DrawInCover` (its own view: the old mask redrew every mark each frame), `thinned(_:to: 100)` (LTTB).
- **Battery:** `PulseDot` (Core Animation blink for the running timer), clocks aligned to their start second.
- Calendar months are plain rows. Left as is (see DECISIONS): calendar opening (~170 ms with 2 years: the lazy month list
  measures every month above the start), first sheet opens (system), sync push (~4 ms per change with 10k sets).

How to measure (the tools exist now):
- `CONF=Release ./dev/run-sim.sh launch <UDID> -perfData 104 -perfLog 1`, then
  `xcrun simctl spawn <UDID> log stream --style compact --predicate 'subsystem == "perf"'`: dropped frames per second, slow
  work (`Perf.measure`), and which views redrew after each burst (`let _ = Perf.body("Name")` in a body). `-perfData` uses
  `training-perf.json` and turns sync off; don't use it on Lukas's phone without his OK (see "Waiting for Lukas").
- Time Profiler: `xcrun xctrace record --template 'Time Profiler' --device <UDID> --attach Training --time-limit 10s
  --output x.trace`, then `xcrun xctrace export --input x.trace --xpath '/trace-toc/run[@number="1"]/data/table[@schema="time-profile"]'`
  and sum main-thread samples (1 ms each) by frame or binary. The Simulator's frame drops vary ±150 ms run to run (the Mac
  is shared with Lukas's simulators): compare summed CPU over 3+ repeats, not single hitches.
- Idle CPU: `ps -o %cpu= -p $(pgrep -f "<UDID>.*Training.app/Training")` (Today idle = 0%, exercise screen idle ≈ 0.2%).
- Known pre-existing glitch (not fixed): tapping a day in the week strip and tapping the page again before it finishes
  scrolling can leave the page on the old day with the new day selected.

Other ideas if they come up later (don't push them): decide the β app's future (replace `../native/` for himself and/or
TestFlight, $99/year); leftovers (shared exercise database, YouTube player, Google sign-in only if asked, invite links
opening the β app); the web app's open list in `../CLAUDE.md` (coaching switch, muscle-group labels/filter, more
tracking types).

## Friends (how it works, for whoever changes it)
- `Model/Friends.swift` (Firebase-free, tested in `FriendsTests`): `FriendLink` and `Gift` parsed (and cut to size) from
  documents, gift payloads built (`exPayload` / `workoutPayload` / `planPayload`) and imported (`importExercise` /
  `importWorkout` / `importPlan` on `AppData`, a port of app.js with the same limits), `ProfileSource` (yours from the store,
  a friend's from `FriendLoad.source`, cleaned with `Clean.*`), profile stats.
- `Model/FriendsCloud.swift`: `Friends`, owned by `Cloud` (`cloud.friends`), started at sign-in and stopped at sign-out /
  delete account. Listeners on `links where members array-contains me`, `gifts where to == me`, `gifts where from == me`;
  `ensureCode` (retries every 5 s → 1 min while offline); your name goes to the code doc and every link 1.5 s after it
  changes (`nameMaybeChanged`, called from `store.onChange`); a friend's training cached 1 min, an exercise's full history
  loaded on its page. `Store.openRequest` opens an added gift in the Workouts tab.
- `ProgressCard` / `HistoryList` take an optional `ix:` (someone else's `SetIndex`); `SetIndex.series` / `prSets` hold the
  maths for both (Store's versions call them).
- UI: `UI/Friends/` (FriendsView = tab + Avatar/CapsuleButton/CircleX; ProfileViews = profile sheet with pushed pages and
  gift history; FriendSheets = add friend, accept, gift, send pick, send to). Send buttons in `WorkoutEditor` and `PlanView`.
- Gift history and a friend's page work the same for web and β friends (verified both directions, see DECISIONS).

## Accounts and sync (how it works, for whoever changes it)
- Each workout has its own timer: `sessions` on the day (`Model/Sessions.swift`); the day's `session` is kept as their span.
- Days with several workouts add `w` (items, sets), `moved` (a day's workout) and `away` (day) to the shared format;
  the web app keeps them. Since 2026-12-01 backups keep them too, in both apps (`Clean.backupSet` / `Clean.backupDays`, a
  port of app.js `backupSet` / `backupDays`; friends' training is still cleaned without them).
- `Model/SyncCore.swift`: Firebase-free and unit-tested (`SyncTests`): FNV hash (same as app.js), `ops` (what to send:
  changed records with `u = now`, `{deleted: true, u}` tombstones for records gone since the last sync), `merge` (incoming
  documents; first sync = account wins; the listener skips unchanged hashes), `listenFrom` (stable query, moves monthly),
  `HashCache` (no re-encoding of thousands of unchanged sets on every push).
- `Model/Cloud.swift`: the Firebase side, a line-by-line port of app.js `startSync` / `listen` / `pushChanges` /
  `retryPush` / `wipeDevice` / `deleteAccount` / `friendlyAuthError`. Collections `users/{uid}/{exercises|workouts|days|sets|plans|meta}`,
  `meta/settings` + `meta/active` (`{planId: null}` when no plan). Pushes 600 ms after a change (`Store.onChange`), in
  batches of ≤ 400, marked synced at once and un-marked + retried (15 s doubling to 5 min) if refused; also on coming
  back online (`NWPathMonitor`) and to the foreground. The first download uses `source: .server` so an empty offline
  cache can't look like an empty account. What was last synced lives in `sync.<uid>.json` next to `training.json`.
- **Whose data is on the phone** (`Store.claimLocalData`, the web app's `tt.owner`): a different account signing in puts
  the previous person's data aside (`training.<uid>.json`) and loads theirs. The sample training (`tt.sample`, also
  recognised on old installs by its `sample-ppl` plan) is replaced by an empty start, never uploaded.
- **Safety fix not in the web app:** the remembered sync state is used only if the phone's data already belonged to that
  account; otherwise it does a full merge. In the web app, signing in again after another account wiped the phone would
  use the stale state, see everything as deleted and tombstone the whole account. (Web app not changed; Lukas was told.)
- Incoming changes replace `store.data` but keep the number pad and typed values; a units change (from any device)
  clears typed values, like the web app.

## Testing sync (Firebase emulators, no real accounts)
Never test against Lukas's real account. Firebase's local emulators run on this Mac:
1. `cd` to a scratch folder, `npm i firebase-tools@14`, copy `../firestore.rules` there and a `firebase.json` with
   `{"firestore":{"rules":"firestore.rules"},"emulators":{"auth":{"host":"127.0.0.1","port":9099},"firestore":{"host":"127.0.0.1","port":8080},"ui":{"enabled":false},"singleProjectMode":true}}`
   (the `host` matters: without it the Firestore emulator may listen on IPv6 only and both apps report "unavailable"),
   then `npx firebase emulators:start --only auth,firestore --project workout-tracker-705ae` (needs Java; 17 works).
2. `ios-native/dev/run-emu.sh <UDID>` builds and launches the app with `-emulator 127.0.0.1` (debug builds only: a fake
   iOS app id, the Auth and Firestore emulators, memory cache). Create throwaway accounts in the app.
3. The web app against the same emulators: copy `index.html`, `app.js`, `firebase-*.js` to a scratch folder; in app.js
   change `initializeFirestore(app, {` to add `host: '127.0.0.1:8080', ssl: false,` and set
   `cloud.auth.config.emulator = { url: 'http://127.0.0.1:9099/' }` right after `initializeAuth`; add
   `http://127.0.0.1:9099 http://127.0.0.1:8080` to the CSP's connect-src; turn off the service worker; serve it on a
   spare port. Sign in from the browser console with `cloud.fb.signInWithEmailAndPassword(cloud.auth, …)`.
   Throwaway accounts are quickest made with the Auth emulator's REST API: POST
   `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x` with `{email, password, returnSecureToken: true}`.
   An emulator account survives in the simulator's keychain even after uninstalling the app: sign out in Settings first.
4. Read what's stored: POST `http://127.0.0.1:8080/v1/projects/workout-tracker-705ae/databases/(default)/documents:runQuery`
   with `Authorization: Bearer owner` and a `structuredQuery` over a collection (`allDescendants: true`).
Verified this way on 2026-11-11: web → native and native → web for sets (tick, untick = tombstone, edit), exercises,
workouts, days (timer, finish), plans (create/start on web, Move back on native: both apps compute the same schedule),
settings (units switch live) and the friend code; relaunch sends nothing; sign out + remove, sign back in (all restored);
switching accounts (previous data put aside, nothing uploaded); delete account (docs + auth user gone, the other
account untouched); the stale-sync-state case above.

## How to work on it (what worked so far)
- Build + run: `ios-native/dev/run-sim.sh launch` (or `launch <UDID>` for another simulator). Drive it with the
  iOS Simulator tool (`mcp__Claude_Code_iOS_Simulator__control`).
- **Lukas sometimes uses the main Simulator himself while you work.** If the screen shows something you didn't do, stop
  tapping there and use a second simulator (e.g. iPhone 17 `E641F2E5-E089-4733-A07E-CFB29E612F7F`); shut it down after.
- Tests: `xcodebuild test -project Training.xcodeproj -scheme Training -destination 'platform=iOS Simulator,name=iPhone 17'`.
  Run them on a simulator **other** than the one you're looking at (a test run can shut that one down).
  If every run fails with "failed to launch … No such process" (no crash report), the default build folder is stale:
  add `-derivedDataPath <scratch folder>` for a fresh build (2026-11-12).
  70 tests (thousands of checks; `PRChipTests` is new): performance (`PerformanceTests`: day maths = Calendar, in-place index and remembered days
  = a rebuild after 300 random ticks/edits, file writes in order, chart thinning), friends (`FriendsTests`: gift import = app.js on a messy gift, codes, links, profiles), per-workout timers (`SessionTests`), day groups and Move (`DayGroupsTests`), sync (`SyncTests`: what's sent, merging, web-shaped documents, hash/friend code = app.js), logic, sanitizers (must equal app.js on a messy file), schedule (replays 1,500 steps recorded from
  app.js's own plan code; regenerate with `node ios-native/dev/schedule-fixtures.js`), workouts, exercises, sessions, reorder.
  For new ported logic, get expected values from app.js itself (node) rather than by hand: two hand-written expectations
  were wrong this session.
- Animations: screenshots lag ~1 s and can't show motion. Record and look frame by frame:
  `xcrun simctl io booted recordVideo --codec=h264 --force out.mp4` (stop with `kill -INT`), then
  `swift ios-native/dev/frames.swift out.mp4 dir 30 4` and `swift ios-native/dev/montage.swift dir 0 80 2 0.5 m.png`.
  That's how the "page dots hop in" bug was found. For small things (a tick, a chip, an icon) a crop of the same region
  across frames works better than `montage.swift`: write a ~30-line Swift script that crops x/y/w/h fractions from every Nth
  frame into a grid with frame numbers (the one used on 2026-11-14 was in the scratchpad, gone). `recordVideo` starts ~1–2 s
  late and the tap lands later than you think: extract the whole recording, overview every 10th frame, then zoom in.
- Reduce Motion in the Simulator: `xcrun simctl spawn <UDID> defaults write com.apple.Accessibility ReduceMotionEnabled -bool true`
  then relaunch the app (set it back to false after). Largest text: `xcrun simctl ui <UDID> content_size accessibility-extra-extra-extra-large`
  (back with `large`). A fresh install (`simctl uninstall` + install) gives sample data dated around today.
- Tapping a week-strip day and tapping again before the page settles leaves the page on the old day (known glitch below):
  relaunch the app rather than fighting it.
- The Simulator's injected drags send few touch points (a fast `touch_path` loses the start of the movement); use many
  points ~60 ms apart. Text typed with the tool can arrive after your next tap.
- Swift: default actor isolation is MainActor; model types and pure helpers are `nonisolated`. Firebase callbacks arrive
  on the main queue; they use `MainActor.assumeIsolated`. The project uses
  folder-synced groups: new files in `Training/` and `TrainingTests/` need no project-file edits.
- Gestures on list rows inside a ScrollView: SwiftUI's long-press-then-drag (and `simultaneousGesture(DragGesture)`)
  stops the page scrolling. Use `LongPressDrag` (a UIKit long press, `UI/Today/DayExerciseList.swift`), attached to the
  content *inside* a Button's label so it's asked before the button (attached outside, it never fired).
- In a `LazyVGrid`, every cell across all `ForEach`es needs a distinct id (repeated 0, 1, 2… dropped cells silently).
- Typing in the Simulator: the first keyboard use shows a "slide to type" tip that swallows the next tap. Fast injected
  text can lose characters in fields that reformat as you type (the friend-code field): type a character at a time.
- **Quick injected taps don't flip a SwiftUI Toggle**; use `tap` with `duration: 0.15`. Plain buttons and tabs are
  also more reliable with `duration: 0.15`. Tap coordinates are device points (iPhone 17: 402 × 874), not screenshot pixels.
- Right after booting a simulator, input isn't accepted for ~10 s ("input connection is still starting up"): wait, retry.
- Opening the number pad scrolls the set list up: take a screenshot before tapping a tick, or you'll hit a pad key.
- `xcrun simctl ui <UDID> appearance light|dark` switches the theme. A fresh install (`simctl uninstall` then install)
  gives the sample training, handy for tests.
- A view that's being removed with a transition is still redrawn from the store: if its body reads state that just
  became nil it goes blank instead of sliding away (keep a snapshot, as the number pad does).
- `.sheet` is the "slides up from the bottom" Lukas asked for (Apple's own springs and pull-down). Editors use
  `.interactiveDismissDisabled()` and close with ✕ / ✓.

## Code map (Training/)
- `Model/Models.swift` records (web JSON shape, lenient decoding) · `Format.swift` dates, units, number text, e1RM ·
  `Store.swift` the @Observable store: data + JSON file, set index, ticking, number pad, toasts, new day, whose data ·
  `Groups.swift` workouts on a day, Move · `Sessions.swift` each workout's timer/Finish ·
  `Plans.swift` plan schedule + moving plan days · `Workouts.swift` save/delete/start/end · `Library.swift` exercise
  database, chart series, PRs, summary · `Sanitize.swift` `Clean.*` · `SampleData.swift` · `SyncCore.swift` + `Cloud.swift`
  accounts and sync · `Friends.swift` + `FriendsCloud.swift` friends, profiles, gifts · `Perf.swift` performance tools
  (`-perfData`, `-perfLog`) · `Videos.swift` videos on sets
  (Photos ids, thumbnails, playback, movie sound).
- `UI/RootView` tabs + floating rest/toasts · `Today/` (TodayView, WeekStrip, DayExerciseList + WorkoutGroupView, MoveSheet, CalendarSheet = MonthGrid + CalendarDay) ·
  `Log/` (LogView sheet, SetRow, NumberPad, VideoViews = Link video / thumbnails / player) · `Workouts/` · `Exercises/` · `Summary/` · `Friends/` · `Common/` (Finish, Add, Note,
  Settings sheets; `AccountViews` sign in / sign out / delete account; RestPill, Toast) · `Theme.swift` colours, springs (`Motion`), haptics,
  and the look's pieces: `Font.num`/`numFont`/`NumText`, `Grad`, `Burst`, `BounceOnce`. `LandIn` is in LogView.swift; `WorkoutBar` and
  `PRSticker` in DayExerciseList.swift; the PR chip and tints in SetRow.swift; `Store.prChip`/`chipText` in Store.swift.

## Lukas's preferences (learned so far)
- Things slide up from the bottom and go back down; Apple's design language, springs with weight, haptics everywhere.
- He judges by feel and reports bugs precisely ("dots hop in", "quick deletes reappear"); reproduce before fixing.
- Small UI changes: just do them. He liked: sheets, grey = in the summary, chart ranges, Add exercise at the top.
- Replies: technical is fine, but high level and short (since 2026-11-30). Commit messages `native: <what>` + bullets.
- He's happy to make product calls when given 2–4 concrete options with a recommendation (AskUserQuestion worked well);
  he picked the native-only route for things the web app can't represent.
- He tests by feel on the real phone and reports several issues at once; fix all, verify each in the Simulator.
- For a big look change he wants to see mocked-up options first (images, same screens for each), then mixes, then an approved list.
  He liked the playful direction (animated icons, celebrations) but found multicolour confetti too much: keep bursts small, one colour.
- Pop-ups for things already shown on screen feel redundant to him (removed the PR pop-up). VoiceOver isn't a concern for him.
