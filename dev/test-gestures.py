"""Finger gestures with simulated touches: pull down to close a screen and a sheet, swipe between exercises and days.

    python3 dev/test-gestures.py [port]
"""
import asyncio, sys
from playwright.async_api import async_playwright
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
SEED = open(__file__.rsplit('/', 1)[0] + '/screenshots.py').read().split('SEED = """', 1)[1].split('"""', 1)[0]

async def drag(cdp, x0, y0, x1, y1, steps=12, hold=0):
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y0}]})
    for i in range(1, steps + 1):
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 + (x1 - x0) * i / steps, 'y': y0 + (y1 - y0) * i / steps}]})
        await asyncio.sleep(0.016)
    await asyncio.sleep(hold)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**({'executable_path': '/usr/bin/google-chrome'} if __import__('os').path.exists('/usr/bin/google-chrome') else {}))
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, service_workers='block')
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(f'http://localhost:{PORT}/'); await pg.wait_for_timeout(400)
        await pg.evaluate(SEED); await pg.wait_for_timeout(300)
        cdp = await ctx.new_cdp_session(pg)
        W = pg.wait_for_timeout
        # 1. pull down on an exercise page closes it
        await pg.evaluate("state.tab='today'; go('log',{logExId:'bp'})"); await W(700)
        await drag(cdp, 200, 300, 200, 650); await W(700)
        print('pull down log ->', await pg.evaluate("state.views.today"), '| leftover snapshot:', await pg.evaluate("!!document.querySelector('body > .ghost')"))
        # 2. a short pull springs back
        await pg.evaluate("go('log',{logExId:'bp'})"); await W(700)
        await drag(cdp, 200, 300, 200, 350, steps=20, hold=0.2); await W(800)   # slow, then held: not a flick
        print('short pull stays ->', await pg.evaluate("state.views.today"), '| leftover snapshot:', await pg.evaluate("!!document.querySelector('body > .ghost')"))
        # 3. swipe left to the next exercise
        await drag(cdp, 330, 190, 40, 195, steps=10); await W(800)   # on the title (a swipe that starts on a set field is ignored)
        print('swipe to next exercise ->', await pg.evaluate("state.logExId"))
        await drag(cdp, 40, 190, 330, 195, steps=10); await W(800)
        print('swipe back ->', await pg.evaluate("state.logExId"))
        # 4. pull down a sheet closes it
        await pg.evaluate("go('day'); openSheet({type:'duration', k: todayKey(), g: dayOf(todayKey()).items[0].w})"); await W(700)
        box = await pg.evaluate("(()=>{const r=document.querySelector('#sheet .sheet').getBoundingClientRect(); return [r.left+r.width/2, r.top+30]})()")
        await drag(cdp, box[0], box[1], box[0], box[1] + 400); await W(700)
        print('pull down sheet ->', await pg.evaluate("state.sheet && state.sheet.type"))
        # 5. swipe the day
        before = await pg.evaluate("state.selected")
        await drag(cdp, 330, 500, 40, 505, steps=10); await W(800)
        print('swipe day ->', before, '→', await pg.evaluate("state.selected"))
        # 6. scrolling on a main tab still scrolls
        await pg.evaluate("state.tab='settings'; go('settings')"); await W(400)
        await drag(cdp, 200, 700, 200, 300, steps=10); await W(500)
        print('settings scrolled:', await pg.evaluate("window.scrollY") > 0)
        # 7. sheet screens (v0.34): the calendar opens on its month, Today scrolls back, dragging the top bar closes it when scrolled
        LAYERS = "[...behind.children].map(x => x.classList.contains('b-sheet') ? 'sheet' : 'root').join(',') + ' / ' + behind.className"
        await pg.evaluate("state.tab='today'; state.selected=todayKey(); state.weekStart=startOfWeek(new Date()); go('day')"); await W(400)
        await pg.click('#calBtn', timeout=5000); await W(900)
        month = "[...document.querySelectorAll('.mgrid')].find(m => m.getBoundingClientRect().bottom > 120).dataset.m"
        print('calendar opens on:', await pg.evaluate(month), '| tab bar hidden:', await pg.evaluate("getComputedStyle($('dock')).opacity") == '0', '| behind:', await pg.evaluate(LAYERS))
        await pg.evaluate("window.scrollTo(0, 0)"); await W(200); await pg.click('#calToday', timeout=5000); await W(1200)
        print('Today scrolls to:', await pg.evaluate(month))
        await drag(cdp, 200, 45, 200, 450); await W(900)
        print('drag top bar while scrolled ->', await pg.evaluate("state.views.today"), '| behind:', await pg.evaluate(LAYERS), '| tab bar back:', await pg.evaluate("getComputedStyle($('dock')).opacity") == '1')
        # 8. a sheet on a sheet: History over the exercise screen; a short pull stays, a long one goes back to the exercise screen
        await pg.evaluate("go('log',{logExId:'bp'})"); await W(800); await pg.evaluate("go('history',{logExId:'bp'})"); await W(800)
        print('history over log, behind:', await pg.evaluate(LAYERS))
        await drag(cdp, 200, 300, 200, 350, steps=20, hold=0.2); await W(900)
        print('short pull stays ->', await pg.evaluate("state.views.today"), '| behind:', await pg.evaluate(LAYERS), '| hidden:', await pg.evaluate("[...behind.children].filter(x => x.style.visibility).length"))
        await drag(cdp, 200, 300, 200, 650); await W(900)
        print('pull history ->', await pg.evaluate("state.views.today"), '| behind:', await pg.evaluate(LAYERS), '| tab bar hidden:', await pg.evaluate("getComputedStyle($('dock')).opacity") == '0')
        # 9. (v0.35) the calendar slides up with its month at the top (no earlier months above the sliding sheet); the earlier
        #    months are added above once it has settled, and what's on screen stays put
        await pg.evaluate("go('day')"); await W(900)
        await pg.click('#calBtn', timeout=5000); await W(120)
        mid = await pg.evaluate("[document.querySelector('.mgrid').dataset.m, scrollY]")
        await W(1100)
        print('calendar while sliding: first month', mid[0], 'scrollY', mid[1], '| settled: first', await pg.evaluate("document.querySelector('.mgrid').dataset.m"),
              '| on screen', await pg.evaluate(month), '| scrollY>0', await pg.evaluate("scrollY > 0"))
        await pg.evaluate("go('day')"); await W(900)
        # 10. (v0.35) a swipe down on the number pad moves only the pad: past 70 px it closes; a short one springs back; the page stays
        await pg.evaluate("go('log',{logExId:'bp'})"); await W(800)
        await pg.evaluate("document.querySelector('#pager .setrow[data-i=\"2\"] .w').dispatchEvent(new PointerEvent('pointerdown', {bubbles:true}))"); await W(600)
        y0 = await pg.evaluate("[scrollY, state.views.today]")
        box = await pg.evaluate("(r => [r.left + r.width/2, r.top + 20])(document.getElementById('numpad').getBoundingClientRect())")
        await drag(cdp, box[0], box[1], box[0], box[1] + 30, steps=10, hold=0.3); await W(700)
        print('pad short swipe: open', await pg.evaluate("!!np"), '| back in place', await pg.evaluate("getComputedStyle(document.getElementById('numpad')).transform") in ('none', 'matrix(1, 0, 0, 1, 0, 0)'))
        await drag(cdp, box[0], box[1], box[0], box[1] + 140); await W(700)
        y1 = await pg.evaluate("[scrollY, state.views.today]")
        print('pad swipe down: closed', await pg.evaluate("!np"), '| page moved:', y0 != y1, y0, y1, '| leftover snapshot:', await pg.evaluate("!!document.querySelector('body > .ghost')"))
        # 11. (v0.35) History → that day's exercise screen on top; pulling it down comes back to History as it was
        await pg.evaluate("go('history',{logExId:'bp', histBack:'log'})"); await W(800)
        await pg.evaluate("document.querySelectorAll('#hlist [data-hk]')[1].click()"); await W(900)
        print('history card ->', await pg.evaluate("[state.views.today, state.selected !== todayKey(), state.logExId, document.querySelector('#app .eyebrow').textContent]"), '| behind:', await pg.evaluate(LAYERS))
        await drag(cdp, 200, 300, 200, 650); await W(900)
        print('pull day screen ->', await pg.evaluate("[state.views.today, state.selected === todayKey(), state.logExId, state.dlog]"), '| behind:', await pg.evaluate(LAYERS))
        print('errors', errs)
        await b.close()
asyncio.run(main())
