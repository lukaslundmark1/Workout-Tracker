"""Random plan changes in two versions of the app, comparing the schedule after every step.

    python3 dev/fuzz-schedule.py OLD_PORT NEW_PORT [steps]

Moves workouts back the old way (all three choices), undoes moves, does workouts early, ticks and removes sets on random
days (today, past, future), and checks both versions agree on the schedule, Up next and the day labels each time.
"""
import asyncio, sys
from playwright.async_api import async_playwright

OLD, NEW = int(sys.argv[1]), int(sys.argv[2])
STEPS = int(sys.argv[3]) if len(sys.argv) > 3 else 300
SEED = open(__file__.rsplit('/', 1)[0] + '/screenshots.py').read().split('SEED = """', 1)[1].split('"""', 1)[0]
RNG = "(()=>{ let x = 777; window.R = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648); let n = 0; crypto.randomUUID = () => 'id' + (n++); })()"
# The old ways of moving plan days ("Move back a day", "Undo move", "Do it today", "Do X today", "Undo"), as the plain data
# changes v0.32 made. They're written out here (not called in the app) because v0.33 replaced them with Move, and days moved
# this way must still give the same schedules in every version.
FNS = """(() => {
  const tk = () => todayKey();
  window.F = {
    moveBack(k, absorb) { data.days[k] = { items: [], workouts: [], rest: true }; if (absorb) data.days[k].absorb = absorb; save(); },
    unrest(k) { const d = data.days[k]; if (d && d.rest && !d.items.length && !hasSets(k)) delete data.days[k]; save(); },
    todayIsFree() { return !hasSets(tk()) && !dayOf(tk()).session && !dayOf(tk()).items.length; },
    pinToday() {
      const nx = upNext(); if (!nx || nx.k === tk()) return;
      data.days[tk()] = { items: nx.workout.items.filter(i => exById(i.exId)).map(i => ({ exId: i.exId, sets: i.sets })),
        workouts: [{ id: nx.workout.id, name: nx.workout.name }], plan: { id: planSchedule().plan.id, index: nx.index }, pinned: true };
      save();
    },
    unpin(k) { const d = data.days[k]; if (d && d.pinned && !hasSets(k) && !d.session) delete data.days[k]; save(); },
    canDoToday(k) {
      const d = dayOf(k);
      if (k === tk() || !d.items.length || hasSets(k) || d.session) return false;
      const pd = planDayFor(k);
      if (pd && pd.workout && !(data.days[k] && !data.days[k].plan)) { const nx = upNext(); return k > tk() && F.todayIsFree() && !!nx && nx.k === k; }
      return true;
    },
    doToday(k) {
      const pd = planDayFor(k);
      if (pd && pd.workout && !(data.days[k] && !data.days[k].plan)) return F.pinToday();
      const src = dayOf(k), d = ensureDay(tk());
      src.items.forEach(it => { if (!d.items.some(i => i.exId === it.exId)) d.items.push({ exId: it.exId, sets: it.sets }); });
      src.workouts.forEach(w => { if (!d.workouts.some(x => x.id === w.id)) d.workouts.push({ id: w.id, name: w.name }); });
      delete d.rest;
      if (k > tk()) delete data.days[k];
      if (d.session && d.session.end) { d.session = { start: d.session.start }; delete d.sessions; }
      save();
    },
  };
})()"""
STEP = """(() => {
  const D = n => dk(addDays(new Date(), n)), pick = a => a[Math.floor(R() * a.length)];
  const op = Math.floor(R() * 7), n = Math.floor(R() * 16) - 5, k = D(n);
  if (op === 0) { const pd = planDayFor(k); if (pd && pd.workout && n >= 0 && !data.sets.some(s => s.date === k)) F.moveBack(k, pick([undefined, 'next', 'round'])); }
  else if (op === 1) F.unrest(k);
  else if (op === 2) { if (F.canDoToday(k)) F.doToday(k); }
  else if (op === 3) { const d = dayOf(k); if (d.items.length && n <= 0) { const it = pick(d.items); ensureDay(k); data.sets.push({ id: uid(), exId: it.exId, date: k, slot: setsOf(it.exId, k).length, weight: 50, reps: 5, ts: Date.now() }); save(); } }
  else if (op === 4) { data.sets = data.sets.filter(s => s.date !== k); save(); }
  else if (op === 5) { if (F.todayIsFree()) F.pinToday(); }
  else { F.unpin(k); }
  state.tab = 'today'; state.views.today = 'day'; render();
  return op + ':' + n;
})()"""
CHECK = """JSON.stringify([planSchedule().map, upNext() && upNext().k, Array.from({length: 30}, (_, i) => { const k = dk(addDays(new Date(), i - 10)); const pd = planDayFor(k); return k + (pd ? pd.index : '-') + dayOf(k).items.length; })])"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**({'executable_path': '/usr/bin/google-chrome'} if __import__('os').path.exists('/usr/bin/google-chrome') else {}))
        pages = []
        for port in (OLD, NEW):
            ctx = await b.new_context(service_workers='block', reduced_motion='reduce')
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e, errs=errs: errs.append(str(e)))
            await pg.goto(f'http://localhost:{port}/'); await pg.wait_for_timeout(300)
            await pg.evaluate(RNG); await pg.evaluate(SEED); await pg.evaluate(FNS); await pg.evaluate("toast=()=>{}")
            pages.append((pg, errs))
        bad = 0
        for i in range(STEPS):
            ops = [await pg.evaluate(STEP) for pg, _ in pages]
            res = [await pg.evaluate(CHECK) for pg, _ in pages]
            if res[0] != res[1]:
                bad += 1
                print(f'step {i} op {ops}: DIFFERENT');
                if bad > 3: break
        for (pg, errs), port in zip(pages, (OLD, NEW)):
            if errs: print(port, 'errors:', errs[:3])
        print(f'{STEPS} random steps: ' + ('schedules always the same' if not bad else f'{bad} differences'))
        await b.close()

asyncio.run(main())
