# Handoff: Training β (native SwiftUI app)

Updated 2026-12-23. **Only what's true now**: state, open points, rules, how to work and test. Finished work, with its details and
numbers, is in `HANDOFF-HISTORY.md`; search it for the area you're changing (`grep -n`), don't read it through.

**How to work:** small UI changes are "just do them"; verify each on the second Simulator in light + dark, record anything that
moves and look at the frames, run the tests, commit. Ask before pushing. **Read:** `../CLAUDE.md` (how Lukas works), this file, and
the "Fully native app" entries in `../docs/DECISIONS.md` for the area you touch (every choice and why). Also
`../docs/NATIVE-REBUILD.md` (original plan, data format) and `README.md` here. Shared rules: β and `../app.js` must give the same
results; when docs and code disagree, the code wins.
**Keeping this file short:** change facts here in place; when a piece of work is done, put its story in `HANDOFF-HISTORY.md` and
leave only a rule here, if there is one.

## Where things stand (2026-12-23)
- **The last work is the pink theme** (23 Dec, DECISIONS → "Pink theme"): Settings → Color. Pushed; Lukas hasn't said how it
  feels yet. The web app has it as v0.37. 89 unit tests pass (iOS 27.2 Simulator). Not seen in pink: signed-in friends screens, plan editor, video player, Move sheet.
- Before that: removing muscle groups and equipment from the screens (23 Dec, DECISIONS → that name), pushed; Lukas hasn't said
  how it feels yet. The web app has the same change as v0.36 (`../docs/WEB-HANDOFF.md`).
- **On his phone:** `e0c41b4`, installed 23 Dec with `--force` (he asked), opens until **Wed 30 Dec 13:38**. It should renew itself
  from 27 Dec on.
- **Next session, first thing:** check that it did (`log.txt`, below), and ask how the bug-fix pass feels (Swap → New exercise,
  finishing a workout).
- **Not checked on screen after the bug-fix pass:** the friends sheets (gift, accept, remove a friend) and deleting an account;
  they need a signed-in account (emulator, below). The other flows were checked in light or dark, not each in both.
- `GoogleService-Info.plist` is in `Training/`, so sign-in works. Whether he has signed in with his real account on β is unknown:
  ask before testing anything that would touch it.
- Pushing β work only publishes the `ios-native/` folder on GitHub Pages; it doesn't change the web app.

## Getting it on his phone (free Apple ID: 7 days at a time)
- An hourly launchd job re-signs and installs the latest commit on `main` when under 3 days are left (README → "It renews itself";
  `dev/auto-install.sh`). So don't commit half-finished work to `main`. It needs the Mac unlocked with its screen on, the phone
  reachable, and an account saved in Xcode.
- It lives in `~/Library/Application Support/TrainingAutoInstall/`: `log.txt`, `last-build.txt`, `last-install.txt`. After changing
  `dev/auto-install.sh`, copy it there (or run it with `--setup`). It builds from its own mirror, updated by `.git/hooks/post-commit`:
  after a merge, rebase, pull or fresh clone, run `--setup` again.
- **"No Accounts" = Xcode's *saved* account list is empty**, even if its window still shows him signed in (that happened with an Xcode
  open since 11 Dec). Check: `defaults read com.apple.dt.Xcode DVTDeveloperAccountManagerAppleIDLists`. Fix: Lukas quits and
  reopens Xcode and signs in himself (Settings → Accounts → +), then `auto-install.sh --force` (**ask first**, it installs on his
  phone; phone unlocked). Whether the saved sign-in lasts is unknown: it vanished twice in December.
- **▶ in Xcode installs but may not extend the 7 days:** Xcode reuses its profile until that runs out. `--force` gets a new one.
- Never delete the app from his phone to fix this: his training is in it. Installing over it keeps everything.
- Mac logs: `/usr/bin/log show` (plain `log` in zsh is a built-in and silently finds nothing).

## Waiting for Lukas
- **Pink theme:** his verdict on β (he asked for the push before saying how it looks).
- **Warn at the first failed renewal?** Offered, not answered. Today it only notifies with under a day left.
- **Measure on his phone?** Offered 2026-12-12, no answer. Every number so far is from the Simulator (±15%). Only with his OK;
  in `-perfData` mode, ticking *today's* sets still writes the shared rest-stopwatch setting (the benchmark uses a past day).
- **Pushing:** `../CLAUDE.md` says small fixes "have been pushed directly"; this file and `../docs/WEB-HANDOFF.md` say ask first.
  Follow "ask first" until he picks one, then make the files agree.
- **"Before every push" in `../CLAUDE.md` → Testing** lists web checks only. Does he want them for β-only pushes too?
- **Not heard yet:** how the speed-ups (12 Dec) and the PR chips on the phone feel (too many orange rows?), History → day.
- **A rare way to lose an account, found 2026-12-24, not fixed in β:** if `training.json` can't be read, `Store.init` starts with the sample
  training while `tt.owner` still matches, so `claimLocalData` returns true and the old `sync.<uid>.json` makes everything look deleted.
  Fix like the web app's `loadedWhole` (v0.38): remember that loading failed and do a full merge.

## Rules for changes
**Sheets and pop-ups**
- Follow the rules at the top of `UI/Common/SheetFlow.swift`; `SheetRulesTests` fails on a sheet that closes itself and its opener, a
  new `asyncAfter` or `onAppear { dismiss() }`. For a delay that isn't about sheets, raise the count in that test on purpose.
- The exercise screen's add/swap sheet belongs to `LogView`, not a page (`openAdd`). `LogRoute.g` nil = the workout it was logged in.
- Finish / Duration, Note and Link video over the exercise screen are drawn by `PopUpHost` (Theme.swift), not sheets, because iOS lightens
  a page behind a sheet. Inside them call `popUpClose`, never `dismiss`; use `Color.popBg` / `Color.popCard`.
- New sheets: `.pageColors()` or `.sheetColors()` for a solid background; `Color.bg` / `Color.card`, never
  `secondarySystemBackground` / `tertiarySystemBackground`.

**Colour themes** (`Palette`, `Pink`, `Blue` in Theme.swift)
- Only use the app's own colours (`Color.tint`, `.green`, `.bg`, `.card`…), never `Color(uiColor: .system…)` in a screen. They're computed
  and read `Palette.shared`, so views redraw by themselves; don't store them in a `static let`.
- On a filled `tint` / `green` / `today` use `Color.onTint`, not white. Today's date is `Color.today`, not red.
- `ThemedList`, `ThemedForm`, `ThemedStack` instead of SwiftUI's own (`SheetRulesTests` checks). Sheets don't inherit the accent, and
  `.tint` on the whole app also colours toolbar buttons and menu pickers: that's why it's `accentColor`, set per stack.

**Speed** (benchmark and numbers: history → "Performance pass", "Performance session")
- An animation's state goes in its own small view, never beside a chart or long list. No endless SwiftUI animations on screens that
  stay open; use Core Animation (`PulseDot`).
- `RootView` / `LogView` don't read the data or `store.pad`; big views get plain values (`SetRowState`, `SetRow` is `Equatable`).
- Use the cached lookups (`dayOf`, `setsOf`, `index`, `prevBest`). A new cache must be cleared in `data.didSet` and call
  `access(keyPath: \.data)` when it answers without reading `data`.
- Today's pagers are windowed and recentre only when scrolling is idle; never mid-scroll. Give pager pages both dimensions.
- No colour changes on `numericText` texts (fade a new text in). `Text(verbatim:)` for numbers in lists. A custom `Layout` must place
  with the proposal it measured with. No lazy stacks inside lazy stacks for small fixed content.

**Motion and look**
- Flourish only in moments (tick, PR, open, finish, something arriving), one-shot, in its own small view, always with a Reduce Motion
  path (`Motion.reduced`). New gradients need a light-mode variant checked on white. Symbol effects don't show in the system toolbar.
- Don't use a spring's default completion for hand-overs (it fires while still moving): `completionCriteria: .removed`.
- Scope press animations with `.animation(_:body:)`, or they also animate the button's position.
- `RestRoom` goes on the List inside the NavigationStack; on the stack it does nothing.
- `.frame(minHeight:)` stretches content (feedback loop when measuring it), and `scrollTo(y:)` already counts the bottom inset.
- A lazy list needs `scrollPosition(id:)` for its start position. Reading `@Environment` outside `body` crashes.

**Removed at his request, don't bring back:** muscle group and equipment on screen (the data stays; `Library.search` uses it), the
"New personal record" pop-up, Can't make it today / Move back a day / Undo move /
Do it today, black sheets in dark mode. He chose to keep the red trash on every Today row and the floating rest pill.

## Known and left as is
- Tapping a week-strip day and the page again before it settles can leave the page on the old day.
- The Exercises tab's title starts small until pulled down. When the exercise list scrolls up for the pad, the exercise name slides under
  the ✓/timer buttons. No auto-scroll when dragging a row near the screen edge.
- Fixed text sizes: at large text sizes numbers grow and labels don't. Offer again only if he raises it.
- One compiler warning (Cloud.swift, `batch.commit` callback) on purpose: offline, a sync must not wait for the server.
- Not verified: videos with a real iCloud Photos library / switching phones.
- Not done: browsing/sharing in the shared exercise database, embedded YouTube player, Google sign-in (only if asked), `#add-CODE` links
  opening β. Ideas, don't push them: β's future (TestFlight, $99/year), the open list in `../CLAUDE.md`.

## How to work on it (what worked so far)
- Build + run: `ios-native/dev/run-sim.sh launch` (or `launch <UDID>` for another simulator). Drive it with the
  iOS Simulator tool (`mcp__Claude_Code_iOS_Simulator__control`).
- **Lukas sometimes uses the main Simulator himself while you work.** If the screen shows something you didn't do, stop
  tapping there and use a second simulator (e.g. iPhone 17 `E641F2E5-E089-4733-A07E-CFB29E612F7F`); shut it down after.
- Don't turn on parallel testing (Simulator clones): one try never started the tests, the next took this Mac to a load of 100+ (2026-12-23).
- Tests: `xcodebuild test -project Training.xcodeproj -scheme Training -destination 'platform=iOS Simulator,name=iPhone 17'`.
  Run them on a simulator **other** than the one you're looking at (a test run can shut that one down).
  If every run fails with "failed to launch … No such process" (no crash report), the default build folder is stale:
  add `-derivedDataPath <scratch folder>` for a fresh build (2026-11-12).
  What each test class covers is in its own comments. `SanitizeTests` must equal app.js; the schedule replays 1,500 recorded steps
  (regenerate with `node ios-native/dev/schedule-fixtures.js`).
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
- Tapping a week-strip day and tapping again before the page settles leaves the page on the old day (known glitch, see "Known and left as is"):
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
  also more reliable with `duration: 0.15`. Tap coordinates are in the "tap space" each result states.
- Right after booting a simulator, input isn't accepted for ~10 s ("input connection is still starting up"): wait, retry.
- Opening the number pad scrolls the set list up: take a screenshot before tapping a tick, or you'll hit a pad key.
- `xcrun simctl ui <UDID> appearance light|dark` switches the theme. A fresh install (`simctl uninstall` then install)
  gives the sample training, handy for tests.
- A view that's being removed with a transition is still redrawn from the store: if its body reads state that just
  became nil it goes blank instead of sliding away (keep a snapshot, as the number pad does).
- `.sheet` is the "slides up from the bottom" Lukas asked for (Apple's own springs and pull-down). Editors use
  `.interactiveDismissDisabled()` and close with ✕ / ✓.
- **Reading the accessibility tree** (`inspect`, `read_screen`) while the exercise screen slides up makes its pager land on page 1.
  Only the tool does this; wait until it has settled.
- Wait ~2 s after launching before the first tap, or it lands on whatever opens first.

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
  use the stale state, see everything as deleted and tombstone the whole account. (The web app does the same since v0.38.)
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
