# Sync against the real Firebase SDK and rules, in Firebase's local emulators (start them first: ios-native/HANDOFF.md → Testing sync).
# Throwaway accounts only. Run it after any change to startSync / claimLocalData / listen / pushChanges. ~40 s.
import asyncio, json, re, sys, os, shutil, subprocess, tempfile, urllib.request
from playwright.async_api import async_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); D=tempfile.mkdtemp()   # a copy of the app pointed at the emulators
for f in os.listdir(R):
    if f in('index.html','app.js','manifest.webmanifest') or f.startswith('firebase-') or f.endswith('.png'): shutil.copy(f'{R}/{f}',D)
a=open(D+'/app.js').read()
assert a.count('initializeFirestore(app, {')==1; a=a.replace('initializeFirestore(app, {',"initializeFirestore(app, { host: '127.0.0.1:8080', ssl: false,")
m=re.search(r"cloud\.auth = fb\.initializeAuth\(.*\n",a); a=a.replace(m.group(0),m.group(0)+"cloud.auth.config.emulator = { url: 'http://127.0.0.1:9099/' };\n")
open(D+'/app.js','w').write(a)
h=open(D+'/index.html').read(); h=h.replace("connect-src ","connect-src http://127.0.0.1:9099 http://127.0.0.1:8080 ",1); open(D+'/index.html','w').write(h)
srv=subprocess.Popen(['python3','-m','http.server','8770'],cwd=D,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
tag=os.urandom(3).hex(); A,B=f'a{tag}@x.com',f'b{tag}@x.com'
def post(u,b,h={}): return json.load(urllib.request.urlopen(urllib.request.Request(u,json.dumps(b).encode(),{'Content-Type':'application/json',**h})))
uids={e:post('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x',{'email':e,'password':'secret1','returnSecureToken':True})['localId'] for e in(A,B)}
def docs(uid,col):
    r=post(f'http://127.0.0.1:8080/v1/projects/workout-tracker-705ae/databases/(default)/documents/users/{uid}:runQuery',{'structuredQuery':{'from':[{'collectionId':col}]}},{'Authorization':'Bearer owner'})
    d=[x['document'] for x in r if 'document' in x]; return len([x for x in d if 'deleted' not in x['fields']]),len([x for x in d if 'deleted' in x['fields']])
res=[]
def ok(n,g,w): res.append(g==w); print(('ok   ' if g==w else 'FAIL ')+n+('' if g==w else f': got {g}, want {w}'))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); c=await b.new_context(service_workers='block'); pg=await c.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        async def ready():
            for _ in range(100):
                try:
                    if await pg.evaluate('cloud.ready'): return
                except Exception: pass
                await pg.wait_for_timeout(100)
        async def st(want='synced'):
            for _ in range(80):
                if await pg.evaluate('cloud.status')==want: break
                await pg.wait_for_timeout(100)
            await pg.wait_for_timeout(900); return await pg.evaluate('cloud.status')
        async def login(e): await pg.evaluate("e=>{cloud.fb.signInWithEmailAndPassword(cloud.auth,e,'secret1')}",e); await pg.wait_for_timeout(300); return await st()
        names='data.exercises.map(e=>e.name).sort()'
        await pg.goto('http://127.0.0.1:8770/'); await ready()
        await pg.evaluate("(()=>{['Bench','Squat'].forEach((n,i)=>data.exercises.push({id:'e'+i,name:n,track:['weight','reps'],instructions:'',video:''})); data.workouts.push({id:'w',name:'Full',items:[{exId:'e0',sets:2},{exId:'e1',sets:2}]}); addWorkout('w',todayKey()); state.drafts['e0|'+todayKey()+'|w']={0:{w:'80',r:'8'}}; toggleSet(todayKey(),0,0); data.settings.units='imperial'; save(); })()")
        ok('first sign-in uploads',[await login(A),docs(uids[A],'exercises'),docs(uids[A],'sets')],['synced',(2,0),(1,0)])
        await pg.evaluate("swapExercise('e1','e1b','w',todayKey()); data.exercises.push({id:'e2',name:'Row',track:['weight','reps'],instructions:'',video:''}); swapExercise('e1','e2','w',todayKey()); save()"); await pg.wait_for_timeout(1500)
        d=post(f'http://127.0.0.1:8080/v1/projects/workout-tracker-705ae/databases/(default)/documents/users/{uids[A]}:runQuery',{'structuredQuery':{'from':[{'collectionId':'days'}]}},{'Authorization':'Bearer owner'})
        ok('swap reaches the account',[i['mapValue']['fields']['exId']['stringValue'] for i in d[0]['document']['fields']['items']['arrayValue']['values']],['e0','e2'])
        await pg.evaluate('signOutNow(false)'); await pg.wait_for_timeout(800)
        ok('someone else signs in: empty',[await login(B),await pg.evaluate(names)],['synced',[]])
        await pg.evaluate("signOutNow(true)"); await pg.wait_for_timeout(1500); await ready()
        ok('back again: training is here',[await login(A),await pg.evaluate(names),await pg.evaluate('[data.sets.length,data.settings.units]')],['synced',['Bench','Row','Squat'],[1,'imperial']])
        ok('nothing deleted in the account',[docs(uids[A],x) for x in('exercises','workouts','days','sets')],[(3,0),(1,0),(1,0),(1,0)])
        await pg.evaluate("saveSyncNow()"); await pg.reload(); await ready(); ok('reload',[await st(),await pg.evaluate(names)],['synced',['Bench','Row','Squat']])
        await pg.evaluate("localStorage.setItem('tt.v1','{oops')"); await pg.reload(); await ready(); await st()
        ok('unreadable local copy: restored, account untouched',[await pg.evaluate(names),docs(uids[A],'exercises'),docs(uids[A],'sets')],[['Bench','Row','Squat'],(3,0),(1,0)])
        # first sign-in without a connection, then online
        c2=await b.new_context(service_workers='block'); p1=pg; pg=await c2.new_page(); pg.on('pageerror',lambda e:errs.append(str(e))); await pg.goto('http://127.0.0.1:8770/'); await ready()
        await pg.route('**://127.0.0.1:8080/**',lambda r:r.abort()); await pg.evaluate("data.exercises.push({id:'loc',name:'Local',track:['weight','reps'],instructions:'',video:''}); save()")
        await pg.evaluate("e=>{cloud.fb.signInWithEmailAndPassword(cloud.auth,e,'secret1')}",A); await pg.wait_for_timeout(13000)
        s1=await pg.evaluate('[cloud.status,!!cloud.sync]'); await pg.unroute('**://127.0.0.1:8080/**')
        for _ in range(250):
            if await pg.evaluate("cloud.status")=='synced': break
            await pg.wait_for_timeout(100)
        await pg.wait_for_timeout(1000)
        ok('first sign-in without a connection waits, then merges',[s1[1],await pg.evaluate(names),await pg.evaluate('data.settings.units'),docs(uids[A],'exercises')],[False,['Bench','Local','Row','Squat'],'imperial',(4,0)])
        ok('the other device gets it live',await p1.evaluate(names),['Bench','Local','Row','Squat'])
        ok('no page errors',errs,[]); print(f'{sum(res)}/{len(res)} passed'); await b.close()
try: asyncio.run(main())
finally: srv.kill(); shutil.rmtree(D,ignore_errors=True)
