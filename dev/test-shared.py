# Rules the web app shares with Training β (ios-native/) must give the same results in both.
# These are β's own test cases (ios-native/TrainingTests/LogicTests.swift: testPersonalRecords, testBeatsLastTime,
# testSetPRs, testSuggestions, PRChipTests; DayGroupsTests and SessionTests since v0.33), run against app.js, plus the
# compatibility rules for days β changed (moved plan workouts), and β's backup fixture (SanitizeTests). Usage: serve the repo on 8765, then python3 dev/test-shared.py [port]
import asyncio, datetime, json, sys
from playwright.async_api import async_playwright

PORT = sys.argv[1] if len(sys.argv) > 1 else '8765'
JS = r"""(() => {
  const out = [];
  const eq = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); out.push([name, g === w, g, w]); };
  const set = (ex, date, slot, w, r) => ({ id: `${ex}-${date}-${slot}`, exId: ex, date, slot, weight: w, reps: r, ts: Date.parse(date) + slot });
  const store = (sets, days = {}) => { data = migrate({ exercises: [{ id: 'a', name: 'A' }], days, sets }); state.drafts = {}; schedCache = null; };

  // testPersonalRecords
  store([set('a', '2026-11-01', 0, 80, 8), set('a', '2026-11-01', 1, 80, 8), set('a', '2026-11-04', 0, 82.5, 8), set('a', '2026-11-04', 1, 80, 6), set('a', '2026-11-07', 0, 80, 8)]);
  eq('PR: first session does not count', prFor('a', '2026-11-01'), null);
  eq('PR: 82.5 x 8', prFor('a', '2026-11-04') && prFor('a', '2026-11-04').set.id, 'a-2026-11-04-0');
  eq('PR: does not beat 82.5 x 8', prFor('a', '2026-11-07'), null);

  // testBeatsLastTime
  const x = (w, r) => ({ weight: w, reps: r });
  eq('beats: more reps, same weight', beatsSet(x(80, 9), x(80, 8)), true);
  eq('beats: heavier, same reps', beatsSet(x(82.5, 8), x(80, 8)), true);
  eq('beats: heavier, more reps', beatsSet(x(82.5, 9), x(80, 8)), true);
  eq('beats: heavier, fewer reps, higher e1RM', beatsSet(x(85, 6), x(80, 8)), true);
  eq('beats: heavier, fewer reps, lower e1RM', beatsSet(x(85, 5), x(80, 8)), false);
  eq('beats: the same', beatsSet(x(80, 8), x(80, 8)), false);
  eq('beats: lighter does not count', beatsSet(x(77.5, 12), x(80, 8)), false);
  eq('beats: heavier, two reps fewer, lower e1RM', beatsSet(x(82.5, 6), x(80, 8)), false);

  // testSetPRs
  store([set('a', '2026-11-01', 0, 100, 5), set('a', '2026-11-01', 1, 80, 8),
         set('a', '2026-11-08', 0, 100, 5), set('a', '2026-11-08', 1, 80, 9), set('a', '2026-11-08', 2, 80, 6)]);
  eq('setPRs: first session', setPRs('a', '2026-11-01', setsOf('a', '2026-11-01')), {});
  let prs = setPRs('a', '2026-11-08', setsOf('a', '2026-11-08'));
  eq('setPRs: only set 2', Object.keys(prs), ['a-2026-11-08-1']);
  eq('setPRs: set 2 chip', prs['a-2026-11-08-1'].chip, '+1 rep');
  eq('setPRs: set 2 not best', prs['a-2026-11-08-1'].best, false);
  data.sets.push(set('a', '2026-11-15', 0, 102.5, 5), set('a', '2026-11-15', 1, 82.5, 9));
  prs = setPRs('a', '2026-11-15', setsOf('a', '2026-11-15'));
  eq('setPRs: best ever', [prs['a-2026-11-15-0'].chip, prs['a-2026-11-15-0'].best, prs['a-2026-11-15-0'].beat.id], ['+2.5 kg', true, 'a-2026-11-08-0']);
  eq('setPRs: set 2 keeps its own chip', [prs['a-2026-11-15-1'].chip, prs['a-2026-11-15-1'].best], ['+2.5 kg', false]);

  // testSuggestions
  store([set('a', '2026-11-01', 0, 80, 8), set('a', '2026-11-01', 1, 80, 7), set('a', '2026-11-01', 2, 77.5, 6), set('a', '2026-11-04', 0, 82.5, 6)],
        { '2026-11-04': { items: [{ exId: 'a', sets: 4 }], workouts: [] } });
  let m = logModel('2026-11-04', 0);
  eq('suggest: rows', [m.n, m.prevK], [4, '2026-11-01']);
  eq('suggest: own set last time wins over the set above', suggest(m, 1), { w: '80', r: '7' });
  eq('suggest: past last time, the set above', suggest(m, 3), { w: '82.5', r: '6' });
  data.sets = data.sets.filter(s => s.date !== '2026-11-04');
  m = logModel('2026-11-04', 0);
  eq('suggest: nothing above, same set last time', suggest(m, 1), { w: '80', r: '7' });
  eq('suggest: past the end, last set last time', suggest(m, 3), { w: '77.5', r: '6' });
  m.drafts[2] = { w: '90', r: '3' };
  eq('suggest: typed wins', suggest(m, 2), { w: '90', r: '3' });

  // testASkippedSetLastTimeKeepsItsPlace
  store([set('a', '2026-11-01', 0, 80, 8), set('a', '2026-11-01', 2, 60, 12)], { '2026-11-04': { items: [{ exId: 'a', sets: 3 }], workouts: [] } });
  eq('skipped set last time: set 3 → set 3', suggest(logModel('2026-11-04', 0), 2), { w: '60', r: '12' });
  const skipNow = [set('a', '2026-11-04', 1, 62.5, 12), set('a', '2026-11-04', 2, 62.5, 12)];
  data.sets.push(...skipNow);
  prs = setPRs('a', '2026-11-04', skipNow);
  eq('skipped set last time: no set 2 to beat', prs['a-2026-11-04-1'], undefined);
  eq('skipped set last time: set 3 beats set 3', prs['a-2026-11-04-2'] && prs['a-2026-11-04-2'].chip, '+2.5 kg');

  // testSummaryOfABodyweightExercise
  const delta = (w, r, w0, r0) => { store([set('a', '2026-11-01', 0, w0, r0), set('a', '2026-11-04', 0, w, r)]); return summary('2026-11-04').exercises[0].delta; };
  eq('bodyweight summary', [delta(0, 12, 0, 10), delta(0, 10, 0, 10), delta(0, 8, 0, 10), delta(10, 5, 0, 10), delta(0, 10, 10, 5)], [20, 0, -20, 100, -100]);

  // PRChipTests
  const c = (w, r) => ({ weight: w, reps: r });
  eq('chip +5 kg', chipText(c(60, 9), c(55, 10)), '+5 kg');
  eq('chip +2.5 kg', chipText(c(62.5, 5), c(60, 5)), '+2.5 kg');
  eq('chip +1 rep', chipText(c(60, 9), c(60, 8)), '+1 rep');
  eq('chip +3 reps', chipText(c(60, 11), c(60, 8)), '+3 reps');
  eq('chip PR', chipText(c(50, 15), c(60, 6)), 'PR');
  data.settings.units = 'imperial';
  eq('chip +11 lb', chipText(c(60, 5), c(55, 5)), '+11 lb');
  data.settings.units = 'metric';

  // β moved a plan workout to a day: that doesn't do the plan early
  const plan = { id: 'p', name: 'P', weeks: 0, days: [{ workoutId: 'wA' }, { workoutId: 'wB' }] };
  data = migrate({ exercises: [{ id: 'a', name: 'A' }], workouts: [{ id: 'wA', name: 'A', items: [] }, { id: 'wB', name: 'B', items: [] }], days: {}, sets: [], plans: [plan] });
  eq('planIndexOf: moved workout', planIndexOf({ workouts: [{ id: 'wB', name: 'B', moved: true }] }, plan), null);
  eq('planIndexOf: workout done early', planIndexOf({ workouts: [{ id: 'wB', name: 'B' }] }, plan), 1);

  // ---- β's DayGroupsTests (TrainingTests/DayGroupsTests.swift); the clock is fixed to 2026-11-11 ----
  let lastToast = '';
  toast = h => { lastToast = h.replace(/<[^>]+>/g, ''); };
  const fresh = d => { data = migrate(Object.assign({ exercises: [], days: {}, sets: [], workouts: [], plans: [] }, d)); state.drafts = {}; state.keptVideos = {}; state.collapsed = new Set();
    schedCache = null; sigMemo = null; pastWalk = null; pausedAt = {}; };
  const K = '2026-11-11', add = (k, n) => dk(addDays(parse(k), n));
  eq('test clock is 2026-11-11', todayKey(), K);
  const gstore = plan => fresh({
    exercises: ['bench', 'squat', 'row', 'curl'].map(id => ({ id, name: id[0].toUpperCase() + id.slice(1) })),
    workouts: [{ id: 'push', name: 'Push', items: [{ exId: 'bench', sets: 3 }, { exId: 'squat', sets: 2 }] },
               { id: 'legs', name: 'Legs', items: [{ exId: 'squat', sets: 4 }] },
               { id: 'pull', name: 'Pull', items: [{ exId: 'row', sets: 3 }] }],
    plans: plan ? [{ id: 'p', name: 'PL', weeks: 0, days: [{ workoutId: 'push' }, { workoutId: null }, { workoutId: 'pull' }, { workoutId: null }] }] : [],
    activePlan: plan ? { planId: 'p', begin: K, start: K } : null });
  const ids = a => a.map(x => x.id), names = a => a.map(x => x.name), exs = k => dayOf(k).items.map(i => i.exId);

  // testOlderDaysAreGroupedSensibly
  gstore();
  eq('groups: one workout, everything is in it', normalized({ items: [{ exId: 'bench', sets: 3 }, { exId: 'curl', sets: 2 }], workouts: [{ id: 'push', name: 'Push' }] }).items.map(i => i.w), ['push', 'push']);
  let nd = normalized({ items: [{ exId: 'curl', sets: 2 }, { exId: 'row', sets: 3 }, { exId: 'bench', sets: 3 }], workouts: [{ id: 'push', name: 'Push' }, { id: 'pull', name: 'Pull' }] });
  eq('groups: in workout order, then Other', nd.items.map(i => i.exId), ['bench', 'row', 'curl']);
  eq('groups: their workouts', nd.items.map(i => i.w), ['push', 'pull', '']);
  eq('groups: stable', normalized(nd), nd);

  // testSameExerciseInTwoWorkoutsHasSeparateSets
  gstore();
  addWorkout('push', K); addWorkout('legs', K); addWorkout('legs', K);
  eq('two workouts: once per day', names(groups(K)), ['Push', 'Legs']);
  eq('two workouts: both squats', exs(K), ['bench', 'squat', 'squat']);
  const legsSquat = dayOf(K).items.findIndex(i => i.w === 'legs');
  state.drafts[`squat|${K}|legs`] = { 0: { w: '100', r: '5' } };
  toggleSet(K, legsSquat, 0);
  eq('two workouts: the set is in Legs', gSets('squat', K, 'legs').length, 1);
  eq('two workouts: not in Push', gSets('squat', K, 'push').length, 0);
  eq('two workouts: history counts the day together', setsOf('squat', K).length, 1);
  eq('two workouts: the set says Legs', data.sets[0] && data.sets[0].w, 'legs');
  eq("two workouts: Legs' own planned sets", logModel(K, legsSquat).n, 4);
  eq('two workouts: sets left', setsLeft(K), 3 + 2 + 3);

  // testOlderSetsBelongToTheFirstGroupWithTheExercise
  gstore();
  addWorkout('push', K); addWorkout('legs', K);
  data.sets.push({ id: 'old', exId: 'squat', date: K, slot: 0, weight: 90, reps: 5, ts: 1 });
  eq('older set: first group with it', ids(gSets('squat', K, 'push')), ['old']);
  eq('older set: not the second', gSets('squat', K, 'legs').length, 0);

  // testLastTimeIsOneWorkoutsSets
  gstore();
  const BEF = '2026-11-04', sq = (id, slot, w, r, g, ts) => ({ id, exId: 'squat', date: BEF, slot, weight: w, reps: r, ts, w: g });
  addWorkout('push', BEF); addWorkout('legs', BEF);
  data.sets = [sq('h0', 0, 100, 5, 'push', 0), sq('h1', 1, 100, 5, 'push', 1), sq('l0', 0, 60, 12, 'legs', 10), sq('l1', 1, 60, 12, 'legs', 11), sq('l2', 2, 60, 12, 'legs', 12)];
  addWorkout('push', K); addWorkout('legs', K); addExercise('squat', K);
  const sqModel = g => logModel(K, dayOf(K).items.findIndex(i => i.exId === 'squat' && i.w === g)), sug = (g, n) => Array.from({ length: n }, (_, i) => suggest(sqModel(g), i).w);
  eq('last time: Legs suggests what Legs did', sug('legs', 3), ['60', '60', '60']);
  eq('last time: Push suggests what Push did', sug('push', 2), ['100', '100']);
  eq("last time: neither, the day's first workout with it", sug('', 2), ['100', '100']);
  eq('last time: the line', sqModel('legs').prevSets.map(s => s.id), ['l0', 'l1', 'l2']);
  const n1 = { id: 'n', exId: 'squat', date: K, slot: 1, weight: 62.5, reps: 12, ts: 100, w: 'legs' };
  data.sets.push(n1);
  const np1 = setPRs('squat', K, [n1]).n;
  eq('last time: beats the same set of the same workout', np1 && [np1.chip, np1.beat.id], ['+2.5 kg', 'l1']);

  // testSingleExercisesGoInOtherAtTheBottom
  gstore();
  addExercise('curl', K); addExercise('curl', K); addWorkout('pull', K);
  eq('Other exercises at the bottom', names(groups(K)), ['Pull', 'Other exercises']);
  eq('Other exercises: once', exs(K), ['row', 'curl']);
  gstore(); addExercise('curl', K);
  eq('Other alone is "Exercises"', names(groups(K)), ['Exercises']);

  // testRemovingTheLastExerciseOfAWorkoutRemovesTheWorkout
  gstore();
  addWorkout('legs', K); addWorkout('pull', K);
  removeExercise('squat', 'legs', K);
  eq('remove: the workout goes with its last exercise', ids(dayOf(K).workouts), ['pull']);
  eq('remove: day label', dayLabel(K), 'Pull');

  // testMovingAWorkoutTakesItsExercisesAlong
  gstore();
  addWorkout('push', K); addWorkout('pull', K);
  const FRI = '2026-11-13';
  moveGroup('pull', K, FRI);
  eq('move: off its day', ids(groups(K)), ['push']);
  eq('move: on the new day', names(groups(FRI)), ['Pull']);
  eq('move: its exercises', exs(FRI), ['row']);
  moveGroup('push', K, FRI);
  eq('move: next to what is there', names(groups(FRI)), ['Pull', 'Push']);
  eq('move: an emptied unplanned day goes', data.days[K], undefined);
  eq('move: toast', lastToast, 'Push moved to Fri 13 Nov');

  // testOnlyAWorkoutWithNothingLoggedMoves
  gstore();
  addWorkout('pull', K);
  state.drafts[`row|${K}|pull`] = { 0: { w: '60', r: '8' } };
  toggleSet(K, 0, 0);
  eq('move: not once something is logged', canMove(K, 'pull'), false);
  moveGroup('pull', K, '2026-11-12');
  eq('move: stays', ids(groups(K)), ['pull']);

  // testMovingAPlanWorkoutMovesOnlyThatWorkout
  gstore(true);
  const wo = k => { const pd = planDayFor(k); return pd && pd.workout ? pd.workout.id : null; };
  const before = Array.from({ length: 12 }, (_, i) => wo(add(K, i)));
  eq('plan: Push, rest, Pull, rest, Push', [before[0], before[2], before[4]], ['push', 'pull', 'push']);
  moveGroup('push', K, '2026-11-12');
  eq('plan move: today empty', dayOf(K).items.length, 0);
  eq('plan move: label', dayLabel(K), 'Push moved to Thu 12 Nov · PL, day 1 of 4');
  eq('plan move: on tomorrow', names(groups('2026-11-12')), ['Push']);
  eq('plan move: marked moved', dayOf('2026-11-12').workouts[0] && dayOf('2026-11-12').workouts[0].moved, true);
  eq('plan move: days +2…+11 stay', Array.from({ length: 10 }, (_, i) => wo(add(K, i + 2))), before.slice(2));
  purgeStalePlanDays();
  eq('plan move: kept by purge', names(groups('2026-11-12')), ['Push']);
  moveGroup('push', '2026-11-12', '2026-11-13');
  eq('plan move: joins a planned day', names(groups('2026-11-13')), ['Pull', 'Push']);
  eq('plan move: the day it left goes', data.days['2026-11-12'], undefined);
  eq('plan move: days +4…+11 stay', Array.from({ length: 8 }, (_, i) => wo(add(K, i + 4))), before.slice(4));
  moveGroup('push', '2026-11-13', K);
  eq('plan move: back on its own day', names(groups(K)), ['Push']);
  eq('plan move: not moved there', dayOf(K).workouts[0].moved, undefined);
  eq('plan move: no away', data.days[K] && data.days[K].away, undefined);
  eq('plan move: label back', dayLabel(K), 'Push · PL, day 1 of 4');
  eq('plan move: the rest as before', Array.from({ length: 11 }, (_, i) => i + 1).filter(i => i !== 3).map(i => wo(add(K, i))),
    Array.from({ length: 11 }, (_, i) => i + 1).filter(i => i !== 3).map(i => before[i]));

  // testEmptyingAPlannedDaySkipsItWithoutMovingTheRest
  gstore(true);
  removeExercise('bench', 'push', K); removeExercise('squat', 'push', K);
  eq('emptied planned day: label', dayLabel(K), 'Rest day · PL, day 1 of 4');
  eq('emptied planned day: Pull stays', wo('2026-11-13'), 'pull');
  eq('emptied planned day: Push next round', wo('2026-11-15'), 'push');

  // ---- β's SessionTests (TrainingTests/SessionTests.swift) ----
  const sstore = () => fresh({ exercises: [{ id: 'a', name: 'Bench press' }, { id: 'b', name: 'Row' }], days: { [K]: { items: [{ exId: 'a', sets: 2 }, { exId: 'b', sets: 2 }], workouts: [] } } });

  // testPauseDoesNotCount
  sstore();
  tapTimer(K, OTHER);
  eq('pause: started', [isRunning(K, OTHER), isPaused(K, OTHER)], [true, false]);
  const now = Date.now();
  setSession(K, OTHER, { start: now - 600000 });
  pausedAt[K + '|' + OTHER] = now - 240000;
  eq('pause: paused', isPaused(K, OTHER), true);
  eq('pause: 6 minutes, frozen', elapsed(K, OTHER), 360000);
  eq('pause: Finish counts up to the pause', clock(K, OTHER), now - 240000);
  tapTimer(K, OTHER);
  eq('pause: carried on', isPaused(K, OTHER), false);
  eq('pause: still running', sessionOf(K, OTHER).end, undefined);
  eq('pause: still 6 minutes (the start moved later)', elapsed(K, OTHER), 360000);
  tapTimer(K, OTHER);
  eq('pause: paused again', isPaused(K, OTHER), true);

  // testTimerNeverEndsTheWorkout
  sstore();
  for (let i = 0; i < 5; i++) tapTimer(K, OTHER);
  eq('timer never ends the workout', dayOf(K).session && dayOf(K).session.end, undefined);

  // testEachWorkoutFinishesOnItsOwn
  fresh({ exercises: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
          workouts: [{ id: 'up', name: 'Upper', items: [{ exId: 'a', sets: 1 }] }, { id: 'lo', name: 'Lower', items: [{ exId: 'b', sets: 1 }] }] });
  addWorkout('up', K); addWorkout('lo', K);
  state.drafts[`a|${K}|up`] = { 0: { w: '50', r: '5' } };
  toggleSet(K, 0, 0);
  eq("per workout: Upper's first set starts Upper only", [isRunning(K, 'up'), sessionOf(K, 'lo')], [true, null]);
  eq('per workout: Finish for Upper only', [canFinish(K, 'up'), canFinish(K, 'lo')], [true, false]);
  eq('per workout: unticked', [untickedSets(K, 'up').length, untickedSets(K, 'lo').length], [0, 1]);
  const st0 = sessionOf(K, 'up').start;
  setSession(K, 'up', { start: st0, end: st0 + 1800000 });
  eq('per workout: Upper finished', isFinished(K, 'up'), true);
  eq('per workout: the day spans it', dayOf(K).session, { start: st0, end: st0 + 1800000 });
  state.drafts[`b|${K}|lo`] = { 0: { w: '100', r: '5' } };
  toggleSet(K, 1, 0);
  eq('per workout: Lower runs, Upper stays finished', [isRunning(K, 'lo'), isFinished(K, 'up')], [true, true]);
  eq('per workout: the day is in progress', dayOf(K).session.end, undefined);
  eq('per workout: the day starts with Upper', dayOf(K).session.start, st0);
  eq('per workout: whole day', [isRunning(K), isFinished(K)], [true, false]);
  const sumUp = summary(K, 'up');
  eq('per workout: summary', [sumUp.sets, sumUp.title, sumUp.durationMs], [1, 'Upper', 1800000]);

  // testOlderDaysTimerAndANewWorkout
  fresh({ exercises: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], workouts: [{ id: 'lo', name: 'Lower', items: [{ exId: 'b', sets: 1 }] }],
          days: { [K]: { items: [{ exId: 'a', sets: 1 }], workouts: [{ id: 'up', name: 'Upper' }], session: { start: 1000, end: 5000 } } },
          sets: [{ id: 's', exId: 'a', date: K, slot: 0, weight: 50, reps: 5, ts: 2000 }] });
  eq('older day: its timer is Upper\'s', isFinished(K, 'up'), true);
  addWorkout('lo', K);
  eq('older day: a new workout starts fresh', [sessionOf(K, 'lo'), isFinished(K, 'up')], [null, true]);
  startTimer(K, 'lo');
  eq('older day: Lower runs, Upper finished', [isRunning(K, 'lo'), isFinished(K, 'up')], [true, true]);
  eq('older day: Upper keeps its timer', data.days[K].sessions && data.days[K].sessions.up, { start: 1000, end: 5000 });

  // testSummary
  sstore();
  const ps = (ex, date, slot, w, r, ts) => ({ id: `${ex}${date}${slot}`, exId: ex, date, slot, weight: w, reps: r, ts });
  const PAST = add(K, -3);
  data.sets = [ps('a', PAST, 0, 80, 8, 1), ps('b', PAST, 0, 60, 10, 2), ps('a', K, 0, 85, 8, 10), ps('a', K, 1, 80, 8, 11), ps('b', K, 0, 57.5, 10, 12)];
  data.days[K].session = { start: 0, end: 52 * 60000 };
  data.days[K].workouts = [{ id: 'w', name: 'Upper' }];
  data.days[K].items = data.days[K].items.map(i => ({ exId: i.exId, sets: i.sets, w: 'w' }));
  const sum = summary(K);
  eq('summary: title, sets, volume, duration', [sum.title, sum.sets, sum.volumeKg, sum.durationMs], ['Upper', 3, 85 * 8 + 80 * 8 + 57.5 * 10, 52 * 60000]);
  eq('summary: exercises', sum.exercises.map(x => x.id), ['a', 'b']);
  eq('summary: best set', sum.exercises[0].best.weight, 85);
  eq('summary: deltas (+6.25 % → 6, −4.17 % → 4)', [sum.exercises[0].delta, sum.exercises[1].delta], [6, -4]);
  eq('summary: PRs', [ids(sum.prs), sum.prs[0].set.weight, sum.prs[0].best != null, sum.prs[0].ups.length], [['a'], 85, true, 0]);

  // β's extras survive: `w`, `moved`, `away`, `sessions` and `v` round-trip through what this app stores
  fresh({ exercises: [{ id: 'a', name: 'A' }], days: { [K]: { items: [{ exId: 'a', sets: 1, w: '' }], workouts: [], sessions: { '': { start: 1 } }, session: { start: 1 } } },
          sets: [{ id: 'v1', exId: 'a', date: K, slot: 0, weight: 50, reps: 5, ts: 3, w: '', v: ['local:x'] }] });
  toggleSet(K, 0, 0); toggleSet(K, 0, 0);
  // testDatabaseSearch (ExercisesTests, v0.36)
  const found = q => libSearch(q).map(x => x.name);
  eq('search: nothing typed = everything', found(' '), libAll().map(x => x.name));
  eq('search: no letters or digits', [found('!'), found('zzz')], [[], []]);
  for (const [k, n] of MUSCLES) eq('search: ' + n, LIB_BUILTIN.filter(x => x.muscle === k && !found(n).includes(x.name)), []);
  for (const [k, n] of EQUIP) eq('search: ' + n, LIB_BUILTIN.filter(x => x.equip === k && !found(n).includes(x.name)), []);
  eq('search: names first', [found('chest').slice(0, 2), found('chest').includes('Bench press')], [['Chest-supported dumbbell row', 'Machine chest press'], true]);
  eq('search: several words', found('glutes machine').sort(), ['Glute kickback machine', 'Hip abduction', 'Machine hip thrust']);
  eq('search: short text only looks at names', found('ba').every(n => normName(n).includes('ba')), true);
  eq('videos: untick + tick again keeps them', data.sets[0] && data.sets[0].v, ['local:x']);
  {
  // DayGroupsTests: adding into a workout, swapping, deleting a workout (β 2026-12-11, web v0.38)
  const wstore = plan => fresh({ exercises: ['bench', 'squat', 'curl', 'row'].map(id => ({ id, name: id })),
    workouts: [{ id: 'push', name: 'Push', items: [{ exId: 'bench', sets: 3 }, { exId: 'squat', sets: 2 }] }, { id: 'legs', name: 'Legs', items: [{ exId: 'squat', sets: 4 }] }, { id: 'pull', name: 'Pull', items: [{ exId: 'row', sets: 3 }] }],
    days: {}, sets: [], ...(plan ? { plans: [{ id: 'pl', name: 'PL', weeks: 0, days: [{ workoutId: 'push' }, { workoutId: null }, { workoutId: 'pull' }, { workoutId: null }] }], activePlan: { planId: 'pl', begin: K, start: K } } : {}) });
  const exs = () => dayOf(K).items.map(i => i.exId), gn = () => groups(K).map(g => g.name);
  wstore(true); addExercise('curl', K, 'push');
  eq('add into a workout', [gn(), exs(), dayOf(K).items[2].sets], [['Push'], ['bench', 'squat', 'curl'], data.settings.defaultSets]);
  addExercise('curl', K); eq('add from Today: Other exercises', gn(), ['Push', 'Other exercises']);
  addExercise('row', K, 'legs'); eq('add to a workout that is not on the day', dayOf(K).items.filter(i => i.exId === 'row').map(i => i.w), ['']);
  eq('add: still the plan\'s day', dayLabel(K), 'Push · PL, day 1 of 4');
  wstore(); addWorkout('push', K); swapExercise('bench', 'row', 'push', K);
  eq('swap: same place, sets and workout', dayOf(K).items.map(i => [i.exId, i.sets, i.w]), [['row', 3, 'push'], ['squat', 2, 'push']]);
  eq('swap: the saved workout stays', woById('push').items.map(i => i.exId), ['bench', 'squat']);
  swapExercise('row', 'squat', 'push', K); eq('swap: not for one already in the workout', exs(), ['row', 'squat']);
  state.drafts['squat|' + K + '|push'] = { 0: { w: '100', r: '5' } }; toggleSet(K, 1, 0);
  eq('swap: not once a set is logged', [canSwap('squat', 'push', K), swapExercise('squat', 'curl', 'push', K), exs()], [false, false, ['row', 'squat']]);
  wstore(true); swapExercise('bench', 'curl', 'push', K);
  eq('swap on a planned day keeps the plan', [exs(), dayLabel(K), planDayFor(add(K, 2)).workout.id], [['curl', 'squat'], 'Push · PL, day 1 of 4', 'pull']);
  wstore(); addWorkout('push', K); addWorkout('legs', K); addExercise('curl', K);
  state.drafts['squat|' + K + '|legs'] = { 0: { w: '100', r: '5' } }; toggleSet(K, dayOf(K).items.findIndex(i => i.w === 'legs'), 0);
  state.drafts['squat|' + K + '|push'] = { 0: { w: '60', r: '8' } }; toggleSet(K, dayOf(K).items.findIndex(i => i.exId === 'squat' && i.w === 'push'), 0);
  removeGroup('legs', K);
  eq('delete workout: its sets go, the rest stays', [gn(), setsOf('squat', K).map(s => s.weight), Object.keys(sessions(K))], [['Push', 'Other exercises'], [60], ['push']]);
  removeGroup('', K); eq('delete Other exercises', gn(), ['Push']);
  wstore(true); removeGroup('push', K);
  eq('delete a planned workout: the day is skipped', [dayLabel(K), planDayFor(add(K, 2)).workout.id, planDayFor(add(K, 4)).workout.id], ['Rest day · PL, day 1 of 4', 'pull', 'push']);
  }
  return out;
})()"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page()
        # β's tests run on 2026-11-11 (noon, so time zones don't matter)
        await pg.clock.set_fixed_time(datetime.datetime(2026, 11, 11, 12, 0))
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(f'http://localhost:{PORT}/'); await pg.wait_for_timeout(500)
        res = await pg.evaluate(JS)
        # Backups: the web app's cleaning must give what β's SanitizeTests expect (the same fixture), and β's extras
        # (w, v, moved, away, sessions) must survive an export + import (v0.35.1)
        fx = __file__.rsplit('/', 2)[0] + '/ios-native/TrainingTests/Fixtures/'
        res += await pg.evaluate('''([messy, want]) => {
          const out = [], eq = (n, g, w) => { g = JSON.stringify(g); w = JSON.stringify(w); out.push([n, g === w, g, w]); };
          eq('backup: messy fixture cleans like β expects', cleanBackup(JSON.parse(messy)), JSON.parse(want));
          const d = { exercises: [{ id: 'a', name: 'A' }], workouts: [], plans: [], settings: {},
            days: { '2026-11-10': { items: [{ exId: 'a', sets: 2, w: 'w1' }], workouts: [{ id: 'w1', name: 'Push', moved: true }], session: { start: 1, end: 3 },
                                    sessions: { w1: { start: 1, end: 3 } } },
                    '2026-11-12': { items: [], workouts: [], plan: { id: 'p', index: 0 }, pinned: true, away: '2026-11-10' } },
            sets: [{ id: 's', exId: 'a', date: '2026-11-10', slot: 0, weight: 50, reps: 5, ts: 2, w: 'w1', v: ['ABC-1/L0/001'] }] };
          const back = cleanBackup(JSON.parse(JSON.stringify(migrate(JSON.parse(JSON.stringify(d))))));
          eq('backup: set keeps w and v', [back.sets[0].w, back.sets[0].v], ['w1', ['ABC-1/L0/001']]);
          eq('backup: day keeps item w, moved, sessions', [back.days['2026-11-10'].items[0].w, back.days['2026-11-10'].workouts[0].moved, back.days['2026-11-10'].sessions], ['w1', true, { w1: { start: 1, end: 3 } }]);
          eq('backup: day keeps away', back.days['2026-11-12'].away, '2026-11-10');
          // The pink theme (v0.37, β's testAccentInSettings): kept in a backup, junk dropped, blue writes nothing
          const accent = a => cleanBackup(migrate({ exercises: [], days: {}, sets: [], settings: a === undefined ? {} : { accent: a } })).settings;
          eq('accent: pink survives a backup', accent('pink').accent, 'pink');
          eq('accent: junk is dropped', ['accent' in accent('<b>'), 'accent' in accent(7), 'accent' in accent()], [false, false, false]);
          COLS.meta.set({ settings: { units: 'metric', theme: 'dark', weekStart: 1, defaultSets: 3, name: 'A', accent: 'pink' } });
          applyTheme();
          eq('accent: comes in through sync', [data.settings.accent, document.documentElement.dataset.accent], ['pink', 'pink']);
          COLS.meta.set({ settings: { units: 'metric', theme: 'dark', weekStart: 1, defaultSets: 3, name: 'A' } });
          applyTheme();
          eq('accent: back to blue through sync', ['accent' in data.settings, document.documentElement.dataset.accent || null], [false, null]);
          return out;
        }''', [open(fx + 'messy-backup.json').read(), open(fx + 'messy-backup.cleaned-by-app-js.json').read()])
        bad = [r for r in res if not r[1]]
        for name, ok, got, want in res:
            if not ok: print(f'FAIL {name}: got {got}, want {want}')
        for e in errs: print('PAGE ERROR', e)
        print(f'{len(res) - len(bad)}/{len(res)} passed')
        await b.close()
        sys.exit(1 if bad or errs else 0)

asyncio.run(main())
