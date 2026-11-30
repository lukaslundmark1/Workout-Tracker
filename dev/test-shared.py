# Rules the web app shares with Training β (ios-native/) must give the same results in both.
# These are β's own test cases (ios-native/TrainingTests/LogicTests.swift: testPersonalRecords, testBeatsLastTime,
# testSetPRs, testSuggestions, PRChipTests), run against app.js, plus the v0.31 compatibility rules for days β changed
# (moved plan workouts, per-workout timers). Usage: serve the repo on 8765, then python3 dev/test-shared.py [port]
import asyncio, json, sys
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

  // Per-workout timers (β's `sessions`) follow the web app's single timer
  let d = { items: [], workouts: [], session: { start: 1000 }, sessions: { g1: { start: 1000, end: 2000 }, g2: { start: 3000 } } };
  setSession(d, { start: 1000, end: 5000 });
  eq('sessions: finish ends the running one', d.sessions, { g1: { start: 1000, end: 2000 }, g2: { start: 3000, end: 5000 } });
  setSession(d, { start: 1000 });
  eq('sessions: resume carries on the last one', d.sessions, { g1: { start: 1000, end: 2000 }, g2: { start: 3000 } });
  setSession(d, { start: 1000, end: 5000 });
  setSession(d, { start: 500, end: 6000 });
  eq('sessions: new duration moves first start and last end', d.sessions, { g1: { start: 500, end: 2000 }, g2: { start: 3000, end: 6000 } });
  d = { items: [], workouts: [], session: { start: 1000 }, sessions: { g1: { start: 1000 } } };
  setSession(d, { start: 1000, end: 4000 });
  eq('sessions: one workout = the day', d.sessions, { g1: { start: 1000, end: 4000 } });
  setSession(d, null);
  eq('sessions: cleared', [d.session, d.sessions], [undefined, undefined]);
  d = { items: [], workouts: [] };
  setSession(d, { start: 1 });
  eq('sessions: a day without them stays without', d.sessions, undefined);
  return out;
})()"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(f'http://localhost:{PORT}/'); await pg.wait_for_timeout(500)
        res = await pg.evaluate(JS)
        bad = [r for r in res if not r[1]]
        for name, ok, got, want in res:
            if not ok: print(f'FAIL {name}: got {got}, want {want}')
        for e in errs: print('PAGE ERROR', e)
        print(f'{len(res) - len(bad)}/{len(res)} passed')
        await b.close()
        sys.exit(1 if bad or errs else 0)

asyncio.run(main())
