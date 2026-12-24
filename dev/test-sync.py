# Accounts and sync, against the mock server (see dev/README): switching accounts, a first download that fails or is slow,
# lost local data, changes arriving while something is open, and odd documents from other people. Nothing here may ever
# delete or overwrite what's in an account. Usage: python3 dev/test-sync.py [mock port, default 8767]
import asyncio, sys
from playwright.async_api import async_playwright
PORT = sys.argv[1] if len(sys.argv) > 1 else '8767'
res = []
def ok(name, got, want): res.append(got == want); print(('ok   ' if got == want else 'FAIL ') + name + ('' if got == want else f': got {got}, want {want}'))
# u1's account: three exercises, a workout, a day with a set, pounds and a name
CLOUD = """(() => { const P = 'users/u1/';
  for (const [id, name] of [['e1','Bench press'],['e2','Squat'],['e3','Row']]) __db.set(P+'exercises/'+id, { id, name, track:['weight','reps'], instructions:'', video:'', u: 100 });
  __db.set(P+'workouts/w1', { id:'w1', name:'Full', items:[{ exId:'e1', sets:3 },{ exId:'e2', sets:3 }], u: 100 });
  __db.set(P+'days/2026-01-05', { items:[{ exId:'e1', sets:1, w:'w1' }], workouts:[{ id:'w1', name:'Full' }], u: 100 });
  __db.set(P+'sets/s1', { id:'s1', exId:'e1', date:'2026-01-05', slot:0, weight:80, reps:8, ts:1, w:'w1', u: 100 });
  __db.set(P+'meta/settings', { units:'imperial', theme:'dark', weekStart:0, defaultSets:5, name:'Lukas', u: 100 });
  __db.set(P+'meta/active', { planId:null, u: 100 }); })()"""
ALIVE = "[...__db.entries()].filter(([k, v]) => /^users\\/u1\\/(exercises|workouts|days|sets)/.test(k) && !v.deleted).length"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**({'executable_path': '/usr/bin/google-chrome'} if __import__('os').path.exists('/usr/bin/google-chrome') else {}))
        errs = []
        async def fresh(setup=CLOUD, local=''):
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block'); pg = await ctx.new_page()
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(f'http://localhost:{PORT}/'); await pg.evaluate("sessionStorage.__keep = '1'"); await pg.reload()
            await ready(pg); await pg.evaluate(setup)
            if local: await pg.evaluate(local)
            return pg
        async def sign_in(pg, email='lukas@x.com', wait=700): await pg.evaluate("e => { cloud.fb.signInWithEmailAndPassword(cloud.auth, e, 'secret1'); }", email); await pg.wait_for_timeout(wait)
        async def ready(pg):   # (wait_for_function needs eval, which the app's CSP blocks)
            for _ in range(100):
                try:
                    if await pg.evaluate('cloud.ready'): return
                except Exception: pass   # it's just reloading
                await pg.wait_for_timeout(50)
            raise Exception('sign-in never became ready')
        async def push(pg): await pg.wait_for_timeout(900)
        names = 'data.exercises.map(e => e.name).sort()'

        # 1. You sign out (training kept here), someone else signs in and out with "Remove", you sign in again
        async def part1():
            pg = await fresh(); await sign_in(pg)
            ok('sign in: the account arrives', await pg.evaluate(names), ['Bench press', 'Row', 'Squat'])
            await pg.evaluate('signOutNow(false)'); await pg.wait_for_timeout(200)
            await sign_in(pg, 'other@x.com')
            ok('another account does not see yours', await pg.evaluate(names), [])
            await pg.evaluate("signOutNow(true)"); await pg.wait_for_timeout(300); await ready(pg)
            await sign_in(pg); await push(pg)
            ok('back after someone else: nothing in the account was deleted', await pg.evaluate(ALIVE), 6)
            ok('back after someone else: your training is here', await pg.evaluate(names), ['Bench press', 'Row', 'Squat'])
            await pg.context.close()

        # 2. Switching back and forth: what's stored on the phone is the signed-in person's
        async def part2():
            pg = await fresh(); await sign_in(pg); await pg.evaluate('signOutNow(false)'); await pg.wait_for_timeout(100)
            await sign_in(pg, 'other@x.com'); await pg.evaluate("data.exercises.push({ id:'x', name:'Theirs', track:['weight','reps'], instructions:'', video:'' }); save()"); await push(pg)
            await pg.evaluate('signOutNow(false)'); await pg.wait_for_timeout(100); await sign_in(pg); await pg.reload(); await ready(pg); await push(pg)
            ok('switch back + reload: your own training', await pg.evaluate(names), ['Bench press', 'Row', 'Squat'])
            ok('switch back + reload: the account is untouched', [await pg.evaluate(ALIVE), await pg.evaluate("__db.has('users/u1/exercises/x')")], [6, False])
            await pg.context.close()

        # 3. The first download has no connection: the account's own settings must not be overwritten, and it carries on later
        async def part3():
            pg = await fresh(local="data.exercises.push({ id:'l1', name:'Local', track:['weight','reps'], instructions:'', video:'' }); save(); window.__offline = true")
            await sign_in(pg); await push(pg)
            await pg.evaluate("window.__offline = false; window.dispatchEvent(new Event('online'))"); await push(pg); await push(pg)
            ok('offline first sign-in: account settings kept', await pg.evaluate("[__db.get('users/u1/meta/settings').units, __db.get('users/u1/meta/settings').name, data.settings.units]"), ['imperial', 'Lukas', 'imperial'])
            ok('offline first sign-in: both merged once online', await pg.evaluate(names), ['Bench press', 'Local', 'Row', 'Squat'])
            ok('offline first sign-in: listening once', await pg.evaluate("__ls.filter(l => l.q.path === 'users/u1/sets').length"), 1)
            await pg.context.close()

        # 4. Something saved while the first download is still running
        async def part4():
            pg = await fresh(local='window.__slow = 400'); await sign_in(pg, wait=500)
            await pg.evaluate("data.exercises.push({ id:'l2', name:'Meanwhile', track:['weight','reps'], instructions:'', video:'' }); save()")
            await pg.wait_for_timeout(3500)
            ok('saving during the first download: account settings kept', await pg.evaluate("[__db.get('users/u1/meta/settings').units, data.settings.units]"), ['imperial', 'imperial'])
            ok('saving during the first download: nothing lost', [await pg.evaluate(names), await pg.evaluate("__db.has('users/u1/exercises/l2')")], [['Bench press', 'Meanwhile', 'Row', 'Squat'], True])
            await pg.context.close()

        # 5. The phone's copy is gone or unreadable, but what was last synced is remembered
        async def part5():
            for how, js in [('gone', "localStorage.removeItem('tt.v1')"), ('unreadable', "localStorage.setItem('tt.v1', '{oops')"), ('a month unreadable', "localStorage.setItem('tt.v1s.2026-01', '[oops')")]:
                pg = await fresh(); await sign_in(pg); await pg.evaluate('saveSyncNow()')
                await pg.add_init_script("if (sessionStorage.__break) { " + js + "; delete sessionStorage.__break; }")
                await pg.evaluate("sessionStorage.__break = '1'"); await pg.reload(); await ready(pg); await push(pg); await push(pg)
                ok(f'local copy {how}: the account is untouched', await pg.evaluate(ALIVE), 6)
                ok(f'local copy {how}: it comes back', [await pg.evaluate(names), await pg.evaluate('data.sets.length')], [['Bench press', 'Row', 'Squat'], 1])
                await pg.context.close()

        # 6. Units changed on another device: numbers typed in the old unit are dropped
        async def part6():
            pg = await fresh(); await sign_in(pg)
            await pg.evaluate("state.drafts = { 'e1|2026-01-05|w1': { 1: { w: '100', r: '5' } } }; __put('users/u1/meta/settings', { units:'metric', theme:'dark', weekStart:0, defaultSets:5, name:'Lukas', u: Date.now() })"); await pg.wait_for_timeout(300)
            ok('units changed elsewhere: typed numbers dropped', await pg.evaluate('[data.settings.units, Object.keys(state.drafts).length]'), ['metric', 0])

            # 7. A change that arrives while a sheet is open shows once it closes
            await pg.evaluate("state.tab = 'exercises'; state.views.exercises = 'eList'; render(); openSheet({ type: 'signout' }); __put('users/u1/exercises/e4', { id:'e4', name:'Dip', track:['weight','reps'], instructions:'', video:'', u: Date.now() })"); await pg.wait_for_timeout(400)
            ok('sheet stays while something arrives', await pg.locator('.sheet').count(), 1)
            await pg.evaluate('closeSheet()'); await pg.wait_for_timeout(900)
            ok('it shows after the sheet closes', await pg.locator('#results').get_by_text('Dip').count(), 1)

            # 8. A set you're editing is replaced by the same set from another device: your edit still saves
            await pg.evaluate("state.tab = 'today'; go('log', { selected: '2026-01-05', logExId: 'e1', logG: 'w1' })"); await pg.wait_for_timeout(900)
            await pg.evaluate("padOpen('e1', 0, 'r'); padKey('9'); __put('users/u1/sets/s1', { id:'s1', exId:'e1', date:'2026-01-05', slot:0, weight:80, reps:7, ts:1, w:'w1', u: Date.now() })"); await pg.wait_for_timeout(200)
            await pg.evaluate('padClose()'); await pg.wait_for_timeout(300)
            ok('editing a set that just synced: the edit is kept', await pg.evaluate("setsOf('e1', '2026-01-05').map(s => s.reps)"), [9])
            await pg.evaluate("openSheet({ type: 'note', exId: 'e1' }); __put('users/u1/exercises/e1', { id:'e1', name:'Bench', track:['weight','reps'], instructions:'', video:'', u: Date.now() })"); await pg.wait_for_timeout(200)
            await pg.fill('#nText', 'seat on 4'); await pg.click('#sSave'); await pg.wait_for_timeout(300)
            ok('note on an exercise that just synced', await pg.evaluate("[exById('e1').name, exById('e1').note]"), ['Bench', 'seat on 4'])

            # 9. Deleting the account fails half-way: it says so, and syncing goes on
            await pg.evaluate("window.__failGetDocs = 'links'; openSheet({ type: 'deleteAccount' })"); await pg.fill('#daPass', 'secret1'); await pg.click('#daGo'); await pg.wait_for_timeout(300)
            await pg.click('.asheet [data-ok]'); await pg.wait_for_timeout(1500)
            ok('delete account failed: it says so', (await pg.locator('#daErr').inner_text()) != '', True)
            ok('delete account failed: still syncing', await pg.evaluate("__ls.filter(l => l.q.path === 'users/u1/sets').length"), 1)
            await pg.context.close()

        # 10. Odd things from other people
        async def part10():
            pg = await fresh(); await sign_in(pg)
            await pg.evaluate("__put('links/u1_u2', { members:['u1','u2'], from:'u2', status:'accepted', share:{ u1:true, u2:false }, names:{ u1:'Lukas', u2:'Anna' }, u:1 })")
            await pg.evaluate("""__put('gifts/g"><b id=evil>', { from:'u2', to:'u1', fromName:'Anna', toName:'L', kind:'workout', name:'Odd', payload:{ name:7, items:[null, { ex:{ name:'<i>x' }, sets:'99' }, { ex:5 }] }, status:'pending', u:'soon' });
              __put('gifts/g2', { from:'u2', to:'u1', fromName:'Anna', toName:'L', kind:'plan', name:'Odd plan', payload:{ days:{}, workouts:[null, { items:'x' }] }, status:'pending', u:1 })""")
            await pg.evaluate("state.tab = 'friends'; render()"); await pg.wait_for_timeout(300)
            ok('odd gifts: listed, no markup injected', [await pg.locator('[data-gift]').count(), await pg.locator('#evil').count()], [2, 0])
            for i in (0, 1):
                await pg.locator('[data-gift]').nth(i).click(timeout=2000); await pg.wait_for_timeout(300)
                ok(f'odd gift {i + 1} opens', await pg.locator('#gAdd').count(), 1); await pg.evaluate('closeSheet()'); await pg.wait_for_timeout(700)
            await pg.context.close()
        parts = await asyncio.gather(part1(), part2(), part3(), part4(), part5(), part6(), part10(), return_exceptions=True)
        for r in parts:
            if isinstance(r, Exception): ok('ran to the end', str(r)[:300], '')
        for e in errs: print('PAGE ERROR', e)
        print(f'{sum(res)}/{len(res)} passed'); await b.close(); sys.exit(0 if all(res) and not errs else 1)
asyncio.run(main())
