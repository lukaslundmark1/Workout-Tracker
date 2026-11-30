"""Plan scheduling and Move (v0.33, like Training β), driven through the screens.

    serve the repo on 8765, then python3 dev/test-schedule.py      (screenshots go to shots/ in the current folder)

Prints each step; the expected result is in brackets. Moving a workout moves only that workout: every other planned day
stays on its date. Also: two workouts on one day, fold, Finish per workout, the pausable timer.
"""
import asyncio
from playwright.async_api import async_playwright
SETUP = """([beginOff, startIdx]) => { localStorage.clear(); data = migrate({exercises:[],days:{},sets:[]});
  ['a','b'].forEach(id=>data.exercises.push({id,name:id,track:['weight','reps'],instructions:'',video:''}));
  data.workouts.push({id:'wu',name:'Upper',items:[{exId:'a',sets:2}]},{id:'wl',name:'Lower',items:[{exId:'b',sets:2}]});
  data.plans.push({id:'p1',name:'UL R UL RR',weeks:0,days:[{workoutId:'wu'},{workoutId:'wl'},{workoutId:null},{workoutId:'wu'},{workoutId:'wl'},{workoutId:null},{workoutId:null}]});
  const b=dk(addDays(new Date(),beginOff)); data.activePlan={planId:'p1',begin:b,start:dk(addDays(parse(b),-startIdx))};
  state.selected=todayKey(); state.weekStart=startOfWeek(new Date()); state.collapsed=new Set(); pausedAt={}; save(); go('day'); }"""
SCHED = "(a)=>{ const from=(a&&a[0])||0, n=(a&&a[1])||8; schedCache=null; return Array.from({length:n},(_,i)=>{const k=dk(addDays(new Date(),from+i)); const d=dayOf(k); const nm=d.items.length?d.workouts.map(w=>w.name[0]).join('+')||'custom':'R'; return parse(k).toLocaleDateString('en-GB',{weekday:'short'})+':'+nm}).join(' ') }"
TRAIN = "([off, wid, idx]) => { const k=dk(addDays(new Date(),off)); const w=woById(wid); data.days[k]={items:w.items.map(i=>({...i})),workouts:[{id:w.id,name:w.name}],plan:{id:'p1',index:idx}}; data.sets.push({id:uid(),exId:w.items[0].exId,date:k,slot:0,weight:50,reps:5,ts:Date.now()}); save(); render(); }"
D = "(n => dk(addDays(new Date(), n)))"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**({'executable_path': '/usr/bin/google-chrome'} if __import__('os').path.exists('/usr/bin/google-chrome') else {}))
        pg = await b.new_page(viewport={'width':390,'height':844}, device_scale_factor=2)
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        W=lambda t=300: pg.wait_for_timeout(t)
        await pg.goto('http://localhost:8765/'); await W()
        setup = lambda *a: pg.evaluate(SETUP, list(a)); sched = lambda *a: pg.evaluate(SCHED, list(a)); train = lambda *a: pg.evaluate(TRAIN, list(a))
        sub = lambda: pg.locator('#dayPager .day-sub').first.inner_text()
        heads = lambda: pg.locator('#dayPager .wg-name').all_inner_texts()
        async def move(g, n):
            await pg.click(f'#dayPager [data-move="{g}"]'); await W(700)
            await pg.click(f'#sheet [data-mk="{await pg.evaluate(D + f"({n})")}"]'); await W(500)
        # The plan began yesterday with Upper trained: today Lower, then rest, Upper, Lower, rest, rest
        await setup(-1, 0); await train(-1, 'wu', 0)
        base = await sched(0, 9)
        print('T1 base            :', base)
        print('   today           :', await heads(), '| Move:', await pg.locator('#dayPager .wg-move').count(), '[Lower, 1]')
        await pg.click('#dayPager [data-move="wl"]'); await W(700)
        print('   sheet           :', await pg.locator('#sheet .sheet-head b').inner_text(), '|', await pg.locator('#sheet .mv-hint').inner_text(),
              '| months:', await pg.locator('#sheet .mgrid').count(), '[Move Lower, 8]')
        await pg.screenshot(path='shots/move-sheet-light.png')
        await pg.evaluate("closeSheet()"); await W(600)
        await move('wl', 1)
        print('T2 Lower → tomorrow:', await sched(0, 9), '[only today and tomorrow change]')
        print('   today says      :', await sub(), '| toast:', await pg.locator('#toast').inner_text())
        await pg.evaluate(f"state.selected={D}(1); render()"); await W()
        await move('wl', 2)
        print('T3 → planned day   :', await sched(0, 9), '| heads there:', await pg.evaluate(f"groups({D}(2)).map(g=>g.name)"), '[Upper, Lower]')
        await pg.evaluate(f"state.selected={D}(2); render()"); await W()
        await move('wl', 0)
        print('T4 back on its day :', await sched(0, 9), '| same as T1:', await sched(0, 9) == base)
        await pg.evaluate("state.selected=todayKey(); render()"); await W()
        print('   today says      :', await sub())
        # T5 missed: began previous Monday (-8), trained Upper that Monday only
        await setup(-8, 0); await train(-8, 'wu', 0)
        print('T5 missed wk       :', await sched(0, 7), '(Lower has waited since then)')
        # T6 emptying today's planned workout skips it; nothing else moves
        await setup(-1, 0); await train(-1, 'wu', 0)
        before = await sched(1, 8)
        await pg.click('#dayPager [data-trash="b"]'); await W(600)
        print('T6 emptied today   :', await sub(), '| rest unchanged:', await sched(1, 8) == before)
        # T7 two workouts on a day: add Upper to today (Lower is planned), tick a set in Upper
        await setup(-1, 0); await train(-1, 'wu', 0)
        await pg.click('#addEx'); await W(700); await pg.click('[data-w="wu"]'); await W(700)
        print('T7 two workouts    :', await heads(), '| Move:', await pg.locator('#dayPager .wg-move').count(), '| Finish:', await pg.locator('#dayPager .wg-finish').all_inner_texts())
        await pg.click('#dayPager [data-ex="a"]'); await W(800)
        print('   eyebrow         :', await pg.locator('#pager .eyebrow').inner_text(), '[Exercise 2 of 2 · Upper]')
        await pg.click('#pager .setrow[data-i="0"] .w'); await pg.keyboard.type('60'); await pg.keyboard.press('Enter'); await pg.keyboard.type('8'); await pg.keyboard.press('Enter')
        await pg.click('#pager .setrow[data-i="0"] .check'); await W(500)
        print('   timer           :', await pg.locator('#timer').get_attribute('aria-label'), '| set w:', await pg.evaluate("data.sets.filter(s=>s.date===todayKey()).map(s=>s.w)"))
        await pg.click('#timer'); await W(300)
        print('   tap → paused    :', await pg.locator('#timer').get_attribute('class'))
        t1 = await pg.locator('#timerText').inner_text(); await W(1300); t2 = await pg.locator('#timerText').inner_text()
        print('   frozen          :', t1 == t2, t1, t2)
        await pg.click('#timer'); await W(300)
        print('   tap → carries on:', await pg.locator('#timer').get_attribute('class'), '| still open:', await pg.evaluate("isRunning(todayKey(),'wu')"))
        await pg.click('#back'); await W(800)
        print('   Move after a set:', await pg.locator('#dayPager [data-move]').evaluate_all("a=>a.map(b=>b.dataset.move)"), '[wl only]')
        print('   day             :', await sub())
        await pg.screenshot(path='shots/two-workouts-light.png')
        await pg.click('#dayPager [data-fold="wu"]'); await W(700)
        print('   folded Upper    :', await pg.locator('#dayPager .wgroup.folded .wg-line.shut').inner_text())
        await pg.screenshot(path='shots/folded-light.png')
        await pg.click('#dayPager [data-fold="wu"]'); await W(700)
        await pg.click('#dayPager [data-finish="wu"]'); await W(700)
        print('   finish sheet    :', await pg.locator('#sheet .sheet-head b').inner_text())
        await pg.click('#sSave'); await W(900)
        print('   → summary       :', await pg.evaluate("state.views.today"), await pg.locator('.sum-hero .day-sub').inner_text())
        await pg.click('#sumDone'); await W(800)
        print('   Upper           :', await pg.locator('#dayPager .wgroup[data-wg="wu"] .wg-line.open').inner_text(), '|', await pg.locator('#dayPager .wg-sum').count(), 'summary button | Lower still offers Finish:',
              await pg.locator('#dayPager .wgroup[data-wg="wl"] .wg-finish').count())
        print('   day             :', await sub())
        # dark
        await pg.evaluate("data.settings.theme='dark'; applyTheme(); render()"); await W(500)
        await pg.screenshot(path='shots/two-workouts-dark.png')
        await pg.click('#dayPager [data-move="wl"]'); await W(800)
        await pg.screenshot(path='shots/move-sheet-dark.png')
        print('errors', errs)
        await b.close()
asyncio.run(main())
