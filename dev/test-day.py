# Today and the exercise screen through the screens (v0.38): Swap, adding into a workout, Delete workout, dragging rows,
# quick deletes, "Delete" going back to a trash can, and Settings → Import. Usage: serve the repo, python3 dev/test-day.py [port]
import asyncio, json, sys
from playwright.async_api import async_playwright
PORT = sys.argv[1] if len(sys.argv) > 1 else '8765'
SEED = """(()=>{ localStorage.clear(); data = migrate({exercises:[],days:{},sets:[]});
  [['bp','Bench press'],['row','Barbell row'],['sq','Squat'],['cu','Cable curl'],['dip','Dip']].forEach(([id,name])=>data.exercises.push({id,name,track:['weight','reps'],instructions:'',video:''}));
  data.workouts.push({id:'wu',name:'Upper',items:[{exId:'bp',sets:3},{exId:'row',sets:2},{exId:'cu',sets:2}]},{id:'wl',name:'Lower',items:[{exId:'sq',sets:3}]});
  addWorkout('wu', todayKey()); addWorkout('wl', todayKey()); save(); state.tab='today'; state.selected=todayKey(); go('day'); })()"""
res = []
def ok(name, got, want): res.append(got == want); print(('ok   ' if got == want else 'FAIL ') + name + ('' if got == want else f': got {got}, want {want}'))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**({'executable_path': '/usr/bin/google-chrome'} if __import__('os').path.exists('/usr/bin/google-chrome') else {}))
        errs = []
        async def fresh():
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, service_workers='block'); pg = await ctx.new_page()
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(f'http://localhost:{PORT}/'); await pg.wait_for_timeout(300); await pg.evaluate(SEED); await pg.wait_for_timeout(800)
            return pg
        ITEMS = "dayOf(todayKey()).items.map(i => i.exId + '/' + i.w)"
        async def swap_add():
            pg = await fresh(); W = pg.wait_for_timeout
            await pg.click('[data-ex=row]'); await W(900)
            await pg.click('#swapBtn'); await W(600)
            ok('swap sheet: labels', await pg.locator('#sres .cell:disabled').all_inner_texts(), ['Barbell row\nCurrent', 'Bench press\nIn workout', 'Cable curl\nIn workout'])
            await pg.click('#sres [data-id=dip]'); await W(700)
            ok('swap: in place, page stays', [await pg.evaluate(ITEMS), await pg.locator('#pager .large-title').first.inner_text(), await pg.locator('.sheet').count()], [['bp/wu', 'dip/wu', 'cu/wu', 'sq/wl'], 'Dip', 0])
            # New exercise from Swap; Cancel goes back to the swap sheet
            await pg.click('#swapBtn'); await W(500); await pg.fill('#sq', 'Ring row'); await pg.click('[data-new]'); await W(400)
            await pg.click('#sCancel'); await W(300)
            ok('cancel a new exercise: back on the swap sheet', [await pg.locator('.sheet-head b').inner_text(), await pg.input_value('#sq')], ['Swap exercise', 'Ring row'])
            await pg.click('[data-new]'); await W(300); await pg.click('#sSave'); await W(700)
            ok('swap for a new exercise', [await pg.locator('#pager .large-title').first.inner_text(), await pg.locator('.sheet').count()], ['Ring row', 0])
            # From the database
            await pg.click('#swapBtn'); await W(400); await pg.click('[data-browse]'); await W(300); await pg.fill('#sq', 'face pull'); await pg.click('#sres [data-lib]'); await W(700)
            ok('swap from the database', await pg.locator('#pager .large-title').first.inner_text(), 'Face pull')
            await pg.evaluate("padOpen(state.logExId, 0, 'w'); padKey('5'); padKey('next'); padKey('8')"); await pg.locator('#pager .check').first.click(); await W(400)
            ok('no swap once a set is logged', await pg.locator('#swapBtn').is_disabled(), True)
            # Add on the last page goes into that page's workout
            await pg.evaluate("padClose(); goPage(todayKey(), 3)"); await W(500)
            await pg.click('#addMore'); await W(500); await pg.click('#sres [data-id=dip]'); await W(900)
            ok('add on the last page: into its workout, and there', [(await pg.evaluate(ITEMS))[-2:], await pg.locator('#pager .large-title').first.inner_text()], [['sq/wl', 'dip/wl'], 'Dip'])
            await pg.context.close()
        async def deleting():
            pg = await fresh(); W = pg.wait_for_timeout
            await pg.click('[data-gdel=wl]'); await W(600)
            ok('delete a workout with nothing logged: one tap', await pg.locator('.wgroup').count(), 1)
            await pg.evaluate("data.sets.push({id:'x',exId:'bp',date:todayKey(),slot:0,weight:50,reps:5,ts:1,w:'wu'}); save(); render()")
            await pg.click('[data-gdel=wu]'); await W(200)
            ok('with sets logged it asks', [await pg.locator('[data-gdel=wu]').inner_text(), await pg.evaluate('data.sets.length')], ['Delete', 1])
            await W(3600)
            ok('after 3 seconds it is a trash can again', [await pg.locator('.wg-del.confirm').count(), await pg.evaluate('state.pending')], [0, None])
            # three rows deleted quickly one after another
            await pg.evaluate("data.sets = []; save(); render()")
            for ex in ('bp', 'row'): await pg.locator(f'[data-trash={ex}]').click(); await W(60)
            await W(600)
            ok('quick deletes: every tap counts', await pg.evaluate(ITEMS), ['cu/wu'])
            await pg.locator('[data-trash=cu]').click(); await W(600)
            ok('the last one empties the day', [await pg.evaluate(ITEMS), await pg.locator('.day-empty').count()], [[], 1])
            # editors: the row you tapped goes, also when two go quickly
            await pg.evaluate("state.tab='workouts'; state.views.workouts='wList'; go('wEdit',{draft:{id:'wu',name:'Upper',items:woById('wu').items.map(i=>({...i}))}})"); await W(900)
            await pg.evaluate("document.querySelectorAll('[data-rm]')[0].click()"); await W(60); await pg.evaluate("document.querySelectorAll('[data-rm]')[1].click()"); await W(600)
            ok('editor: two quick removals', await pg.evaluate('state.draft.items.map(i => i.exId)'), ['cu'])
            await pg.context.close()
        async def dragging():
            pg = await fresh(); W = pg.wait_for_timeout
            async def drag(ex, dy):
                g = await pg.locator(f'[data-row={ex}] .grip').bounding_box(); x, y = g['x'] + 20, g['y'] + 26
                await pg.mouse.move(x, y); await pg.mouse.down()
                for i in range(1, 11): await pg.mouse.move(x, y + dy * i / 10); await W(16)
                r = await pg.locator(f'[data-row={ex}]').bounding_box(); await pg.mouse.up(); return r['y'] - g['y']
            await drag('bp', 400); await W(500)   # far past the end: stops at the last place of its workout
            ok('drag to the end', await pg.evaluate(ITEMS), ['row/wu', 'cu/wu', 'bp/wu', 'sq/wl'])
            await drag('bp', -70); await W(500)
            ok('drag up one', await pg.evaluate(ITEMS), ['row/wu', 'bp/wu', 'cu/wu', 'sq/wl'])
            await drag('row', 20); await W(500)
            ok('a small drag goes back', [await pg.evaluate(ITEMS), await pg.locator('.dragging').count(), await pg.evaluate('dragLive')], [['row/wu', 'bp/wu', 'cu/wu', 'sq/wl'], 0, False])
            await pg.context.close()
        async def importing():
            pg = await fresh(); W = pg.wait_for_timeout
            bk = json.dumps({'exercises': [{'id': 'z', 'name': 'Zercher'}], 'sets': [], 'days': {}, 'workouts': [], 'plans': [], 'settings': {'weekStart': 0}}).encode()
            await pg.evaluate("startRest('bp'); state.tab='settings'; render()"); await W(200)
            f = lambda c: {'name': 'b.json', 'mimeType': 'application/json', 'buffer': c}
            await pg.set_input_files('#importFile', f(b'{"no":1}')); await W(200)
            ok('import: not a backup', await pg.locator('#setErr').inner_text(), "That file isn't a Training backup.")
            await pg.set_input_files('#importFile', f(bk)); await W(500)
            ok('import asks first', [await pg.locator('.as-head').inner_text(), await pg.evaluate('data.exercises.length')], ['Replace everything with this backup?\n1 exercise, 0 sets and 0 workouts.', 5])
            await pg.click('[data-ok]'); await W(500)
            ok('import replaces', await pg.evaluate("[data.exercises.map(e => e.name), rest, state.weekStart.getDay()]"), [['Zercher'], None, 0])
            await pg.context.close()
        for r in await asyncio.gather(swap_add(), deleting(), dragging(), importing(), return_exceptions=True):
            if isinstance(r, Exception): ok('ran to the end', str(r)[:400], '')
        for e in errs: print('PAGE ERROR', e)
        print(f'{sum(res)}/{len(res)} passed'); await b.close(); sys.exit(0 if all(res) and not errs else 1)
asyncio.run(main())
