/* ================= Storage =================
   tt.v1 holds everything except the logged sets; those are kept per month (tt.v1s.YYYY-MM) and listed in setMonths,
   so saving after ticking a set rewrites this month only, not years of history.
   Older saves (all sets inside tt.v1) still load; the next save splits them up. */
const KEY = 'tt.v1', SKEY = 'tt.v1s.';
const savedMonths = new Map();   // month → what was last written for it (to skip months that didn't change)
const monthSig = g => { const v = new Array(g.length * 3); g.forEach((x, i) => { v[i * 3] = x.weight; v[i * 3 + 1] = x.reps; v[i * 3 + 2] = x.slot; }); return { refs: g, v }; };
const monthSame = (m, g) => {
  const o = savedMonths.get(m);
  if (!o || o.refs.length !== g.length) return false;
  for (let i = 0; i < g.length; i++) { const x = g[i]; if (o.refs[i] !== x || o.v[i * 3] !== x.weight || o.v[i * 3 + 1] !== x.reps || o.v[i * 3 + 2] !== x.slot) return false; }
  return true;
};
let loadedWhole = true;   // false: this device's copy was missing or partly unreadable (then what was last synced says nothing about it, see startSync)
function load() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  if (d && Array.isArray(d.setMonths)) {
    const sets = [];
    for (const m of d.setMonths) {
      // A month that can't be read doesn't take the others with it
      try { const g = JSON.parse(localStorage.getItem(SKEY + m)); if (!Array.isArray(g)) throw 0; savedMonths.set(m, monthSig(g)); for (const x of g) sets.push(x); }
      catch (e) { loadedWhole = false; }
    }
    d.sets = sets;
  }
  if (d) delete d.setMonths;
  if (!d || !d.exercises || !d.sets) { d = { exercises: [], days: {}, sets: [] }; loadedWhole = false; }
  return migrate(d);
}
function migrate(d) {
  d.workouts = d.workouts || [];
  d.exercises.forEach(e => {
    e.track = e.track || ['weight', 'reps'];
    e.instructions = e.instructions || '';
    e.video = e.video || '';
  });
  for (const k in d.days) {
    const day = d.days[k];
    if (day.exercises && !day.items) { day.items = day.exercises.map(exId => ({ exId, sets: null })); delete day.exercises; }
    day.items = day.items || [];
    day.workouts = day.workouts || [];
  }
  // v3: every set gets a slot (its row number within that day)
  const groups = {};
  d.sets.forEach(s => { if (s.slot === undefined) (groups[s.exId + '|' + s.date] = groups[s.exId + '|' + s.date] || []).push(s); });
  Object.values(groups).forEach(g => {
    const taken = new Set(d.sets.filter(s => s.slot !== undefined && s.exId === g[0].exId && s.date === g[0].date).map(s => s.slot));
    let i = 0;
    g.sort((a, b) => a.ts - b.ts).forEach(s => { while (taken.has(i)) i++; s.slot = i++; });
  });
  d.plans = d.plans || [];
  if (d.activePlan === undefined) d.activePlan = null;
  d.settings = Object.assign({ units: 'metric', theme: 'system', weekStart: 1, defaultSets: 3, name: '' }, d.settings || {});
  d.version = 3;
  return d;
}
let data = load();
let saveError = '';
function saveLocal() {
  schedCache = null; sigMemo = null;
  try {
    const groups = new Map();
    for (const x of data.sets) { const m = String(x.date).slice(0, 7); let g = groups.get(m); if (!g) groups.set(m, g = []); g.push(x); }
    // Order matters if something fails part-way: the months first, then the list that points to them, then old months go
    for (const [m, g] of groups) if (!monthSame(m, g)) { localStorage.setItem(SKEY + m, JSON.stringify(g)); savedMonths.set(m, monthSig(g)); }
    const rest = Object.assign({}, data, { sets: [], setMonths: [...groups.keys()].sort() });
    localStorage.setItem(KEY, JSON.stringify(rest));
    for (const m of [...savedMonths.keys()]) if (!groups.has(m)) { localStorage.removeItem(SKEY + m); savedMonths.delete(m); }
    saveError = '';
  } catch (e) { savedMonths.clear(); saveError = "Couldn't save on this device."; }
}
function save() { saveLocal(); if (typeof scheduleSync === 'function') scheduleSync(); }
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

/* ================= Dates ================= */
const pad = n => String(n).padStart(2, '0');
const dk = d => { const m = d.getMonth() + 1, n = d.getDate(); return d.getFullYear() + (m < 10 ? '-0' : '-') + m + (n < 10 ? '-0' : '-') + n; };
const parse = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfWeek = d => addDays(d, -((d.getDay() - data.settings.weekStart + 7) % 7)); // Monday or Sunday, per Settings
const todayKey = () => dk(new Date());
const wd = () => data.settings.weekStart === 0 ? ['S', 'M', 'T', 'W', 'T', 'F', 'S'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
// Date text: formatters are made once and each day's text is remembered (formatting dates is slow, and lists repeat them)
const dateFmt = (opts, post = s => s) => {
  const f = new Intl.DateTimeFormat('en-GB', opts), memo = new Map();
  return k => { let s = memo.get(k); if (s === undefined) { s = post(f.format(parse(k))); if (memo.size > 3000) memo.clear(); memo.set(k, s); } return s; };
};
const fmtLong = dateFmt({ weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = dateFmt({ weekday: 'short', day: 'numeric', month: 'short' });
const fmtTiny = dateFmt({ day: 'numeric', month: 'short' });
const fmtDayYear = dateFmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }, s => s.replace(',', ''));
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString('en-GB', { month: 'long' }));
const monthName = d => MONTHS[d.getMonth()];

/* ================= Helpers ================= */
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtW = w => String(Math.round(w * 100) / 100);
const exById = id => data.exercises.find(e => e.id === id);
const woById = id => data.workouts.find(w => w.id === id);
// A day as shown: its stored copy, or what the plan has for it, or nothing; every exercise in a group (see normalized)
const dayOf = k => normalized(data.days[k] || virtualDay(k) || { items: [], workouts: [] });
/* Index of logged sets: by exercise, by day and by exercise+day, so screens don't scan every set ever logged.
   Works for any list of sets (yours, or a friend's cached copy). Sets inside are the real objects, sorted by slot.
   Sets are only ever added with push, removed by making a new list, or have their weight/reps edited in place
   (the index holds the same objects, so those edits show up as they are). So: same list + same length = still valid,
   same list + longer = the new sets at the end are slotted in. */
const IX = new WeakMap();
const bySlot = (a, b) => a.slot - b.slot || a.ts - b.ts;
const byDateSlot = (p, q) => (p.date < q.date ? -1 : p.date > q.date ? 1 : bySlot(p, q));
function insertSorted(a, v, cmp) { let i = a.length; while (i > 0 && cmp(a[i - 1], v) > 0) i--; a.splice(i, 0, v); }
function ix(src = data.sets) {
  let x = IX.get(src);
  if (x && x.n === src.length) return x;
  if (x && x.n < src.length && src.length - x.n < 50) {
    for (let i = x.n; i < src.length; i++) {
      const s = src[i], ek = s.exId + '|' + s.date;
      let a = x.byExDate.get(ek); if (!a) x.byExDate.set(ek, a = []); insertSorted(a, s, bySlot);
      a = x.byEx.get(s.exId); if (!a) x.byEx.set(s.exId, a = []); insertSorted(a, s, byDateSlot);
      a = x.byDate.get(s.date); if (!a) x.byDate.set(s.date, a = []); a.push(s);
      a = x.exDates.get(s.exId); if (!a) x.exDates.set(s.exId, a = []); if (!a.includes(s.date)) insertSorted(a, s.date, (p, q) => (p < q ? -1 : p > q ? 1 : 0));
    }
    x.n = src.length;
    return x;
  }
  x = { n: src.length, byExDate: new Map(), byEx: new Map(), byDate: new Map(), exDates: new Map() };
  for (const s of src) {
    const ek = s.exId + '|' + s.date;
    let a = x.byExDate.get(ek); if (!a) x.byExDate.set(ek, a = []); a.push(s);
    a = x.byEx.get(s.exId); if (!a) x.byEx.set(s.exId, a = []); a.push(s);
    a = x.byDate.get(s.date); if (!a) x.byDate.set(s.date, a = []); a.push(s);
  }
  for (const a of x.byExDate.values()) a.sort(bySlot);
  for (const [id, a] of x.byEx) {
    a.sort(byDateSlot);
    const ds = []; for (const s of a) if (ds[ds.length - 1] !== s.date) ds.push(s.date);
    x.exDates.set(id, ds);   // the days that exercise was done, oldest first
  }
  IX.set(src, x);
  return x;
}
const NONE = Object.freeze([]);
const setsOf = (exId, k, src) => ix(src).byExDate.get(exId + '|' + k) || NONE;   // sorted by slot; don't modify
const setsOn = (k, src) => ix(src).byDate.get(k) || NONE;
const hasSets = (k, src) => ix(src).byDate.has(k);
const exSets = (exId, src) => ix(src).byEx.get(exId) || NONE;        // oldest day first
const exDates = (exId, src) => ix(src).exDates.get(exId) || NONE;
// The last day before k that exercise was done
function prevDateOf(exId, k, src) {
  const ds = exDates(exId, src);
  let lo = 0, hi = ds.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (ds[m] < k) lo = m + 1; else hi = m; }
  return lo ? ds[lo - 1] : undefined;
}
const loggedDays = () => ix().byDate;   // has(k) works like the Set it used to be
// Filled dot = trained that day; ring = a planned workout day still to come
const dotCls = (k, logged) => logged.has(k) ? 'on' : (k >= todayKey() && dayOf(k).items.length) ? 'plan' : '';
const byName = (a, b) => a.name.localeCompare(b.name);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const $ = id => document.getElementById(id);
function ytId(url) {
  const m = String(url).match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/);
  return m ? m[1] : null;
}
/* Units: weights are always stored in kg; shown and typed in the unit chosen in Settings */
const LB = 2.20462262;
const isImp = () => data.settings.units === 'imperial';
const U = () => isImp() ? 'lb' : 'kg';
const toU = kg => isImp() ? kg * LB : kg;
const fromU = v => isImp() ? v / LB : v;
const W = kg => isImp() ? String(Math.round(kg * LB * 10) / 10) : fmtW(kg);
const parseW = v => { const n = parseFloat(String(v).replace(',', '.')); return n >= 0 ? n : NaN; };
const parseR = v => { const n = parseInt(v, 10); return n > 0 ? n : NaN; };

/* Estimated 1RM — Wathan (1994). Among the most accurate equations for sets of
   roughly 10 reps or fewer (LeSuer et al. 1997 recommended it for squat and bench). */
const e1rm = s => s.reps <= 1 ? s.weight : (100 * s.weight) / (48.8 + 53.8 * Math.exp(-0.075 * s.reps));

const TRACK_A = [{ v: 'weight', label: 'Weight' }];
const TRACK_B = [{ v: 'reps', label: 'Reps' }];

/* ================= Icons (SF Symbols-style) ================= */
const svg = (p, s = 22, sw = 1.8) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICON_BACK = svg('<path d="M15 5l-7 7 7 7"/>', 22, 2.4);
const ICON_CHEV = svg('<path d="M9 6l6 6-6 6"/>', 14, 2.6);
const ICON_CHEV_DOWN = svg('<path d="M6 9.5l6 6 6-6"/>', 16, 3);
const ICON_CAL_S = svg('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>', 16, 2.2);
const ICON_FOLD = svg('<path d="M6 9l6 6 6-6"/>', 14, 3);
const ICON_PAUSE = '<svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="1.5" width="3" height="9" rx="1" fill="currentColor"/><rect x="7" y="1.5" width="3" height="9" rx="1" fill="currentColor"/></svg>';
const ICON_SEARCH = svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>', 17, 2.2);
const ICON_CHECK = svg('<path d="M6 12.5l4 4 8-9"/>', 18, 3);
// Today's tab: a page showing today's date, like the iPhone Calendar app icon (so it doesn't look like the calendar button)
const iconToday = () => svg(`<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="M3.5 8.5h17"/><text x="12" y="17.6" text-anchor="middle" font-size="9.5" font-weight="700" fill="currentColor" stroke="none" style="font-family:var(--rounded)">${new Date().getDate()}</text>`, 26, 1.7);
// Tab bar: filled like β's SF Symbols (person.2.fill, dumbbell.fill, list.bullet, gearshape.fill; Today keeps its date page)
const tabIcon = p => `<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${p}</svg>`;
const ICON_FRIENDS = tabIcon('<circle cx="16.7" cy="8.3" r="3"/><path d="M15.1 13.3a6.6 6.6 0 0 1 1.6-.2c3.1 0 5.5 2.1 5.5 5.1 0 .6-.4 1-1 1h-4.3c.1-.3.1-.6.1-1 0-1.9-.7-3.6-1.9-4.9z"/><circle cx="9" cy="7.8" r="3.7"/><path d="M2 18.6c0-3.7 3.1-6.3 7-6.3s7 2.6 7 6.3c0 .7-.5 1.2-1.2 1.2H3.2c-.7 0-1.2-.5-1.2-1.2z"/>');
const ICON_WORKOUTS = tabIcon('<rect x="1.6" y="8.6" width="2.9" height="6.8" rx="1.45"/><rect x="5.5" y="5.6" width="3.4" height="12.8" rx="1.7"/><rect x="8.4" y="10.7" width="7.2" height="2.6" rx=".6"/><rect x="15.1" y="5.6" width="3.4" height="12.8" rx="1.7"/><rect x="19.5" y="8.6" width="2.9" height="6.8" rx="1.45"/>');
const ICON_EXERCISES = tabIcon('<circle cx="4.4" cy="6" r="1.7"/><circle cx="4.4" cy="12" r="1.7"/><circle cx="4.4" cy="18" r="1.7"/><path d="M9 6h12M9 12h12M9 18h12" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>');
const ICON_SETTINGS = tabIcon('<path fill-rule="evenodd" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" d="M9.61 4.26L10.21 1.55L13.79 1.55L14.39 4.26L15.78 4.84L18.12 3.34L20.66 5.88L19.16 8.22L19.74 9.61L22.45 10.21L22.45 13.79L19.74 14.39L19.16 15.78L20.66 18.12L18.12 20.66L15.78 19.16L14.39 19.74L13.79 22.45L10.21 22.45L9.61 19.74L8.22 19.16L5.88 20.66L3.34 18.12L4.84 15.78L4.26 14.39L1.55 13.79L1.55 10.21L4.26 9.61L4.84 8.22L3.34 5.88L5.88 3.34L8.22 4.84ZM12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 1 0 0-6.8Z"/>');
const ICON_X = svg('<path d="M6 6l12 12M18 6L6 18"/>', 18, 2.4);
const ICON_OK = svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 20, 2.6);
const ICON_GIFT = svg('<path d="M4 12l16-8-6 16-2-7-8-1z"/>', 18, 2);
const ICON_PLUS = svg('<path d="M12 5v14M5 12h14"/>', 16, 2.6);
const ICON_PREV = svg('<path d="M15 5l-7 7 7 7"/>', 18, 2.4);
const ICON_NEXT = svg('<path d="M9 5l7 7-7 7"/>', 18, 2.4);
const ICON_DOWN = svg('<path d="M5 9l7 7 7-7"/>', 22, 2.4);
// Every screen that has a back button slides down when you go back, so the button points down
const backBtn = label => `<button class="circle glass" id="back" aria-label="Back to ${esc(label)}">${ICON_DOWN}</button>`;
const closeBtn = (id, label = 'Cancel') => `<button class="circle glass" id="${id}" aria-label="${label}">${ICON_X}</button>`;
const okBtn = (id, label = 'Save') => `<button class="circle prominent" id="${id}" aria-label="${label}">${ICON_OK}</button>`;
const plusLead = `<span class="plus">${ICON_PLUS}</span>`;
const ICON_TRASH = svg('<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/>', 20, 1.9);
const ICON_GRIP = svg('<path d="M5 9h14M5 15h14"/>', 20, 2.2);
const ICON_NOTE = svg('<path d="M14.5 4.5l5 5L9 20H4v-5z"/><path d="M12.5 6.5l5 5"/>', 17, 2);
const ICON_SWAP = svg('<path d="M4 8.5h15M15 4.5l4 4-4 4"/><path d="M20 15.5H5M9 11.5l-4 4 4 4"/>', 17, 2);
const ICON_TIMER = svg('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 2.5h5"/>', 18, 2);

/* ================= State & routing ================= */
// A choice kept on this device: what was stored, or the first option
function remembered(key, options) { let v = null; try { v = localStorage.getItem(key); } catch (e) {} return options.includes(v) ? v : options[0]; }
const remember = (key, v) => { try { localStorage.setItem(key, v); } catch (e) {} return v; };
const state = {
  tab: 'today',
  views: { today: 'day', workouts: 'wList', exercises: 'eList', friends: 'friends', settings: 'settings' },
  selected: todayKey(),
  weekStart: startOfWeek(new Date()),
  logExId: null,
  logG: null,          // the workout of the exercise on screen (an exercise can be in two workouts on a day)
  collapsed: new Set(), // 'day|group' folded on Today (open by default; this visit only, like β)
  keptVideos: {},     // β's videos on a set you unticked, put back when you tick it again: { 'exId|date|group|slot': [...] }
  calMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  pending: null,
  pickerMode: null,
  pickerQuery: '',
  exQuery: '',
  detailExId: null,
  stat: remembered('tt.stat', ['e1rm', 'heaviest', 'volume', 'reps']),      // the chart shown and the Workouts tab's side: remembered on this device (β)
  wSeg: remembered('tt.wSeg', ['plans', 'workouts']),
  draft: null,        // workout being edited
  sheet: null,        // open bottom sheet
  drafts: {},         // unsaved values typed into set rows: { 'exId|date|group': { slot: {w, r} } }
};
const app = $('app');
const TAB_ROOT = { today: 'day', workouts: 'wList', exercises: 'eList', friends: 'friends', settings: 'settings' };

function render() {
  bgPending = false;
  if (state.views[state.tab] !== 'lib') state.libEdit = false;   // (also when the database was pulled down to close while editing)
  if (typeof purgeStalePlanDays === 'function') purgeStalePlanDays();
  const VIEWS = { day: renderDay, log: renderLog, dlog: renderLog, summary: renderSummary, history: renderHistory, picker: renderPicker, calendar: renderCalendar,
                  wList: renderWorkoutList, wEdit: renderWorkoutEdit, pView: renderPlanView, pEdit: renderPlanEdit, eList: renderExerciseList, eDetail: renderExerciseDetail,
                  friends: renderFriends, friend: renderFriend, me: renderMe, pWorkouts: renderProfWorkouts, pWorkout: renderProfWorkout,
                  fEx: renderFriendExercise, lib: renderLibrary, settings: renderSettings };
  clearInterval(timerTick);
  app.ontouchstart = app.ontouchend = null;
  VIEWS[state.views[state.tab]]();
  if (saveError) app.insertAdjacentHTML('afterbegin', `<div id="status">${saveError}</div>`);
  syncSheetMode();
  renderDock();
  renderSheet();
  animateSegs();
  polish();
  padAfterRender();
  document.body.classList.toggle('has-pdots', !!app.querySelector('.pdots'));
  pullSync();   // (a class instead of a :has() rule, which re-checks on every change)
  // Content that was swapped in place (another segment, filter, week or month) eases in instead of popping
  if (state.soft && !reduceMotion()) app.querySelectorAll(state.soft === true ? '.seg ~ *, .chips ~ *' : state.soft).forEach(el => { el.classList.remove('soft-in'); void el.offsetWidth; el.classList.add('soft-in'); });
  state.justTicked = null; state.justUnticked = null; state.newRow = null; state.soft = null;
}
/* Redraws that come from the background (sync, sign-in, friends, the shared database) wait until nothing is moving:
   no finger on the screen, no row being dragged, no scroll still gliding, no screen sliding in, number pad and sheets closed,
   nothing being typed. Several in a row become one.
   (Redrawing mid-swipe or mid-scroll makes things jump; this is what keeps it feeling solid.) */
let touching = 0, lastScroll = 0, bgPending = false, bgTimer = 0;
document.addEventListener('touchstart', e => { touching = e.touches.length; }, { passive: true, capture: true });
['touchend', 'touchcancel'].forEach(t => document.addEventListener(t, e => { touching = e.touches.length; if (!touching && bgPending) bgLater(120); }, { passive: true, capture: true }));
window.addEventListener('scroll', () => { lastScroll = performance.now(); }, { passive: true, capture: true });
const bgLater = ms => { clearTimeout(bgTimer); bgTimer = setTimeout(flushBg, ms); };
function bgRender() { bgPending = true; bgLater(0); }
function flushBg() {
  if (!bgPending) return;
  if (touching || dragLive || collapsing || np || state.sheet || typingField(document.activeElement) || performance.now() - lastScroll < 150 || behindBusy || document.querySelector('body > .ghost, .sheet-ghost, .asheet.on')) return bgLater(200);
  bgPending = false;
  render();
}
const DEPTH = { day: 0, wList: 0, eList: 0, friends: 0, settings: 0, summary: 1, log: 1, dlog: 3, picker: 1, calendar: 1, eDetail: 1, wEdit: 1, pView: 1, pEdit: 2, history: 2, friend: 1, me: 1, pWorkouts: 2, pWorkout: 3, fEx: 4, lib: 2 };
const reduceMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
// How long the springy movements take (they match the --dur-* values in index.html; the springs themselves are defined there)
const SCREEN_MS = 700, SHEET_OUT_MS = 520, SWIPE_MS = 430, PULL_MS = 560;
// Snapshot of the current screen, used as the layer the new screen slides over (or that slides away)
// Only what's on the glass is copied: parts of the screen below the bottom edge are left out (long lists), and the copy
// is a window the size of the screen, scrolled to where you were. Much less to copy and to move while it animates.
function ghost(onTop) {
  const r = app.getBoundingClientRect(), vh = window.innerHeight;
  const g = app.cloneNode(true);
  const prune = (orig, copy, depth) => {
    const oc = orig.children, cc = copy.children;
    if (oc.length !== cc.length) return;
    for (let i = oc.length - 1; i >= 0; i--) {
      const b = oc[i].getBoundingClientRect();
      if (b.top > vh + 40) cc[i].remove();
      else if (depth < 6 && b.bottom > vh + 40 && oc[i].children.length) prune(oc[i], cc[i], depth + 1);
    }
  };
  prune(app, g, 0);
  g.removeAttribute('id');
  g.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
  g.className = 'ghost' + (onTop ? ' top' : '');
  const top = Math.max(0, r.top);
  g.style.top = top + 'px'; g.style.height = (vh - top) + 'px'; g.style.paddingBottom = vh + 'px';
  g.setAttribute('aria-hidden', 'true');
  document.body.appendChild(g);
  if (r.top < 0) g.scrollTop = -r.top;
  return g;
}
/* Sheet screens (v0.34, like Training β): every screen above a tab's first one is a page sheet that covers the tab bar.
   The screen it came from waits behind it, a little smaller and dimmed: a snapshot of it is kept in #behind (the tab's
   first screen, plus the sheet underneath when one sheet opens on another). At rest #behind only shows the strip above the
   sheet and around its rounded corners (CSS: #behind.strip); while a sheet slides it shows in full (#behind.full). */
const behind = $('behind');
let behindBusy = false, goTok = 0;   // busy: a screen is sliding or being pulled (the strip waits, background redraws wait)
const isSheetView = v => DEPTH[v] >= 1;
const RECEDED = ['scale(.96)', .8], STACKED = ['translateY(-8px) scale(.95)', .72];   // same as @keyframes under / underSheet
// The screen underneath at k (0 = waiting behind, 1 = back in place), for pull-to-close
const underAt = (k, toSheet) => toSheet ? [`translateY(${(-8 * (1 - k)).toFixed(2)}px) scale(${(.95 + .05 * k).toFixed(4)})`, .72 + .28 * k]
                                        : [`scale(${(.96 + .04 * k).toFixed(4)})`, .8 + .2 * k];
function settle(el, [t, o]) {
  el.style.transition = 'transform var(--dur-screen) var(--ease-screen), opacity var(--dur-screen) var(--ease-screen)';
  void el.offsetWidth;
  el.style.transform = t; el.style.opacity = o;
}
const fadeTo = (el, o) => { el.style.transition = 'transform var(--dur-screen) var(--ease-screen), opacity var(--dur-soft) ease'; el.style.opacity = o; };
function syncSheetMode() {
  const on = isSheetView(state.views[state.tab]);
  document.documentElement.classList.toggle('sheet-mode', on);
  if (behindBusy) return;
  if (on) behind.className = 'strip';
  else { behind.className = ''; behind.textContent = ''; }
}
/* A day's exercise screen opened from History (β: a History card opens that day's exercise screen on top). It is the
   exercise screen (renderLog) under its own name, dlog, and borrows the day and exercise it shows (state.selected, logExId,
   logG) while it's open; leaving it puts back what was there, so History and Today underneath are as they were. */
function openDayLog(k, exId) {
  haptic('select');
  const stash = { selected: state.selected, logExId: state.logExId, logG: state.logG };
  go('dlog', { dlog: { back: state.views[state.tab], stash }, selected: k, logExId: exId, logG: null });
}
function leaveDlog(from, to) { if (from === 'dlog' && to !== 'dlog' && state.dlog) { Object.assign(state, state.dlog.stash); state.dlog = null; } }
const isLogView = () => state.views[state.tab] === 'log' || state.views[state.tab] === 'dlog';
function go(view, extra = {}) {
  const from = state.views[state.tab];
  const dir = extra.anim || (DEPTH[view] > DEPTH[from] ? 'up' : DEPTH[view] < DEPTH[from] ? 'down' : null);
  delete extra.anim;
  leaveDlog(from, view);
  const g = dir && !reduceMotion() ? ghost(dir === 'down') : null;
  if (g && isSheetView(from)) g.classList.add('sheetish');
  if (dir === 'up') scrollMemo[state.tab + ':' + from] = window.scrollY;
  Object.assign(state, extra);
  state.views[state.tab] = view;
  state.pending = null;
  if (g) behindBusy = true;
  render();
  // Going back returns you to where you were in the list; going deeper starts at the top
  const backTo = dir === 'down' ? scrollMemo[state.tab + ':' + view] || 0 : 0;
  delete scrollMemo[state.tab + ':' + view];
  window.scrollTo(0, backTo);
  syncTopbar();
  if (!g) return;
  document.querySelectorAll('body > .ghost').forEach(x => { if (x !== g) x.remove(); });
  app.classList.remove('enter-up', 'under', 'under-sheet', 'tab-in');
  app.style.transformOrigin = '';
  void app.offsetWidth;
  const tok = ++goTok;
  behind.className = 'full';
  if (dir === 'up') {
    // This screen waits behind the new sheet (a sheet on a sheet: the first screen hides, this one stacks above it)
    if (isSheetView(from)) { behind.querySelectorAll('.b-sheet').forEach(x => x.remove()); behind.querySelectorAll('.b-root').forEach(x => fadeTo(x, 0)); g.classList.add('b-sheet'); }
    else { behind.textContent = ''; g.classList.add('b-root'); }
    behind.appendChild(g);
    settle(g, isSheetView(from) ? STACKED : RECEDED);
    app.classList.add('enter-up');
  } else {
    // The screen underneath comes forward from where it waited; its snapshot goes
    const toSheet = isSheetView(view);
    behind.querySelectorAll(toSheet ? '.b-sheet' : '.ghost').forEach(x => x.remove());
    if (toSheet) behind.querySelectorAll('.b-root').forEach(x => fadeTo(x, RECEDED[1]));
    app.style.transformOrigin = `50% ${window.scrollY}px`;
    app.classList.add(toSheet ? 'under-sheet' : 'under');
    g.classList.add('leave-down');
  }
  setTimeout(() => {
    if (dir === 'down') g.remove();
    if (tok !== goTok) return;   // another screen change took over
    app.classList.remove('enter-up', 'under', 'under-sheet');
    app.style.transformOrigin = '';
    behindBusy = false;
    syncSheetMode();
  }, SCREEN_MS);
}

/* ================= Polish: the small things =================
   Runs after every screen draw. None of this adds features; it makes what's there feel finished:
   a top bar that turns to glass with a compact title once you scroll, a sliding day selection, numbers that count up
   when a screen opens, remembered scroll positions, and a soft fade where content meets the tab bar. */
let topEl = null, topThresh = Infinity, lastViewKey = '', weekPos = null;
const scrollMemo = {}, tabScroll = {};
function syncTopbar() {
  if (!topEl || !topEl.isConnected) return;
  const y = window.scrollY;
  topEl.classList.toggle('scrolled', y > 4);
  topEl.classList.toggle('titled', y > topThresh);
}
window.addEventListener('scroll', syncTopbar, { passive: true });
// Count a number up to its value (keeps its decimals and thousands separators)
function countUp(node) {
  const txt = node.textContent.trim(), m = txt.match(/^(\d[\d,]*)(\.\d+)?$/);
  if (!m) return;
  const end = parseFloat(txt.replace(/,/g, '')), dec = m[2] ? m[2].length - 1 : 0, comma = txt.includes(',');
  if (!(end > 0)) return;
  const fmt = v => comma ? v.toLocaleString('en-GB', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec);
  const t0 = performance.now(), dur = 650;
  const step = now => {
    if (!node.isConnected) return;
    const p = Math.max(0, Math.min(1, (now - t0) / dur)), e = 1 - Math.pow(1 - p, 3);   // a frame can be stamped just before t0
    node.textContent = p < 1 ? fmt(end * e) : txt;
    if (p < 1) requestAnimationFrame(step);
  };
  node.textContent = fmt(0);
  requestAnimationFrame(step);
}
function polish() {
  if (!$('dockfade')) { const f = document.createElement('div'); f.id = 'dockfade'; f.setAttribute('aria-hidden', 'true'); document.body.appendChild(f); }
  // Top bar: glass once content scrolls under it, with the screen's title in small type
  topEl = app.querySelector('header.nav, header.weekhead');
  const lt = app.querySelector('.large-title');
  topThresh = Infinity;
  if (topEl && lt && topEl.classList.contains('nav') && !topEl.querySelector('.title')) {
    const t = document.createElement('span'); t.className = 'nav-title'; t.setAttribute('aria-hidden', 'true'); t.textContent = lt.textContent;
    topEl.appendChild(t);
    topThresh = lt.getBoundingClientRect().bottom + window.scrollY - (topEl.offsetHeight + 12);
  }
  syncTopbar();
  // Week strip: the selected day's capsule slides to the day you pick
  const week = app.querySelector('#weekTrack > .week'), sel = week && week.querySelector('.day.sel');
  if (sel) {
    const ind = document.createElement('span'); ind.className = 'week-ind' + (sel.classList.contains('today') ? ' today' : ''); ind.setAttribute('aria-hidden', 'true');
    week.prepend(ind); week.classList.add('has-ind');
    const key = dk(state.weekStart), r = { x: sel.offsetLeft, w: sel.offsetWidth };
    const prev = weekPos && weekPos.key === key ? weekPos : null;
    slideTo(ind, prev, r);
    // The strip is redrawn on every tap, so the colour change is staged by hand to stay in step with the capsule
    if (prev && prev.x !== r.x && !reduceMotion()) {
      const days = [...week.querySelectorAll('.day')], left = days.find(d => d.offsetLeft === prev.x);
      sel.classList.add('arriving'); if (left) left.classList.add('leaving');
      void week.offsetWidth;
      requestAnimationFrame(() => { sel.classList.remove('arriving'); if (left) left.classList.remove('leaving'); });
    }
    weekPos = { key, ...r };
  }
  // Opening a screen: headline numbers count up
  const key = `${state.tab}:${state.views[state.tab]}:${state.logExId || ''}|${state.logG || ''}:${state.detailExId || ''}:${state.stat || ''}:${state.sumDate || ''}|${state.sumG == null ? '' : state.sumG}`;
  if (key !== lastViewKey && !reduceMotion()) {
    app.querySelectorAll('.stat-n').forEach(countUp);
    app.querySelectorAll('.headline').forEach(h => { if (h.firstChild && h.firstChild.nodeType === 3) countUp(h.firstChild); });
  }
  lastViewKey = key;
}

// Sets written compactly: the weight once, then the reps ("82.5 kg × 8, 7 · 85 kg × 5")
function setsCompact(ss) {
  const out = [];
  for (const s of ss) { const w = +s.weight, last = out[out.length - 1]; if (last && last.w === w) last.r.push(s.reps | 0); else out.push({ w, r: [s.reps | 0] }); }
  return out.map(g => g.w > 0 ? `${W(g.w)} ${U()} × ${g.r.join(', ')}` : `${g.r.join(', ')} reps`).join(' · ');
}
// Text such as "82.5 kg × 8, 7 · 1 to go" with the numbers in scoreboard digits and the words small and grey
// (Training β's NumText). cls: 'heavy', 'g-done' (digits in the done gradient), 'g-pr' (the PR gradient). Escapes the text.
function numText(text, cls = '') {
  return `<span class="nt ${cls}">${String(text).split(' ').map(w => {
    const e = esc(w);
    return /\d/.test(w) ? `<span class="nd">${e}</span>` : w === '×' ? `<span class="nx">${e}</span>` : `<span class="nw">${e}</span>`;
  }).join(' ')}</span>`;
}
// A one-shot ring of streaks flying out (a tick, a PR, the summary's check); nothing with Reduce Motion
function burstHTML(cls = '', n = 8) {
  if (reduceMotion()) return '';
  return `<span class="burst ${cls}" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i style="--a:${Math.round(360 * i / n)}deg"></i>`).join('')}</span>`;
}
// A small ring showing how much of an exercise is done (a green check when it's all done)
function ringHTML(done, total) {
  const full = total > 0 && done >= total, C = 2 * Math.PI * 10;
  return `<span class="pring ${full ? 'full' : ''}" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 28 28"><circle cx="14" cy="14" r="10" class="trk"/>${full
    ? '<path d="M9.5 14.5l3 3 6-7" class="chk"/>'
    : done ? `<circle cx="14" cy="14" r="10" class="arc" stroke-dasharray="${(C * done / total).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 14 14)"/>` : ''}</svg></span>`;
}
// A smooth line through the points that never overshoots them (monotone cubic)
function smoothPath(P) {
  const n = P.length, f = v => v.toFixed(1);
  if (n < 3) return P.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])},${f(p[1])}`).join('');
  const dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = P[i + 1][0] - P[i][0]; m[i] = (P[i + 1][1] - P[i][1]) / (dx[i] || 1); }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${f(P[0][0])},${f(P[0][1])}`;
  for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += `C${f(P[i][0] + h)},${f(P[i][1] + t[i] * h)} ${f(P[i + 1][0] - h)},${f(P[i + 1][1] - t[i + 1] * h)} ${f(P[i + 1][0])},${f(P[i + 1][1])}`; }
  return d;
}
const SKELETON = `<div class="skel-wrap" role="status" aria-label="Loading"><div class="stat-row three"><div class="skel sk-stat"></div><div class="skel sk-stat"></div><div class="skel sk-stat"></div></div>
  <div class="skel sk-title"></div><div class="skel sk-card"></div></div>`;

/* ================= Tab bar ================= */
// Place a freshly drawn selection highlight: it starts where it was last time (no animation from the edge),
// and slides only if the selection actually moved
function slideTo(el, prev, r) {
  const from = prev && (prev.x !== r.x || prev.w !== r.w) && !reduceMotion() ? prev : r;
  el.style.transition = 'none';
  el.style.width = from.w + 'px'; el.style.transform = `translateX(${from.x}px)`;
  void el.offsetWidth;
  el.style.transition = '';
  if (from !== r) { el.style.width = r.w + 'px'; el.style.transform = `translateX(${r.x}px)`; }
}
// Segmented controls: the selected "thumb" slides to its new place (remembered between renders)
const segPos = {};
function animateSegs(root = app) {
  root.querySelectorAll('.seg').forEach(seg => {
    const on = seg.querySelector('button.on'); if (!on) return;
    const key = seg.dataset.set || Object.keys(on.dataset).join(',') || 'seg';
    let th = seg.querySelector('.seg-thumb');
    if (!th) { th = document.createElement('span'); th.className = 'seg-thumb'; th.setAttribute('aria-hidden', 'true'); seg.prepend(th); }
    seg.classList.add('has-thumb');
    const r = { x: on.offsetLeft, w: on.offsetWidth };
    if (!th.style.transform || segPos[key]) slideTo(th, segPos[key], r);
    segPos[key] = r;
  });
}
/* Haptics, the way iPhone apps use them:
   'select'  a light tick when a choice changes (tabs, segments, chips, switches, wheel rows, scrubbing a chart)
   'impact'  a firmer tap for an action landing (ticking a set, a page turning, a dragged row moving, pulling past the close point)
   'success' two taps (workout finished, personal record, sent)      'warn' two slower taps (about to delete something)
   'error'   three quick taps (a set can't be ticked without numbers)
   Android vibrates in matching patterns.
   iPhone web apps can't vibrate. What they can do: a system switch (<input type=checkbox switch>, iOS 18+) plays the system
   haptic when it's toggled, and since iOS 26.5 only when YOUR tap toggles it (toggling it from code no longer ticks).
   So buttons that should tick get an invisible label laid over them, wired to a hidden switch (see hapticTargets below):
   your tap lands on the label, the label flips the switch, iOS ticks, and the tap carries on to the button as usual.
   That gives one tick per tap; haptic() itself still ticks from code on older iPhones and covers non-tap moments there. */
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let hxTapAt = 0;   // when a tap last landed on one of those labels (that tap already ticked)
const haptic = (() => {
  let lbl = null, last = 0;
  const VIB = { select: 6, impact: 14, success: [12, 70, 18], warn: [22, 110, 22], error: [14, 50, 14, 50, 14] };
  const TICKS = { select: [0], impact: [0], success: [0, 110], warn: [0, 160], error: [0, 70, 140] };
  const tick = () => {
    if (!lbl) { lbl = document.createElement('label'); lbl.setAttribute('aria-hidden', 'true'); lbl.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
      const inp = document.createElement('input'); inp.type = 'checkbox'; inp.setAttribute('switch', ''); inp.tabIndex = -1; lbl.appendChild(inp); document.body.appendChild(lbl); }
    lbl.click();
  };
  return (kind = 'select') => {
    try {
      const now = performance.now();
      if (now - last < 40) return;            // two at once would feel like one mushy buzz
      last = now;
      if (navigator.vibrate) { navigator.vibrate(VIB[kind] || VIB.select); return; }
      if (now - hxTapAt < 400) return;        // this tap already ticked through its label
      (TICKS[kind] || TICKS.select).forEach(t => t ? setTimeout(tick, t) : tick());
    } catch (e) {}
  };
})();
// Choices made anywhere get their tick without each screen having to ask: segmented controls, filter chips, switches
document.addEventListener('click', e => {
  if (!e.target.closest) return;
  if (e.target.closest('.seg button:not(.on), .np-seg button:not(.on), .chip, .pdot:not(.on), .week .day:not(.sel)')) haptic();
  const hx = e.target.closest('label.hx');
  if (hx) {
    hxTapAt = performance.now();
    // The label flips its switch only after this tap has been handled, and most taps redraw the screen, which would take the
    // label (and the tick) with it. So it steps out to the page for that moment, and goes once it has done its job.
    // (The tap still reaches the button: where it goes was settled when it landed.)
    document.body.appendChild(hx); hx.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none';
    setTimeout(() => hx.remove(), 0);
  }
}, true);
// The app's on/off switches are real system switches, so on iPhone they tick by themselves when you flip them
document.addEventListener('change', e => { if (e.target.classList && e.target.classList.contains('switch') && !IS_IOS) haptic(); }, true);
// The controls that tick when tapped (on iPhone each gets the invisible label)
const HX_SEL = ['#dock button', '.seg button', '.np-seg button', '.chip', '.week .day', '.pdot', '.check', '#plus', '#minus', '.mini-stepper button',
  '.npk', '.np-step', '.np-next', '.trash', '#timer', '.pair button', '.mv-opt', '.pick-row', '.cell.destructive', '.primary', '.btn-tinted',
  '.circle.prominent', '[data-rm]', '[data-rmday]', '.capsule.tint-fill', '#rSkip', '.wheel-opt'].join(', ');
function hapticTargets() {
  for (const el of document.querySelectorAll(HX_SEL)) {
    if (el.lastElementChild && el.lastElementChild.classList.contains('hx')) continue;
    if (el.closest('.ghost, .peek, .sheet-ghost')) continue;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    const l = document.createElement('label'); l.className = 'hx'; l.setAttribute('aria-hidden', 'true');
    const sw = document.createElement('input'); sw.type = 'checkbox'; sw.setAttribute('switch', ''); sw.tabIndex = -1;
    sw.addEventListener('click', e => e.stopPropagation());   // the label passes its click to the switch: that copy goes no further
    l.appendChild(sw); el.appendChild(l);
  }
}
if (IS_IOS) {
  // Whatever gets drawn (screens, sheets, the number pad, the tab bar), its controls get their labels before you can tap them
  let q = 0;
  new MutationObserver(() => { if (!q) q = requestAnimationFrame(() => { q = 0; hapticTargets(); }); }).observe(document.body, { childList: true, subtree: true });
}
let dockPos = null;
function renderDock() {
  // Today stays in the middle
  const tabs = [['friends', 'Friends', ICON_FRIENDS], ['workouts', 'Workouts', ICON_WORKOUTS], ['today', 'Today', iconToday()], ['exercises', 'Exercises', ICON_EXERCISES], ['settings', 'Settings', ICON_SETTINGS]];
  const dock = $('dock');
  const reqs = (typeof friends !== 'undefined' && cloud.user) ? friends.links.filter(l => l.status === 'pending' && l.from !== cloud.user.uid).length + pendingGifts().length : 0;
  // Only redrawn when the selected tab, the badge or the date changes (not on every screen update)
  const sig = state.tab + '|' + reqs + '|' + todayKey();
  if (dock.dataset.sig === sig && dock.firstChild) return;
  dock.dataset.sig = sig;
  dock.innerHTML = tabs.map(([t, label, icon]) => `<button data-tab="${t}" class="${state.tab === t ? 'on' : ''}" aria-label="${label}${t === 'friends' && reqs ? `, ${reqs} new` : ''}">${icon}${t === 'friends' && reqs ? `<span class="tab-badge">${reqs}</span>` : ''}<span>${label}</span></button>`).join('');
  // The selection pill slides from the previous tab to the new one
  const on = dock.querySelector('button.on');
  if (on) {
    const ind = document.createElement('span'); ind.className = 'dock-ind'; ind.setAttribute('aria-hidden', 'true');
    dock.prepend(ind); dock.classList.add('has-ind');
    const r = { x: on.offsetLeft, w: on.offsetWidth };
    slideTo(ind, dockPos, r);
    dockPos = r;
  }
  dock.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    const t = b.dataset.tab;
    if (state.tab === t) { if (state.views[t] === TAB_ROOT[t]) window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' }); else go(TAB_ROOT[t]); return; }
    haptic();
    tabScroll[state.tab] = window.scrollY;
    state.tab = t; state.pending = null; render(); window.scrollTo(0, tabScroll[t] || 0); syncTopbar();
    if (!reduceMotion()) {
      // (cleared when done: a leftover tab-in would override the slide-up of the next screen opened, making it instant)
      app.classList.remove('tab-in'); void app.offsetWidth; app.classList.add('tab-in');
      clearTimeout(app._tabIn); app._tabIn = setTimeout(() => app.classList.remove('tab-in'), 480);
      const nb = $('dock').querySelector('button.on'); if (nb) nb.classList.add('pop');
    }
  });
}

/* ================= Scroll wheel ================= */
const ITEM = 40;
function wheelHTML(id, options) {
  return `<div class="wheel${options.length === 1 ? ' single' : ''}" id="${id}"><div class="wheel-band"></div><div class="wheel-scroll"><div class="wheel-pad"></div>${options.map((o, i) =>
    `<div class="wheel-opt" data-i="${i}">${esc(o.label)}</div>`).join('')}<div class="wheel-pad"></div></div></div>`;
}
function initWheel(id, index, onChange) {
  const sc = $(id).querySelector('.wheel-scroll');
  const opts = [...sc.querySelectorAll('.wheel-opt')];
  // Like a real drum: rows curve away from the middle (squashed, smaller, fainter)
  let raf = 0, lastI = -1;
  const mark = () => {
    raf = 0;
    if (!sc.isConnected) return;
    const i = Math.max(0, Math.min(opts.length - 1, Math.round(sc.scrollTop / ITEM))), mid = sc.scrollTop + sc.clientHeight / 2;
    if (i !== lastI) { opts.forEach((o, j) => o.classList.toggle('on', i === j)); if (lastI >= 0) { haptic(); if (onChange) onChange(i); } lastI = i; }
    if (opts.length < 2) return;
    for (const o of opts) {
      const d = (o.offsetTop + ITEM / 2 - mid) / ITEM;
      if (Math.abs(d) > 3.5) { if (o._d !== 9) { o.style.transform = 'scaleY(.2)'; o.style.opacity = 0; o._d = 9; } continue; }
      const a = Math.min(Math.abs(d) * 24, 80) * Math.PI / 180;
      o.style.transform = `translateY(${-Math.sign(d) * (Math.abs(d) * ITEM - Math.sin(a) * ITEM / (24 * Math.PI / 180)) * .55}px) scaleY(${Math.cos(a).toFixed(3)}) scale(${(1 - Math.min(Math.abs(d), 3) * .05).toFixed(3)})`;
      o.style.opacity = (1 - Math.min(Math.abs(d), 3) * .22).toFixed(2);
      o._d = d;
    }
  };
  sc.scrollTop = index * ITEM;
  mark();
  sc.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(mark); }, { passive: true });
  opts.forEach(o => o.onclick = () => sc.scrollTo({ top: Number(o.dataset.i) * ITEM, behavior: 'smooth' }));
}
function wheelIndex(id) {
  const sc = $(id).querySelector('.wheel-scroll');
  const n = sc.querySelectorAll('.wheel-opt').length;
  return Math.max(0, Math.min(n - 1, Math.round(sc.scrollTop / ITEM)));
}

/* ================= Shared list builders ================= */
const cell = ({ attrs = '', main, sub = '', detail = '', chev = true, cls = '' }) =>
  `<button class="cell ${cls}" ${attrs}><span class="main"><div>${main}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</span>${detail ? `<span class="detail">${detail}</span>` : ''}${chev ? `<span class="chev">${ICON_CHEV}</span>` : ''}</button>`;
const searchHTML = (id, ph) => `<label class="search">${ICON_SEARCH}<input id="${id}" placeholder="${ph}" autocomplete="off" type="search"></label>`;

/* ================= Drag to reorder ================= */
// Press and drag a row's grip handle (≡) and it moves straight away; with { longPress: true } pressing and holding the row
// itself for 0.3 s picks it up too, like β (a finger that moves first scrolls the page; a quick tap still opens the row).
// The other rows slide out of the way.
let dragLive = false, sortEndedAt = -Infinity;   // a row is being dragged (day swipes hold still) / when the last drag ended
document.addEventListener('click', e => { if (performance.now() - sortEndedAt < 450) { e.stopPropagation(); e.preventDefault(); } }, true);
function makeSortable(list, onMove, opts = {}) {
  // The maths is β's `Reorder`: the row's top follows the finger exactly, between the first and the last place, and it passes a
  // neighbour once its top is beyond that neighbour's middle. Letting go, it glides into its place while it lowers.
  const begin = (row, y0) => {
    if (dragLive) return null;   // the last one is still settling
    const rows = [...list.querySelectorAll(':scope > .drag-row:not(.collapsing)')];
    const from = rows.indexOf(row);
    if (from < 0) return null;
    const hs = rows.map(r => r.getBoundingClientRect().height), sum = a => a.reduce((x, y) => x + y, 0);
    const tops = hs.map((_, i) => sum(hs.slice(0, i))), start = tops[from], end = sum(hs) - hs[from];
    const others = rows.map((_, i) => i).filter(i => i !== from);
    const slot = n => sum(others.slice(0, n).map(i => hs[i]));   // the top of place n
    const lift = reduceMotion() ? '' : ' scale(1.03)';
    let to = from;
    haptic('impact');
    dragLive = true;
    list.classList.add('sorting');
    row.classList.add('dragging');
    row.style.transform = `translateY(0)${lift}`;
    return {
      move(y) {
        const top = Math.min(Math.max(start + y - y0, 0), Math.max(0, end)), was = to;
        row.style.transform = `translateY(${top - start}px)${lift}`;
        to = others.filter(i => slot(others.indexOf(i)) + hs[i] / 2 < top).length;
        if (to === was) return;
        haptic();   // a tick each time the row passes another
        others.forEach((i, n) => {
          const shift = slot(n) + (n >= to ? hs[from] : 0) - tops[i];
          rows[i].style.transform = shift ? `translateY(${shift}px)` : '';
        });
      },
      up() {
        sortEndedAt = performance.now();
        haptic('impact');
        const ms = reduceMotion() ? 0 : 300;
        row.style.transition = `transform ${ms}ms var(--ease-soft), box-shadow ${ms}ms ease`;
        row.style.transform = `translateY(${slot(to) - start}px)`; row.style.boxShadow = 'none';
        setTimeout(() => {
          dragLive = false;
          list.classList.remove('sorting');
          if (to !== from) return onMove(from, to);
          row.classList.remove('dragging'); row.style.cssText = '';
        }, ms);
      },
    };
  };
  list.querySelectorAll('.drag-row .grip').forEach(grip => {
    grip.addEventListener('pointerdown', e => {
      e.preventDefault();
      const d = begin(grip.closest('.drag-row'), e.clientY); if (!d) return;
      grip.setPointerCapture(e.pointerId);
      const move = ev => d.move(ev.clientY);
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        d.up();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
  });
  if (!opts.longPress) return;
  list.querySelectorAll(':scope > .drag-row > .cell').forEach(cell => {
    const row = cell.closest('.drag-row');
    let timer = 0, d = null, sx = 0, sy = 0;
    const cancel = () => { clearTimeout(timer); timer = 0; };
    // Touch: the move handler (which can stop the page scrolling) is only attached while a finger is down on the row
    const tmove = e => {
      const t = e.touches[0];
      if (d) { e.preventDefault(); d.move(t.clientY); return; }
      if (timer && (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8)) cancel();
    };
    const tend = () => {
      cell.removeEventListener('touchmove', tmove, { passive: false });
      cell.removeEventListener('touchend', tend); cell.removeEventListener('touchcancel', tend);
      cancel(); if (d) { d.up(); d = null; }
    };
    cell.addEventListener('touchstart', e => {
      cancel();
      if (e.touches.length > 1) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      cell.addEventListener('touchmove', tmove, { passive: false });
      cell.addEventListener('touchend', tend); cell.addEventListener('touchcancel', tend);
      timer = setTimeout(() => { timer = 0; d = begin(row, sy); }, 300);
    }, { passive: true });
    // Mouse: the same with pointer events
    cell.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      sx = e.clientX; sy = e.clientY;
      const pmove = ev => {
        if (d) { d.move(ev.clientY); return; }
        if (timer && (Math.abs(ev.clientX - sx) > 8 || Math.abs(ev.clientY - sy) > 8)) cancel();
      };
      const pup = () => {
        document.removeEventListener('pointermove', pmove); document.removeEventListener('pointerup', pup);
        cancel(); if (d) { d.up(); d = null; }
      };
      document.addEventListener('pointermove', pmove); document.addEventListener('pointerup', pup);
      timer = setTimeout(() => { timer = 0; d = begin(row, sy); }, 300);
    });
  });
}

/* ================= TODAY: day view ================= */
function weekLabel(ws, short) {
  const we = addDays(ws, 6);
  // When the Today button takes up room in the header, long month names are shortened so nothing gets cut off.
  if (short) return ws.getMonth() === we.getMonth()
    ? `${monthName(ws).slice(0, 3)}${ws.getFullYear() !== new Date().getFullYear() ? ` <span class="yr">${ws.getFullYear()}</span>` : ''}`
    : `${monthName(ws).slice(0, 3)}–${monthName(we).slice(0, 3)}`;
  const thisYear = new Date().getFullYear();
  const yr = y => y === thisYear ? '' : ` <span class="yr">${y}</span>`;
  if (ws.getMonth() === we.getMonth()) return `${monthName(ws)}${yr(ws.getFullYear())}`;
  return `${monthName(ws).slice(0, 3)} – ${monthName(we).slice(0, 3)}${yr(we.getFullYear())}`;
}

/* ================= TODAY: days hold workouts (v0.33, ported line by line from Training β's Model/Groups.swift) =================
   A day's exercises are grouped by the workout they belong to; each group can be folded and moved to another day on its own.
   Exercises added by themselves go in "Other exercises" (group ""). The same exercise can be in two workouts on one day,
   each with its own sets. Stored in the shared format with small extras: `w` on a day's items and on sets (the group: a
   workout id, or "" for Other exercises), `moved` on a day's workout and `away` on a day (moving plan workouts, below).
   Older days have no `w`: `normalized` works the groups out (one workout → all its exercises; several → the workout whose
   exercises match; otherwise Other exercises). History, charts and PRs still count a day's sets per exercise.
   Moving a plan workout moves only that workout; every other planned day stays on its date:
    • its own day keeps the plan's place, marked done (`pinned`), without the workout (`away` = where it went);
    • the day it goes to gets it as `moved`, which doesn't count as doing the plan early; a planned day it lands on is
      pinned so it stays put. */
const OTHER = '';
// A day with every exercise in a group (`w` filled in) and the exercises in group order (workouts, then Other).
// Returns the same object when it already is (no copy); otherwise a copy, so reading a day never changes what's stored.
function normalized(d) {
  const refs = (d.workouts || []).map(w => w.id), items = d.items || [];
  let ok = true, last = -1;
  for (const it of items) {
    const g = it.w;
    if (typeof g !== 'string' || (g !== OTHER && !refs.includes(g))) { ok = false; break; }
    const r = g === OTHER ? refs.length : refs.indexOf(g);
    if (r < last) { ok = false; break; }
    last = r;
  }
  if (ok && d.items && d.workouts) return d;
  const taken = new Set();
  const out = items.map(it => {
    let g = typeof it.w === 'string' ? it.w : null;
    if (g !== null && g !== OTHER && !refs.includes(g)) g = OTHER;   // its workout is no longer on the day
    if (g === null) {
      if (refs.length === 1) g = refs[0];
      else {
        g = refs.find(id => { const w = woById(id); return !taken.has(it.exId + '|' + id) && !!w && w.items.some(x => x.exId === it.exId); });
        if (g === undefined) g = OTHER;
      }
    }
    taken.add(it.exId + '|' + g);
    return it.w === g ? it : { ...it, w: g };
  });
  const order = [...refs, OTHER], rank = it => { const i = order.indexOf(it.w); return i < 0 ? order.length : i; };
  const sorted = out.map((it, i) => [it, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]);
  return { ...d, items: sorted, workouts: d.workouts || [] };
}
// The day's groups as shown (workouts in order, then Other exercises), only those with exercises: { id, name, rows, moved }
function groups(k) {
  const d = dayOf(k);
  let out = d.workouts.map(w => ({ id: w.id, name: w.name, rows: [], moved: w.moved === true }));
  out.push({ id: OTHER, name: 'Other exercises', rows: [], moved: false });
  d.items.forEach((it, i) => { const g = out.find(x => x.id === (it.w != null ? it.w : OTHER)); if (g) g.rows.push(i); });
  out = out.filter(g => g.rows.length);
  if (out.length === 1 && out[0].id === OTHER) out[0].name = 'Exercises';
  return out;
}
// Which group a logged set belongs to: the one it was logged in, or (older sets) the first with that exercise.
function groupOf(s, d) {
  if (typeof s.w === 'string' && d.items.some(i => i.exId === s.exId && i.w === s.w)) return s.w;
  const f = d.items.find(i => i.exId === s.exId);
  return f ? f.w : null;
}
// The exercise screen's page for an exercise on a day (the workout it was logged in first; null = not on that day)
function logStart(exId, k) {
  const items = dayOf(k).items;
  const i = items.findIndex(it => it.exId === exId && gSets(exId, k, it.w).length > 0);
  if (i >= 0) return i;
  const j = items.findIndex(it => it.exId === exId);
  return j >= 0 ? j : null;
}
// An exercise's sets on a day, in one group (setsOf gives the whole day's)
function gSets(exId, k, g) {
  const all = setsOf(exId, k);
  if (!all.length) return all;
  const d = dayOf(k);
  return all.filter(s => groupOf(s, d) === g);
}
// The sets "last time" means for an exercise in workout g on day k: one workout's sets from the last day it was logged,
// that of the same workout if it's there, otherwise the day's first with it. (An exercise can be in two workouts on one
// day, and each numbers its own sets from 1.)
function lastTime(exId, k, g) {
  const pk = prevDateOf(exId, k);
  if (!pk) return NONE;
  const all = setsOf(exId, pk);
  if (all.every(s => s.w === all[0].w)) return all;   // one workout: the usual case
  const same = gSets(exId, pk, g);
  if (same.length) return same;
  const first = dayOf(pk).items.find(i => i.exId === exId && gSets(exId, pk, i.w).length);
  return first ? gSets(exId, pk, first.w) : all;
}
// Set number i (from 0) among one workout's sets, undefined if it was skipped. By its number, not its place in the list;
// only old data without set numbers goes by place.
const sameSet = (i, sets) => new Set(sets.map(s => s.slot)).size === sets.length ? sets.find(s => s.slot === i) : sets[i];
// All sets logged in a group on a day
function groupSets(k, g) { const d = dayOf(k); return setsOn(k).filter(s => groupOf(s, d) === g); }

// A single exercise goes in Other exercises (from Today), or at the end of a workout that's on the day (from the exercise
// screen's last page)
function addExercise(exId, k, g = OTHER) {
  const d = ensureDay(k);
  if (g !== OTHER && !d.workouts.some(w => w.id === g)) g = OTHER;
  if (d.items.some(i => i.exId === exId && i.w === g)) return;
  d.items.push({ exId, sets: data.settings.defaultSets, w: g });
  data.days[k] = normalized(d);
  haptic('impact');
}
// Swap an exercise for another on this day only, in the same place with the same number of sets. Only while nothing is logged
// for it in that workout; the saved workout doesn't change.
const canSwap = (exId, g, k) => dayOf(k).items.some(i => i.exId === exId && i.w === g) && !gSets(exId, k, g).length;
function swapExercise(exId, to, g, k) {
  if (to === exId || !exById(to) || !canSwap(exId, g, k) || dayOf(k).items.some(i => i.exId === to && i.w === g)) return false;
  const d = ensureDay(k);
  d.items = d.items.map(i => (i.exId === exId && i.w === g ? { ...i, exId: to } : i));
  delete state.drafts[exId + '|' + k + '|' + g];
  if (np && np.exId === exId && np.g === g && state.selected === k) padHide();
  haptic('success');
  return true;
}
// A workout becomes its own group (once per day)
function addWorkout(wId, k) {
  const w = woById(wId); if (!w) return;
  const d = ensureDay(k);
  if (d.workouts.some(x => x.id === w.id)) return;
  d.workouts.push({ id: w.id, name: w.name });
  for (const it of w.items) if (exById(it.exId) && !d.items.some(i => i.exId === it.exId && i.w === w.id)) d.items.push({ exId: it.exId, sets: it.sets, w: w.id });
  data.days[k] = normalized(d);
  haptic('impact');
}
function removeExercise(exId, g, k) {
  // Already gone (a quick second tap on a row that's still fading out): do nothing.
  if (!dayOf(k).items.some(i => i.exId === exId && i.w === g)) return;
  const day = ensureDay(k);
  haptic('impact');
  if (np && np.exId === exId && np.g === g && state.selected === k) padClose();
  const gone = new Set(gSets(exId, k, g).map(s => s.id));
  day.items = day.items.filter(i => !(i.exId === exId && i.w === g));
  if (!day.items.some(i => i.w === g)) {
    if (g !== OTHER) day.workouts = day.workouts.filter(w => w.id !== g);
    if (day.sessions && day.sessions[g]) { const ss = { ...day.sessions }; delete ss[g]; putSessions(day, ss); clearPause(k, g); }
  }
  if (gone.size) data.sets = data.sets.filter(s => !gone.has(s.id));
  delete state.drafts[exId + '|' + k + '|' + g];
  if (rest && rest.date === k && rest.exId === exId && !setsOf(exId, k).length) stopRest();
  if (!data.days[k].items.length) clearEmptyDay(k, true);
}
// Take a whole workout (or Other exercises) off a day, with any sets logged in it. The same as removing its exercises one by
// one: an emptied planned day is skipped, nothing else in the plan moves.
function removeGroup(g, k) {
  for (const exId of dayOf(k).items.filter(i => i.w === g).map(i => i.exId)) removeExercise(exId, g, k);
  state.collapsed.delete(k + '|' + g);
}
// Put a group's exercises in this order (after dragging one)
function reorderExercises(k, g, ids) {
  const d = ensureDay(k);
  const mine = d.items.filter(i => i.w === g);
  const sorted = [...ids.map(id => mine.find(i => i.exId === id)).filter(Boolean), ...mine.filter(i => !ids.includes(i.exId))];
  if (sorted.map(i => i.exId).join('\n') === mine.map(i => i.exId).join('\n')) return;
  let n = 0;
  d.items = d.items.map(i => (i.w === g ? sorted[n++] : i));
}
// A day whose exercises were all removed starts over: no workout names, no timer/finished state.
// If YOU emptied a planned day, the plan's place that day is used up (it's skipped, nothing else moves).
// Otherwise (e.g. an exercise was deleted) the stored copy goes and the plan shows the day again.
function clearEmptyDay(k, byUser) {
  const d = data.days[k]; if (!d) return;
  d.workouts = [];
  if (!hasSets(k)) { delete d.session; delete d.sessions; }
  if (d.session) return;
  if (byUser && d.plan && k >= todayKey() && activePlan()) data.days[k] = { items: [], workouts: [], plan: d.plan, pinned: true, away: d.away != null ? d.away : '' };
  else delete data.days[k];
}

// A group can move while nothing in it is logged
const canMove = (k, g) => !groupSets(k, g).length && dayOf(k).items.some(i => i.w === g);
function moveGroup(g, a, b) {
  if (a === b || !canMove(a, g)) return;
  const ap = activePlan(), plan = ap ? planById(ap.planId) : null;
  const isPlanDay = d => !!(d.plan && plan && d.plan.id === plan.id && d.plan.index >= 0 && d.plan.index < plan.days.length && plan.days[d.plan.index].workoutId === g);
  const src = ensureDay(a);
  // (read before anything changes, like β, which changes a copy of the data and puts it back at the end)
  const ssA = src.sessions || (src.session ? sessions(a) : null);
  const base = data.days[b] || virtualDay(b) || { items: [], workouts: [] };
  const items = src.items.filter(i => i.w === g);
  const ref = src.workouts.find(w => w.id === g);
  const name = ref ? ref.name : g === OTHER ? 'Exercises' : 'Workout';

  // Take it off its day
  src.items = src.items.filter(i => i.w !== g);
  src.workouts = src.workouts.filter(w => w.id !== g);
  if (ssA) { const ss = { ...ssA }; delete ss[g]; putSessions(src, ss); clearPause(a, g); }   // a timer started but nothing logged: it goes
  if (isPlanDay(src) && !(ref && ref.moved === true)) { src.pinned = true; src.away = b; }    // the plan's place stays here
  if (!src.items.length && !hasSets(a)) { delete src.session; delete src.sessions; }
  if (!src.items.length && !src.plan && !src.session) delete data.days[a];

  // Put it on the new day, next to what's there
  const dst = normalized({ ...base, items: (base.items || []).slice(), workouts: (base.workouts || []).slice() });
  delete dst.rest;
  if (dst.plan) dst.pinned = true;                       // a planned day it lands on stays as it is
  if (ref && !dst.workouts.some(w => w.id === g)) {
    const r = { ...ref };
    if (!isPlanDay(dst) && (r.moved === true || !!(plan && plan.days.some(x => x.workoutId === g)))) r.moved = true; else delete r.moved;
    dst.workouts.push(r);
    if (isPlanDay(dst)) delete dst.away;                  // back on its own day
  }
  for (const it of items) if (!dst.items.some(i => i.exId === it.exId && i.w === g)) dst.items.push(it);
  data.days[b] = normalized(dst);

  if (rest && rest.date === a && !(data.days[a] && data.days[a].items.some(i => i.exId === rest.exId))) stopRest();
  if (np && state.selected === a) padClose();
  haptic('success');
  const tk = todayKey(), when = b === tk ? 'today' : b === dk(addDays(parse(tk), 1)) ? 'tomorrow' : fmtShort(b);
  toast(`<span class="tic" style="background:var(--tint-soft);color:var(--tint)">${ICON_CAL_S}</span><span>${esc(name)} moved to ${when}</span>`);
}

// The line under the date (DECISIONS → Day labels), β's dayLabel. Plain text: escape it where it's shown.
function dayLabel(k) {
  const day = dayOf(k), pd = planDayFor(k), st = data.days[k], tk = todayKey();
  let s;
  if (day.items.length && day.workouts.length) s = day.workouts.map(w => w.name).join(' + ');
  else if (day.items.length) s = 'Custom workout';
  else if (st && st.away != null && pd && pd.workout) s = st.away === '' ? 'Rest day' : `${pd.workout.name} moved to ${fmtShort(st.away)}`;
  else if (pd && pd.extra) s = 'Rest day (moved)';
  else if (pd && pd.workout) s = `${pd.workout.name} (no exercises yet)`;
  else if (pd) s = 'Rest day';
  else if (k < tk) s = 'Nothing logged';
  else s = 'No workout planned';
  if (day.items.length && k < tk && !hasSets(k) && !day.session) s += ' · not trained';
  if (pd) s += ` · ${pd.plan.name}` + (pd.index >= 0 ? `, day ${pd.index + 1} of ${pd.plan.days.length}` : '');
  if (isRunning(k)) s += ' · In progress'; else if (isFinished(k)) s += ` · Finished in ${fmtMins(dayDuration(k))}`;
  return s;
}

function renderDay() {
  const logged = loggedDays();
  const tk = todayKey();
  // Today button: only when you're looking at another week (in this week, today is right there in the strip, in red).
  // Showing it for every other day made the header change, and the month name shorten, on every swipe.
  const showToday = dk(state.weekStart) !== dk(startOfWeek(new Date()));
  const weekHTML = ws => `<div class="week">${Array.from({ length: 7 }, (_, i) => {
    const k = dk(addDays(ws, i));
    const cls = ['day', k === tk && 'today', k === state.selected && 'sel'].filter(Boolean).join(' ');
    return `<button class="${cls}" data-k="${k}"><span class="wd">${wd()[i]}</span><span class="num">${parse(k).getDate()}</span><span class="dot ${dotCls(k, logged)}"></span></button>`;
  }).join('')}</div>`;

  // Everything below the week strip, for any day (also drawn for the neighbouring days while you swipe).
  // One section per workout (β's WorkoutGroupView): a header (arrow to fold it, the name, Move), its progress bar, its
  // exercises, then its own Finish or Workout summary.
  const groupHTML = (k, gr) => {
    const day = dayOf(k), g = gr.id, key = k + '|' + g, folded = state.collapsed.has(key);
    const s = sessionOf(k, g), finished = !!(s && s.end != null), running = !!(s && s.end == null);
    const logged = groupSets(k, g).length > 0;
    const items = gr.rows.map(i => day.items[i]).filter(Boolean);
    let done = 0, total = 0;
    items.forEach(it => { const n = gSets(it.exId, k, g).length; done += n; total += Math.max(it.sets || 0, n); });
    // Under the name: finished time, or "In progress", or (folded) "4 exercises · 3 of 12 sets"
    const shut = plural(items.length, 'exercise') + (done > 0 ? ` · ${done} of ${total} sets` : '');
    const lineOpen = finished ? `Finished in ${fmtMins(s.end - s.start)}` : running ? 'In progress' : '';
    const lineShut = finished ? lineOpen : shut;
    const rows = items.map(it => {
      const ex = exById(it.exId); if (!ex) return '';
      const ss = gSets(it.exId, k, g);
      const tot = Math.max(it.sets || 0, ss.length);
      const sub = ss.length ? numText(setsCompact(ss) + (ss.length < tot ? ` · ${tot - ss.length} to go` : ''), ss.length >= tot ? 'g-done' : '') : plural(tot, 'set');
      const confirm = k === state.selected && state.pending === 'trash:' + it.exId + '|' + g;
      const hasPR = ss.length > 0 && Object.keys(setPRs(it.exId, k, ss)).length > 0;
      return `<div class="cell-wrap drag-row" data-row="${esc(it.exId)}">
        <button class="grip" aria-label="Drag to reorder ${esc(ex.name)}">${ICON_GRIP}</button>
        <button class="cell" data-ex="${esc(it.exId)}" data-g="${esc(g)}" style="padding-left:0">${ringHTML(ss.length, tot)}<span class="main"><div>${esc(ex.name)}</div><div class="sub">${sub}${hasPR ? `<span class="pr-sticker" aria-label="Personal record">${ICON_FLAME}PR</span>` : ''}</div></span></button>
        <button class="trash ${confirm ? 'confirm' : ''}" data-trash="${esc(it.exId)}" data-g="${esc(g)}" aria-label="Remove ${esc(ex.name)}">${confirm ? 'Delete' : ICON_TRASH}</button>
      </div>`;
    }).join('');
    const bar = (logged || s) && total > 0 ? (() => {
      const f = finished ? 1 : Math.min(done, total) / total;
      return `<div class="dprog wbar ${f >= 1 ? 'full' : ''}" role="progressbar" aria-label="Sets done" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><i style="width:${f > 0 ? `max(6px, ${Math.round(100 * f)}%)` : '0%'}"></i></div>`;
    })() : '';
    const end = finished && logged
      ? `<button class="capsule glass wg-sum" data-sum="${esc(g)}">${svg('<path d="M5 19V11M12 19V5M19 19v-6"/>', 16, 2.4)} Workout summary</button>`
      : !finished && (k === todayKey() || running)
        ? `<button class="primary go-finish wg-finish" data-finish="${esc(g)}">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 18, 2.6)}&nbsp;${g === OTHER ? 'Finish workout' : `Finish ${esc(gr.name)}`}</button>` : '';
    return `<section class="wgroup ${folded ? 'folded' : ''}" data-wg="${esc(g)}">
      <div class="wg-head">
        <button class="wg-fold" data-fold="${esc(g)}" aria-expanded="${!folded}" aria-label="${esc(gr.name)}, ${folded ? 'folded' : 'open'}">
          <span class="wg-chev">${ICON_FOLD}</span>
          <span class="wg-titles"><span class="wg-name">${esc(gr.name)}</span>
            ${lineOpen ? `<span class="wg-line open ${finished ? 'fin' : ''}">${lineOpen}</span>` : ''}<span class="wg-line shut ${finished ? 'fin' : ''}">${lineShut}</span></span>
        </button>
        ${canMove(k, g) ? `<button class="capsule glass wg-move" data-move="${esc(g)}" aria-label="Move ${esc(gr.name)} to another day">${ICON_CAL_S} Move</button>` : ''}
        ${(() => { const c = k === state.selected && state.pending === 'gdel:' + g; return `<button class="trash wg-del ${c ? 'confirm' : 'glass'}" data-gdel="${esc(g)}" aria-label="${c ? `Delete ${esc(gr.name)} and its logged sets` : `Delete ${esc(gr.name)} from this day`}">${c ? 'Delete' : ICON_TRASH}</button>`; })()}
      </div>
      ${bar}
      <div class="wg-body"><div class="wg-in">
        <div class="group wg-list" data-list="${esc(g)}">${rows}</div>
        ${end}
      </div></div>
    </section>`;
  };
  const dayBodyHTML = k => {
    const day = dayOf(k), pd = planDayFor(k);
    return `
    <div class="day-title">${fmtLong(k)}</div>
    <div class="day-sub">${esc(dayLabel(k))}</div>
    ${day.items.length ? `<div class="wgroups">${groups(k).map(gr => groupHTML(k, gr)).join('')}</div>` : `<div class="day-empty"><span class="de-ic">${pd && !pd.workout
        ? svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>', 26, 1.8) : svg('<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>', 26, 1.8)}</span>
      <b>${pd && !pd.workout ? 'Rest day' : k < tk ? 'Nothing logged' : 'Nothing planned'}</b>
      <span>${pd && !pd.workout ? 'Recovery is part of the plan.' : k < tk ? 'You can still add what you did.' : 'Add an exercise or a workout to get going.'}</span></div>`}
    <button class="btn-tinted" id="addEx">${ICON_PLUS} Add exercise / workout</button>`;
  };
  const k = state.selected;

  app.innerHTML = `
    <header class="weekhead">
      <button class="title cal-open" id="calBtn" aria-label="${esc(weekLabel(state.weekStart).replace(/<[^>]+>/g, ''))}, calendar"><span class="t">${weekLabel(state.weekStart, showToday && monthName(state.weekStart).length > 5)}</span><span class="cal-chev">${ICON_CHEV_DOWN}</span></button>
      <span class="spacer"></span>
      ${showToday ? '<button class="capsule glass" id="today">Today</button>' : ''}
      <span class="pair glass"><button id="prevW" aria-label="Previous week">${ICON_PREV}</button><button id="nextW" aria-label="Next week">${ICON_NEXT}</button></span>
    </header>
    <div class="week-wrap" id="weekWrap"><div class="week-track ${state.weekSlide ? 'from-' + state.weekSlide : ''}" id="weekTrack">${weekHTML(state.weekStart)}</div></div>
    <div class="swipe-area day-swipe" id="daySwipe"><div class="pager" id="dayPager"><div class="slide-wrap ${state.daySlide ? 'from-' + state.daySlide : ''}">${dayBodyHTML(k)}</div></div></div>`;
  state.daySlide = null; state.weekSlide = null;

  // The arrow buttons slide the new week in from the side it comes from (a swipe has already moved it there)
  const shift = (n, slide) => { state.weekStart = addDays(state.weekStart, 7 * n); if (slide) { state.weekSlide = n > 0 ? 'right' : 'left'; haptic(); } render(); };
  $('prevW').onclick = () => shift(-1, true);
  $('nextW').onclick = () => shift(1, true);
  const pickDay = k2 => { if (k2 === state.selected) return; state.daySlide = k2 > state.selected ? 'right' : 'left'; state.selected = k2; state.pending = null; render(); };
  if ($('today')) $('today').onclick = () => { state.weekStart = startOfWeek(new Date()); if (tk !== state.selected) pickDay(tk); else render(); };
  // The calendar opens on the selected day's month, or the shown week's when you've paged to another week (as β)
  $('calBtn').onclick = () => {
    haptic();
    const sel = parse(state.selected), inWeek = sel >= state.weekStart && sel < addDays(state.weekStart, 7), d = inWeek ? sel : state.weekStart;
    go('calendar', { calMonth: new Date(d.getFullYear(), d.getMonth(), 1), calScroll: true });
  };
  $('addEx').onclick = () => go('picker', { pickerQuery: '', pickerMode: data.workouts.length ? 'workouts' : 'exercises' });
  app.querySelectorAll('.day').forEach(b => b.onclick = () => pickDay(b.dataset.k));
  app.querySelectorAll('#dayPager [data-ex]').forEach(b => b.onclick = () => go('log', { logExId: b.dataset.ex, logG: b.dataset.g }));
  app.querySelectorAll('#dayPager [data-finish]').forEach(b => b.onclick = () => openFinish(k, b.dataset.finish));
  app.querySelectorAll('#dayPager [data-sum]').forEach(b => b.onclick = () => go('summary', { sumDate: k, sumG: b.dataset.sum }));
  app.querySelectorAll('#dayPager [data-move]').forEach(b => b.onclick = () => { haptic(); openSheet({ type: 'move', k, g: b.dataset.move }); });
  // Fold / unfold a workout: the card closes in place (no redraw), the arrow turns, the line under the name changes
  app.querySelectorAll('#dayPager [data-fold]').forEach(b => b.onclick = () => {
    const g = b.dataset.fold, key = k + '|' + g, sec = b.closest('.wgroup'), fold = !state.collapsed.has(key);
    haptic();
    if (fold) state.collapsed.add(key); else state.collapsed.delete(key);
    sec.classList.toggle('folded', fold);
    sec.classList.remove('toggled'); void sec.offsetWidth; sec.classList.add('toggled');   // the line under the name fades in
    b.setAttribute('aria-expanded', String(!fold));
    b.setAttribute('aria-label', `${b.querySelector('.wg-name').textContent}, ${fold ? 'folded' : 'open'}`);
  });
  app.querySelectorAll('#dayPager [data-trash]').forEach(b => b.onclick = () => {
    const exId = b.dataset.trash, g = b.dataset.g, key = 'trash:' + exId + '|' + g;
    if (gSets(exId, k, g).length > 0 && state.pending !== key) return arm(key);
    collapseOut(b.closest('.cell-wrap'), () => { removeExercise(exId, g, k); save(); state.pending = null; });
  });
  // The whole workout off this day: one tap, or asked once more when sets are logged (they go too)
  app.querySelectorAll('#dayPager [data-gdel]').forEach(b => b.onclick = () => {
    const g = b.dataset.gdel, key = 'gdel:' + g;
    if (groupSets(k, g).length > 0 && state.pending !== key) return arm(key);
    collapseOut(b.closest('.wgroup'), () => { removeGroup(g, k); save(); state.pending = null; });
  });
  // Reorder within a workout only
  app.querySelectorAll('#dayPager .wg-list').forEach(list => makeSortable(list, (from, to) => {
    const ids = [...list.querySelectorAll(':scope > .drag-row:not(.collapsing)')].map(r => r.dataset.row);
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    reorderExercises(k, list.dataset.list, ids);
    save(); render();
  }, { longPress: true }));

  // Swipe the day itself left/right to go to the next/previous day (the week strip follows)
  swipePager($('daySwipe'), $('dayPager'), {
    peek: dir => dayBodyHTML(dk(addDays(parse(k), dir))),
    commit: dir => { const k2 = dk(addDays(parse(k), dir)); state.selected = k2; state.weekStart = startOfWeek(parse(k2)); state.pending = null; render(); },
  });
  swipePager($('weekWrap'), $('weekTrack'), {
    peek: dir => weekHTML(addDays(state.weekStart, 7 * dir)),
    commit: dir => shift(dir),
  });
}

/* ================= TODAY: log sets ================= */
function logModel(k, idx) {
  const day = dayOf(k);
  const item = day.items[idx];
  const ex = item && exById(item.exId);
  if (!ex) return null;
  const g = item.w != null ? item.w : OTHER;
  const today = gSets(ex.id, k, g);   // this workout's sets of it (the same exercise can be in two workouts)
  const bySlot = {};
  today.forEach(s => { bySlot[s.slot] = s; });
  const maxSlot = today.reduce((m, s) => Math.max(m, s.slot), -1);
  const n = Math.max(item.sets || 0, maxSlot + 1);
  const dkey = ex.id + '|' + k + '|' + g;
  const drafts = (state.drafts[dkey] = state.drafts[dkey] || {});
  const prevK = prevDateOf(ex.id, k), prevSets = lastTime(ex.id, k, g);
  return { k, day, item, g, ex, today, bySlot, n, dkey, drafts, prevK, prevSets, idx, total: day.items.length };
}

// Suggested values for a row that isn't done yet:
// what you typed → same set last time → the closest finished set above it today → last set last time.
// (v0.31, like Training β: a row that has its own set from last time keeps it when you tick the set above;
// only a row with nothing of its own copies the set above.)
function suggest(m, i) {
  if (m.drafts[i]) return m.drafts[i];
  const own = sameSet(i, m.prevSets);
  if (own) return { w: W(own.weight), r: String(own.reps) };
  for (let j = i - 1; j >= 0; j--) if (m.bySlot[j]) return { w: W(m.bySlot[j].weight), r: String(m.bySlot[j].reps) };
  const p = m.prevSets[m.prevSets.length - 1];
  return p ? { w: W(p.weight), r: String(p.reps) } : { w: '', r: '' };
}

function logBodyHTML(m) {
  const { ex, bySlot, n, prevK, prevSets } = m;
  const k = m.k, prs = setPRs(ex.id, k, m.today), gs = groups(k);
  // Opening an exercise (not swiping between them, not a redraw): Last time and the set rows land one by one, like β
  const from = lastViewKey.split(':')[1];
  const land = o => (from === 'log' || from === 'dlog' || from === 'history' || reduceMotion() ? '' : ` land" style="--o:${o}`);
  let rows = '';
  for (let i = 0; i < n; i++) {
    const s = bySlot[i];
    const v = s ? { w: W(s.weight), r: String(s.reps) } : suggest(m, i);
    const just = s && state.justTicked === s.id;
    const pr = s && prs[s.id];
    rows += `<div class="setrow ${s ? 'done' : ''} ${pr ? 'pr' : ''} ${just ? 'just' : ''} ${state.newRow === i ? 'new' : ''} ${!s && state.justUnticked === i ? 'unjust' : ''}${land(i + 1)}" data-i="${i}">
      ${pr ? `<span class="pr-chip" aria-label="${pr.best ? 'Best ever' : 'Beat last time'}: ${esc(pr.chip)}">${pr.best ? ICON_TROPHY_S : ''}${esc(pr.chip)}</span>` : ''}
      <span class="sn">${i + 1}</span>
      <input class="w" readonly inputmode="none" tabindex="-1" autocomplete="off" aria-label="Set ${i + 1} weight in ${U()}" value="${esc(v.w)}" placeholder="${U()}">
      <input class="r" readonly inputmode="none" tabindex="-1" autocomplete="off" aria-label="Set ${i + 1} reps" value="${esc(v.r)}" placeholder="reps">
      <button class="check" aria-label="${s ? 'Undo' : 'Complete'} set ${i + 1}">${just ? burstHTML(pr ? 'pr' : '', pr ? 10 : 8) : ''}<span class="ring">${s ? ICON_CHECK : ''}</span></button>
    </div>`;
  }
  const canMinus = n > 0 && !bySlot[n - 1];
  const vid = ytId(ex.video);
  // Finish (this page's workout): on its last exercise, or once all its planned sets are done
  const lastOfWorkout = !m.day.items.some((it, j) => j > m.idx && it.w === m.g);
  // (opened from History: no Finish or History here, since those lead to screens that belong to Today)
  const fromHist = state.views[state.tab] === 'dlog';
  const showFinish = !fromHist && (canFinish(k, m.g) || (k === todayKey() && !isFinished(k, m.g))) && (lastOfWorkout || setsLeft(k, m.g) === 0);
  const gname = gs.length > 1 && m.g !== OTHER ? ((gs.find(x => x.id === m.g) || {}).name || 'workout') : 'workout';
  const isLast = m.idx === m.total - 1;
  return `
    <div class="eyebrow">${k !== todayKey() ? fmtShort(k) + ' · ' : ''}Exercise ${m.idx + 1} of ${m.total}${gs.length > 1 ? ' · ' + esc((gs.find(x => x.id === m.g) || {}).name || '') : ''}</div>
    <div class="large-title">${esc(ex.name)}</div>
    <${fromHist ? 'div' : 'button'} class="lastbar${fromHist ? ' still' : ''}" id="history">
      <span class="main"><span class="lb-label">${prevK ? `Last time · ${fmtShort(prevK)}` : 'Last time'}</span>
      ${prevK ? `<span class="lb-sets${land(0)}">${numText(setsCompact(prevSets), 'heavy')}</span>` : '<span class="lb-sets none">No earlier sessions</span>'}</span>
      ${fromHist ? '' : `<span class="lb-more">History <span class="chev">${ICON_CHEV}</span></span>`}
    </${fromHist ? 'div' : 'button'}>
    ${ex.note ? `<button class="note-row" id="noteBtn" aria-label="Note: ${esc(ex.note)}. Tap to edit">${ICON_NOTE}<span class="note-t">${esc(ex.note)}</span></button>` : ''}
    <div class="log-acts">${ex.note ? '' : `<button class="note-add" id="noteBtn">${ICON_NOTE}Add a note</button>`}
      <button class="note-add" id="swapBtn" aria-label="Swap ${esc(ex.name)} for another exercise" ${m.today.length ? 'disabled' : ''}>${ICON_SWAP}Swap</button></div>
    ${ex.instructions || vid ? `<details class="instr"><summary>Instructions</summary>
      ${ex.instructions ? `<div class="instr-text">${esc(ex.instructions)}</div>` : ''}
      ${vid ? `<a href="https://www.youtube.com/watch?v=${vid}" target="_blank" rel="noopener">Watch video on YouTube ↗</a>` : ''}
    </details>` : ''}
    <div class="group">
      <div class="sets-head"><span>Set</span><span>${U()}</span><span>Reps</span><span></span></div>
      ${rows || '<div class="empty">No sets planned.</div>'}
    </div>

    <div class="stepper glass">
      <button id="minus" aria-label="Remove a set" ${canMinus ? '' : 'disabled'}>−</button>
      <span>${plural(n, 'set')}</span>
      <button id="plus" aria-label="Add a set">+</button>
    </div>
    ${showFinish ? `<button class="primary go-finish finish-btn" id="finishHere">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 18, 2.6)}&nbsp;Finish ${esc(gname)}</button>` : ''}
    ${isLast ? `<button class="btn-tinted" id="addMore" ${showFinish ? '' : 'style="margin-top:22px"'}>${ICON_PLUS} Add exercise</button>` : ''}`;
}

// Page dots: one per exercise. Tap one to jump there.
function dotsHTML(k, current) {
  const items = dayOf(k).items;
  if (items.length < 2) return '';
  return `<div class="pdots glass" role="tablist">${items.map((it, i) => `<button class="pdot ${i === current ? 'on' : ''}" data-page="${i}" aria-label="Exercise ${i + 1}"></button>`).join('')}</div>`;
}
function pageHTML(k, i) {
  const items = dayOf(k).items;
  if (i < 0 || i >= items.length) return null;   // nothing past the last exercise: it just bounces
  return logBodyHTML(logModel(k, i));
}
function goPage(k, i, slide) {
  const items = dayOf(k).items;
  if (i < 0 || i >= items.length) return;
  go(isLogView() ? state.views[state.tab] : 'log', { logExId: items[i].exId, logG: items[i].w, slide });
}
function pagerShell(k, i, body) {
  return `
    <header class="nav">${backBtn(fmtShort(k))}<span class="spacer"></span><span id="timerSlot">${timerHTML(k, state.logG)}</span></header>
    <div class="swipe-area" id="swipeArea"><div class="pager" id="pager"><div class="slide-wrap ${state.slide ? 'from-' + state.slide : ''}">${body}</div></div></div>
    ${dotsHTML(k, i)}`;
}
function wirePager(k, i) {
  state.slide = null;
  $('back').onclick = () => go(backOf(state.views[state.tab]) || 'day');
  wireTimer(k, state.logG);
  app.querySelectorAll('[data-page]').forEach(b => b.onclick = () => { const j = Number(b.dataset.page); if (j !== i) goPage(k, j, j > i ? 'right' : 'left'); });
  const pager = $('pager');
  swipePager($('swipeArea'), pager, {
    peek: dir => pageHTML(k, i + dir),
    peekTop: () => Math.max(0, -pager.getBoundingClientRect().top + 56),
    commit: dir => goPage(k, i + dir, null),
  });
}

// Tick or untick set row i of the exercise on page idx (β's toggle). Returns 'undone', { bad, w, r } when a field is empty,
// or the new set. The first set of a workout today starts that workout's timer; sets carry their workout (`w`).
function toggleSet(k, idx, i) {
  const m = logModel(k, idx); if (!m) return null;
  const done = m.bySlot[i];
  if (done) {
    haptic();
    m.drafts[i] = { w: W(done.weight), r: String(done.reps) };
    if (done.v) state.keptVideos[m.dkey + '|' + i] = done.v;      // untick + tick again keeps its videos (β)
    data.sets = data.sets.filter(s => s.id !== done.id);
    return 'undone';
  }
  const v = suggest(m, i), w = parseW(v.w), r = parseR(v.r);
  if (isNaN(w) || isNaN(r)) { haptic('error'); return { bad: true, w: isNaN(w), r: isNaN(r) }; }
  haptic('impact');
  const newSet = { id: uid(), exId: m.ex.id, date: k, slot: i, weight: fromU(w), reps: r, ts: Date.now(), w: m.g };
  const kv = state.keptVideos[m.dkey + '|' + i];
  if (kv) { newSet.v = kv; delete state.keptVideos[m.dkey + '|' + i]; }
  // the first set of a workout today starts its timer
  setSession(k, m.g, sessionOf(k, m.g) || (k === todayKey() ? { start: Date.now() } : null));
  data.sets.push(newSet);
  const it = ensureDay(k).items.find(x => x.exId === m.ex.id && x.w === m.g);
  if (it && i + 1 > (it.sets || 0)) it.sets = i + 1;
  state.justTicked = newSet.id;
  delete m.drafts[i];
  // A PR shows in its own row (orange numbers and a chip); no pop-up since v0.31, like Training β
  const newPR = !!setPRs(m.ex.id, k, [newSet])[newSet.id];
  if (newPR) setTimeout(() => haptic('success'), 140);
  if (k === todayKey() && !isFinished(k, m.g)) {
    const total = Math.max(it ? it.sets || 0 : 0, m.n), doneNow = gSets(m.ex.id, k, m.g).length;
    if (total >= 2 && doneNow < total) startRest(m.ex.id); else stopRest();   // last set of this exercise: off
    if (setsLeft(k, m.g) === 0 && !newPR) {
      setTimeout(() => haptic('success'), 140);
      toast(`<span class="tic" style="background:var(--green-soft);color:var(--green)">${ICON_OK}</span><span>All planned sets done<small>Finish the workout when you're ready</small></span>`);
    }
  }
  return newSet;
}

function renderLog() {
  const k = state.selected;
  // The page: the exercise in the workout asked for, or the workout it was logged in first
  let idx = dayOf(k).items.findIndex(it => it.exId === state.logExId && it.w === state.logG);
  if (idx < 0) { const j = logStart(state.logExId, k); idx = j == null ? -1 : j; }
  const m = idx >= 0 && logModel(k, idx);
  if (!m) return go('day');
  state.logG = m.g;
  const { ex, bySlot, n, drafts } = m;
  const item = new Proxy({}, { get: (_, p) => realItem()[p], set: (_, p, v) => { realItem()[p] = v; return true; } });
  function realItem() { return ensureDay(k).items.find(it => it.exId === ex.id && it.w === m.g); }
  app.innerHTML = pagerShell(k, idx, logBodyHTML(m));
  wirePager(k, idx);

  const changed = () => { save(); state.pending = null; render(); };
  if ($('finishHere')) $('finishHere').onclick = () => openFinish(k, m.g);
  if ($('addMore')) $('addMore').onclick = () => { haptic(); openSheet({ type: 'addEx', k, g: m.g, q: '' }); };   // it goes in this page's workout
  $('swapBtn').onclick = () => { haptic(); openSheet({ type: 'addEx', k, g: m.g, swapping: ex.id, q: '' }); };
  if (state.views[state.tab] === 'log') $('history').onclick = () => go('history', { histBack: 'log' });
  $('noteBtn').onclick = () => openSheet({ type: 'note', exId: ex.id });
  $('plus').onclick = () => { haptic(); item.sets = n + 1; state.newRow = n; changed(); };   // the new row grows in
  $('minus').onclick = () => {
    if (!(n > 0 && !bySlot[n - 1])) return;
    haptic();
    collapseOut(app.querySelector(`#pager .setrow[data-i="${n - 1}"]`), () => { item.sets = n - 1; delete drafts[n - 1]; save(); });   // the last row folds away first
  };

  app.querySelectorAll('#pager .setrow').forEach(row => {
    const i = Number(row.dataset.i);
    const wIn = row.querySelector('.w'), rIn = row.querySelector('.r');
    const done = bySlot[i];
    [wIn, rIn].forEach(inp => {
      // Tapping a field opens the app's number pad (the field itself never takes focus, so no iPhone keyboard)
      inp.addEventListener('pointerdown', e => { e.preventDefault(); padOpen(ex.id, i, inp === wIn ? 'w' : 'r'); });
      inp.addEventListener('focus', () => { inp.blur(); padOpen(ex.id, i, inp === wIn ? 'w' : 'r'); });
      inp.addEventListener('input', () => {
        inp.classList.remove('bad');
        if (!done) drafts[i] = { w: wIn.value, r: rIn.value };
      });
      // Editing a finished set saves the change when you leave the field
      if (done) inp.addEventListener('change', () => {
        const w = parseW(wIn.value), r = parseR(rIn.value);
        if (isNaN(w) || isNaN(r)) { render(); return; }
        const now = setsOf(ex.id, k).find(s => s.id === done.id);   // (sync may have replaced it since this was drawn)
        if (now) { now.weight = fromU(w); now.reps = r; save(); }
      });
    });
    row.querySelector('.check').onclick = () => {
      // The pad moves on to the next set's weight, or closes after the last set (like Training β).
      // A tick that can't log (an empty field) keeps the pad where it is, on the field to fill in.
      if (np) {
        padCommit();
        if (np.i === i) {
          np.fresh = true;
          if (!done && !isNaN(parseW(wIn.value)) && !isNaN(parseR(rIn.value))) { if (i + 1 < n) np = { ...np, i: i + 1, field: 'w' }; else padClose(); }
        }
      }
      const res = toggleSet(k, idx, i);
      if (res === 'undone') { state.justUnticked = i; return changed(); }
      if (res && res.bad) {
        [[res.w, wIn], [res.r, rIn]].forEach(([b, el]) => { if (b) { el.classList.add('bad'); setTimeout(() => el.classList.remove('bad'), 550); } });
        return;
      }
      changed();
    };
  });
}

/* ================= Number pad for weight and reps =================
   The iPhone keyboard in a web app always comes with a bar of arrows and ✓, and guesses at AutoFill.
   So the set fields don't open it: tapping one slides up this pad instead. The fields stay real <input>s
   (readonly, never focused), and every change goes through their normal 'input' / 'change' events. */
let np = null;   // { exId, g (its workout), i, field: 'w' | 'r', fresh }
const padInput = () => np && app.querySelector(`#pager .setrow[data-i="${np.i}"] .${np.field}`);
const padRows = () => app.querySelectorAll('#pager .setrow').length;
function padEl() {
  let el = $('numpad');
  if (!el) {
    el = document.createElement('div'); el.id = 'numpad'; el.className = 'glass'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Number pad');
    document.body.appendChild(el);
    el.addEventListener('pointerdown', e => e.preventDefault());       // keeps taps on the pad from stealing anything
    // (the path, not e.target: on iPhone the tap lands on a haptic label that steps out of the key while it's handled)
    el.addEventListener('click', e => { if (padDragged) return; const b = e.composedPath().find(n => n.dataset && n.dataset.k); if (b) padKey(b.dataset.k); });
    padSwipe(el);
  }
  return el;
}
/* Pull the pad down to put it away (β: past 70 pt, or a flick). It follows the finger down and barely moves up; only the pad
   moves, never the page under it (pull-to-close ignores touches on the pad). It keeps its contents while it slides away. */
let padDragged = false;
function padSwipe(el) {
  let d = null;
  el.addEventListener('touchstart', e => {
    if (e.touches.length > 1 || !np) { d = null; return; }
    const t = e.touches[0];
    d = { y: t.clientY, dy: 0, on: false, ly: t.clientY, lt: performance.now(), v: 0 };
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    e.preventDefault();   // the page under the pad never scrolls or pulls from here
    if (!d) return;
    const t = e.touches[0], now = performance.now();
    d.dy = t.clientY - d.y;
    if (!d.on) { if (Math.abs(d.dy) < 10) return; d.on = true; padDragged = true; el.style.transition = 'none'; }
    d.v = (t.clientY - d.ly) / Math.max(1, now - d.lt); d.ly = t.clientY; d.lt = now;
    el.style.transform = `translateY(${(d.dy > 0 ? d.dy : d.dy / 8).toFixed(1)}px)`;
  }, { passive: false });
  const end = () => {
    if (!d) return;
    const was = d; d = null;
    if (!was.on) return;
    setTimeout(() => { padDragged = false; }, 50);   // after the key's own click
    // (an iPhone flick: where it would glide to, about half a second of its speed)
    const close = was.dy > 70 || was.dy + Math.max(0, was.v) * 500 > 200;
    el.style.transition = ''; el.style.transform = '';   // the pad's own spring takes it back, or slides it away from here
    if (close && np) { haptic('select'); padClose(); }
  };
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', end);
}
function padOpen(exId, i, field) {
  const was = np;
  if (was && (was.i !== i || was.field !== field)) padCommit();
  np = { exId, g: state.logG, i, field, fresh: true };
  if (!was) haptic();
  padDraw();
  const el = padEl();
  if (!el.classList.contains('on')) { el.classList.remove('off'); void el.offsetWidth; el.classList.add('on'); document.body.classList.add('np-open'); }
  padReveal();
}
function padClose() {
  if (!np) return;
  padCommit();
  padHide();
}
// Away without saving what's in the field
function padHide() {
  np = null;
  document.body.classList.remove('np-open');
  const el = $('numpad'); if (el) { el.classList.remove('on'); el.classList.add('off'); }
  app.querySelectorAll('.setrow input.active').forEach(x => x.classList.remove('active', 'fresh'));
}
// Leaving a field: a finished set saves its edited numbers (the field's own 'change' handler)
function padCommit() { const inp = padInput(); if (inp && inp.dataset.dirty) { delete inp.dataset.dirty; inp.dispatchEvent(new Event('change')); } }
// Keep the field you're typing in visible above the pad
function padReveal() {
  const inp = padInput(), el = $('numpad'); if (!inp || !el) return;
  const row = inp.closest('.setrow').getBoundingClientRect(), limit = window.innerHeight - el.offsetHeight - 14;
  if (row.bottom > limit) window.scrollBy({ top: row.bottom - limit, behavior: reduceMotion() ? 'auto' : 'smooth' });
  else if (row.top < 70) window.scrollBy({ top: row.top - 70, behavior: reduceMotion() ? 'auto' : 'smooth' });
}
const STEP = () => (isImp() ? 5 : 2.5);
function padSet(v) {
  const inp = padInput(); if (!inp) return;
  inp.value = v; inp.dataset.dirty = '1';
  inp.classList.remove('bad');
  inp.dispatchEvent(new Event('input'));
}
function padKey(k) {
  const inp = padInput(); if (!np || !inp) return padClose();
  const isW = np.field === 'w';
  let v = np.fresh ? '' : inp.value;
  if (k === 'done') return padClose();
  if (k === 'next') return padNext();
  if (k === 'w' || k === 'r') return padOpen(np.exId, np.i, k);
  haptic();
  if (k === 'plus' || k === 'minus') {
    const cur = isW ? parseW(inp.value) : parseR(inp.value), base = isNaN(cur) ? 0 : cur;
    const next = Math.max(0, base + (k === 'plus' ? 1 : -1) * (isW ? STEP() : 1));
    padSet(isW ? String(Math.round(next * 100) / 100) : String(Math.max(isW ? 0 : 1, Math.round(next))));
    np.fresh = false; return padDraw();
  }
  if (k === 'back') v = v.slice(0, -1);
  else if (k === '.') { if (!isW || v.includes('.')) return; v = (v || '0') + '.'; }
  else { if (v === '0') v = ''; if (v.replace('.', '').length >= (isW ? 5 : 3) || (v.includes('.') && v.split('.')[1].length >= 2)) return; v += k; }
  np.fresh = false;
  padSet(v);
  padDraw();
}
// Weight → reps of the same set → weight of the next set → … → done
function padNext() {
  if (np.field === 'w') return padOpen(np.exId, np.i, 'r');
  if (np.i + 1 < padRows()) return padOpen(np.exId, np.i + 1, 'w');
  padClose();
}
function padDraw() {
  if (!np) return;
  const el = padEl(), inp = padInput(), isW = np.field === 'w';
  app.querySelectorAll('.setrow input.active').forEach(x => x.classList.remove('active', 'fresh'));
  if (inp) inp.classList.add('active'), inp.classList.toggle('fresh', np.fresh && !!inp.value);
  const last = np.field === 'r' && np.i + 1 >= padRows();
  const shown = inp && inp.value ? `${esc(inp.value)}<small>${isW ? U() : (inp.value === '1' ? 'rep' : 'reps')}</small>` : `<span class="ph">${isW ? U() : 'reps'}</span>`;
  // Typing only changes the number shown; the keys are redrawn only when the field (or what Next does) changes
  const sig = `${np.i}|${np.field}|${last}|${U()}`, num = el.querySelector('.np-num');
  if (el.dataset.sig === sig && num) { num.innerHTML = shown; return; }
  el.dataset.sig = sig;
  const key = (k, label, cls = '') => `<button class="npk ${cls}" data-k="${k}" aria-label="${label}">${label}</button>`;
  el.innerHTML = `
    <div class="np-top"><span class="np-where">Set ${np.i + 1}</span>
      <span class="np-seg" role="tablist"><button class="${isW ? 'on' : ''}" data-k="w" role="tab" aria-selected="${isW}">${U()}</button><button class="${isW ? '' : 'on'}" data-k="r" role="tab" aria-selected="${!isW}">Reps</button></span>
      <button class="np-next" data-k="next">${last ? 'Done' : np.field === 'w' ? 'Reps ›' : 'Next set ›'}</button></div>
    <div class="np-val"><button class="np-step" data-k="minus" aria-label="Minus ${isW ? STEP() + ' ' + U() : '1 rep'}">−${isW ? STEP() : 1}</button>
      <span class="np-num" aria-live="polite">${shown}</span>
      <button class="np-step" data-k="plus" aria-label="Plus ${isW ? STEP() + ' ' + U() : '1 rep'}">+${isW ? STEP() : 1}</button></div>
    <div class="np-keys">${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => key(d, d)).join('')}
      ${isW ? key('.', '.', 'fn') : `<button class="npk fn" data-k="done" aria-label="Hide number pad">${svg('<path d="M6 9l6 6 6-6"/>', 22, 2.4)}</button>`}${key('0', '0')}
      <button class="npk fn" data-k="back" aria-label="Delete">${svg('<path d="M21 6H9l-6 6 6 6h12z"/><path d="M17 10l-4 4M13 10l4 4"/>', 22, 1.9)}</button></div>`;
}
// Called after every screen draw: the pad follows the redrawn fields, or closes if you left the exercise
function padAfterRender() {
  if (!np) return;
  if (!isLogView() || state.logExId !== np.exId || state.logG !== np.g || state.sheet || !padInput()) {
    padClose(); return;
  }
  padDraw();
}
// Tapping anywhere outside the pad and the set fields puts the pad away
document.addEventListener('pointerdown', e => {
  if (!np || e.target.closest('#numpad, .setrow input, .check, #sheet')) return;
  padClose();
}, true);
// A hardware keyboard still works
document.addEventListener('keydown', e => {
  if (!np || e.metaKey || e.ctrlKey) return;
  const map = { Backspace: 'back', Enter: 'next', Tab: 'next', Escape: 'done', ',': '.', '.': '.', ArrowUp: 'plus', ArrowDown: 'minus' };
  const k = /^[0-9]$/.test(e.key) ? e.key : map[e.key];
  if (k) { e.preventDefault(); padKey(k); }
});

/* ================= Personal records ================= */
// A day's best set is a PR when its estimated 1RM beats every earlier day for that exercise.
// (Your very first session of an exercise doesn't count, otherwise everything would be a PR.)
function prevBest(exId, k, src = data.sets) {
  let b = null;
  for (const s of exSets(exId, src)) { if (s.date >= k) break; b = Math.max(b || 0, e1rm(s)); }   // oldest first, so stop at day k
  return b;
}
function prFor(exId, k, src = data.sets) {
  const ss = setsOf(exId, k, src); if (!ss.length) return null;
  const pb = prevBest(exId, k, src); if (pb === null) return null;
  const best = ss.reduce((a, b) => (e1rm(b) > e1rm(a) ? b : a));
  return e1rm(best) > pb + 1e-6 ? { set: best, prev: pb, now: e1rm(best) } : null;
}
/* PRs per set (v0.31, the same rule as Training β, 2026-11-20): set N that beats set N of the last session of that exercise
   is a PR, even when another set that day has a higher estimated 1RM. Beating = heavier with at least as many reps, more reps
   at least as heavy, or heavier with fewer reps when the estimated 1RM went up. The day's best ever (prFor) also gets a
   trophy. Checked against β's own test cases (dev/test-shared.py). History and charts still mark best-ever sets only. */
function beatsSet(s, p) {
  const dw = s.weight - p.weight, eps = 0.01;
  if (dw > eps) return s.reps >= p.reps || e1rm(s) > e1rm(p) + 1e-6;
  return dw >= -eps && s.reps > p.reps;
}
// What a PR beat, for its chip: "+2.5 kg" heavier, "+1 rep" at the same weight, otherwise "PR"
function chipText(s, b) {
  const dw = toU(s.weight) - toU(b.weight);
  if (dw > 0.04) return `+${fmtW(Math.round(dw * 10) / 10)} ${U()}`;
  if (Math.abs(dw) <= 0.04 && s.reps > b.reps) { const n = s.reps - b.reps; return `+${n} ${n === 1 ? 'rep' : 'reps'}`; }
  return 'PR';
}
// The best-ever set's chip: against the best set before that day
function prChip(exId, k, src = data.sets) {
  const pr = prFor(exId, k, src); if (!pr) return null;
  let best = null;
  for (const s of exSets(exId, src)) { if (s.date >= k) break; if (!best || e1rm(s) > e1rm(best)) best = s; }
  return best ? chipText(pr.set, best) : 'PR';
}
// The PR sets among `sets` (one exercise on day k): { setId: { chip, best, beat } }
function setPRs(exId, k, sets) {
  const out = {};
  if (!sets.length) return out;
  if (prevDateOf(exId, k)) {
    const d = dayOf(k), last = new Map();   // workout → its sets last time
    for (const s of sets) {
      const g = groupOf(s, d) ?? OTHER;
      if (!last.has(g)) last.set(g, lastTime(exId, k, g));
      const p = sameSet(s.slot, last.get(g));
      if (p && beatsSet(s, p)) out[s.id] = { chip: chipText(s, p), best: false, beat: p };
    }
  }
  const pr = prFor(exId, k);
  if (pr && sets.some(s => s.id === pr.set.id)) {
    const chip = prChip(exId, k);
    if (chip) out[pr.set.id] = { chip, best: true, beat: out[pr.set.id] ? out[pr.set.id].beat : null };
  }
  return out;
}
const ICON_TROPHY = svg('<path d="M8 4h8v5a4 4 0 0 1-8 0V4z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4v3h-4z"/>', 18, 2);
const ICON_TROPHY_S = svg('<path d="M8 4h8v5a4 4 0 0 1-8 0V4z" fill="currentColor"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4v3h-4z"/>', 12, 2.6);
const ICON_UP = svg('<path d="M12 19V5M6 11l6-6 6 6"/>', 16, 2.6);
const ICON_FLAME =svg('<path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.3 2.4-5.4 3.6-8.3.4 1.6 1.3 2.7 2.4 3.3.2-2.7 1.4-5.2 3.4-6.8-.3 2.8.8 4.6 2.2 6.4 1 1.3 1.4 2.6 1.4 4.3 0 4.4-2.6 7.3-6.5 7.3z" fill="currentColor" stroke="none"/>', 10, 0);

/* ================= Rows leaving =================
   What was removed changes in the data right away (`change`); its row folds shut (height, fade, a slight shrink) before the screen
   is redrawn without it, instead of vanishing. Several can fold at once (quick deletes in a row): one redraw when the last is done. */
let collapsing = 0;
function collapseOut(el, change) {
  if (el && el.classList.contains('collapsing')) return;   // tapped again while it's going
  change();
  if (!el || reduceMotion()) return render();
  collapsing++;
  el.style.height = el.offsetHeight + 'px'; el.style.overflow = 'hidden';
  void el.offsetHeight;
  el.classList.add('collapsing'); el.style.height = '0px';
  setTimeout(() => { if (--collapsing) return; if (dragLive) bgRender(); else render(); }, 300);
}
// A delete that takes logged sets along asks once more, on the button itself; after 3 seconds it's a trash can again (β)
let armT = 0;
function arm(key, redraw = render) {
  haptic('warn');
  state.pending = key;
  clearTimeout(armT);
  armT = setTimeout(() => { if (state.pending === key) { state.pending = null; bgRender(); } }, 3000);
  redraw();
}

/* ================= Toast ================= */
function toast(html) {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'glass'; t.setAttribute('role', 'status'); t.onclick = () => t.classList.remove('show'); document.body.appendChild(t); }
  t.innerHTML = html;
  void t.offsetWidth;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 2800);
}

/* ================= Rest stopwatch ================= */
// Ticking a set of an exercise with 2+ sets starts a stopwatch that counts up, so you can see how long you've rested.
// The next ticked set restarts it; ticking that exercise's last set turns it off.
let rest = (() => { try { return JSON.parse(localStorage.getItem('tt.rest')); } catch (e) { return null; } })();
let restTick = null;
const saveRest = () => { try { rest ? localStorage.setItem('tt.rest', JSON.stringify(rest)) : localStorage.removeItem('tt.rest'); } catch (e) {} };
function startRest(exId) { rest = { start: Date.now(), exId, date: todayKey() }; saveRest(); renderRest(); }
function stopRest() { rest = null; saveRest(); renderRest(); }
function renderRest() {
  let el = $('rest');
  if (!el) { el = document.createElement('div'); el.id = 'rest'; document.body.appendChild(el); }
  clearInterval(restTick);
  document.body.classList.toggle('rest-on', !!rest);
  if (!rest) { el.classList.remove('on'); return; }
  const ex = exById(rest.exId);
  el.innerHTML = `<div class="rest-in glass"><div class="rest-mid"><span class="lbl">Rest</span><span class="t" id="restT"></span>${ex ? `<span class="rest-ex">${esc(ex.name)}</span>` : ''}</div>
    <button id="rSkip" aria-label="Stop rest stopwatch">${ICON_X}</button></div>`;
  el.classList.add('on');
  $('rSkip').onclick = () => stopRest();
  const tick = () => { const t = $('restT'); if (!rest || !t) return; const v = fmtDur(Date.now() - rest.start); if (t.textContent !== v) t.textContent = v; };
  tick();
  restTick = setInterval(tick, 500);
}

/* ================= Workout summary ================= */
// The change of the best set's estimated 1RM, in %. Bodyweight sets are logged at 0 kg, where that is 0: they compare
// their most reps, and going from no weight to some counts as +100%.
function deltaPct(old, now) {
  const most = f => [Math.max(...old.map(f)), Math.max(...now.map(f))];
  let [a, b] = most(e1rm);
  if (a <= 0) [a, b] = b > 0 ? [1, 2] : most(s => s.reps);
  return a > 0 ? Math.round((b - a) / a * 100) : 0;
}
// A workout's summary (`g`), or the whole day's (no `g`). PRs and "last time" are per exercise, as everywhere (β's summary).
function summary(k, g) {
  const d = dayOf(k), one = g !== undefined && g !== null;
  const ss = (one ? groupSets(k, g) : setsOn(k)).slice().sort((a, b) => a.ts - b.ts);
  // the day's order first, then anything else logged that day
  const exIds = [];
  for (const id of [...d.items.filter(i => !one || i.w === g).map(i => i.exId), ...ss.map(s => s.exId)])
    if (!exIds.includes(id) && ss.some(s => s.exId === id) && exById(id)) exIds.push(id);
  const mineOf = id => (one ? gSets(id, k, g) : setsOf(id, k));
  const exercises = exIds.map(id => {
    const mine = mineOf(id), best = mine.reduce((a, b) => (e1rm(b) > e1rm(a) ? b : a));
    const pk = prevDateOf(id, k), delta = pk ? deltaPct(setsOf(id, pk), mine) : null;   // null = first time
    return { id, name: exById(id).name, sets: mine.length, best, delta };
  });
  // Per exercise: its best-ever set (trophy) and the sets that beat the same set last time
  const prs = exIds.map(id => {
    const mine = mineOf(id), marks = setPRs(id, k, mine);
    const prSets = mine.filter(s => marks[s.id]);
    if (!prSets.length) return null;
    const top = prSets.reduce((a, b) => (e1rm(b) > e1rm(a) ? b : a));
    const bestSet = prSets.find(s => marks[s.id].best);
    const bp = bestSet ? prFor(id, k) : null;
    const ups = prSets.filter(s => !marks[s.id].best).map(s => ({ n: s.slot + 1, chip: marks[s.id].chip }));
    return { id, name: exById(id).name, set: bestSet || top, best: bp ? { now: bp.now, prev: bp.prev } : null, ups };
  }).filter(Boolean);
  const so = one ? sessionOf(k, g) : null;
  const durationMs = one ? (so && so.end != null ? so.end - so.start : null) : isFinished(k) ? dayDuration(k) : null;
  const gr = one ? groups(k).find(x => x.id === g) : null;
  return { title: gr ? gr.name : d.workouts.length ? d.workouts.map(w => w.name).join(' + ') : 'Custom workout',
           durationMs, sets: ss.length, volumeKg: ss.reduce((a, s) => a + s.weight * s.reps, 0), exercises, prs };
}
function renderSummary() {
  const k = state.sumDate || state.selected, g = state.sumG == null ? undefined : state.sumG;
  const sum = summary(k, g);
  if (!sum.sets && sum.durationMs == null) return go('day');
  const rows = sum.exercises.map(x => {
    const delta = x.delta == null ? '<span class="delta same">First time</span>'
      : x.delta > 0 ? `<span class="delta up">▲ ${x.delta}%</span>` : x.delta < 0 ? `<span class="delta down">▼ ${-x.delta}%</span>` : '<span class="delta same eq" aria-label="Same as last time">=</span>';
    return cell({ attrs: `data-sx="${x.id}"`, main: esc(x.name), sub: numText(`${plural(x.sets, 'set')} · best ${setTxt(x.best)}`), detail: delta });
  }).join('');
  const isToday = k === todayKey(), n = sum.exercises.length;
  app.innerHTML = `
    <header class="nav">${backBtn('Day')}</header>
    <div class="sum-hero">
      <div class="sum-check">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 38, 2.8)}${burstHTML('big', 14)}</div>
      <div class="large-title">${isToday ? 'Workout complete' : 'Workout summary'}</div>
      <div class="day-sub">${esc(sum.title)} · ${fmtLong(k)}</div>
    </div>
    <div class="stat-row two-by-two">
      <div class="stat"><div class="stat-n">${sum.durationMs != null ? fmtMins(sum.durationMs) : '–'}</div><div class="stat-l">duration</div></div>
      <div class="stat"><div class="stat-n">${sum.sets}</div><div class="stat-l">sets</div></div>
      <div class="stat"><div class="stat-n hero">${Math.round(toU(sum.volumeKg)).toLocaleString('en-GB')}</div><div class="stat-l">${U()} lifted</div></div>
      <div class="stat"><div class="stat-n">${n}</div><div class="stat-l">${n === 1 ? 'exercise' : 'exercises'}</div></div>
    </div>
    ${sum.prs.length ? `<div class="section">Personal records</div><div class="group">${sum.prs.map(({ id, name, set, best, ups }) => {
      const up = ups.map(u => `set ${u.n} ${u.chip}`);
      return `<button class="cell" data-sx="${id}"><span class="lead-ic">${best ? ICON_TROPHY : ICON_UP}</span>
      <span class="main"><div>${esc(name)}</div>${best ? `<div class="sub">Est. 1RM ${fmtStat(toU(best.now), 'e1rm')} ${U()} · up ${fmtStat(toU(best.now - best.prev), 'e1rm')} ${U()}</div>` : ''}${up.length ? `<div class="sub">${best ? 'Also ' : 'Beat last time: '}${esc(up.join(', '))}</div>` : ''}</span>
      <span class="detail nt-wrap">${numText(setTxt(set), 'heavy g-pr')}</span><span class="chev">${ICON_CHEV}</span></button>`; }).join('')}</div>` : ''}
    ${n ? `<div class="section">Exercises</div><div class="group">${rows}</div>
      <div class="footnote">Arrows compare each exercise's best set (estimated 1RM) with the last time you did it.</div>` : ''}
    <button class="primary" id="sumDone" style="margin-top:24px">Done</button>`;
  $('back').onclick = () => go('day');
  $('sumDone').onclick = () => go('day');
  // An exercise opens its History on top (β); closing it comes back here
  app.querySelectorAll('[data-sx]').forEach(b => b.onclick = () => { haptic('select'); go('history', { logExId: b.dataset.sx, histBack: 'summary' }); });
}

/* ================= Finger-following swipe ================= */
// The target moves with your finger (you can pause mid-swipe); the neighbouring page peeks in from the side.
// Let go past ~30% of the width, or flick, to turn the page; otherwise it springs back.
function swipePager(surface, target, opts) {
  // Pages are numbered from the one on screen: 0, next 1, 2, …, previous -1, -2, … (opts.peek(n) draws page n, or null at
  // the end; opts.commit(n) moves to it). The row of pages follows your finger; quick swipes in a row go on to further pages.
  // s: the swipe your finger is doing. moving: the row still gliding after you let go ({ page, timer }).
  // Like an iPhone pager, touching while it glides catches it right where it is and you carry on from there; the screen is
  // only redrawn for the new page once everything has come to rest (redrawing under a moving finger made it jump).
  let s = null, moving = null, noTapUntil = 0;
  const ease = 'transform .5s var(--ease-soft)';
  const ready = {}, shown = new Map();
  const prep = n => {
    if (n in ready) return ready[n];
    const html = opts.peek(n);
    let p = null;
    if (html != null) {
      p = document.createElement('div');
      p.className = 'peek';
      p.setAttribute('aria-hidden', 'true');
      p.innerHTML = html;
      p.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    }
    return (ready[n] = p);
  };
  // The pages next to this one are built ahead of time, once the screen has settled, so a swipe starts moving on its very
  // first frame (building a page takes a few milliseconds, which would otherwise land right as your finger moves)
  const later = f => { const run = () => { if (!surface.isConnected || s) return; if (touching || performance.now() - lastScroll < 200) return setTimeout(run, 250); f(); }; setTimeout(run, 300); };
  later(() => { prep(1); later(() => prep(-1)); });
  // Page n in place beside this one (false if there's no such page)
  const has = n => {
    if (!n || shown.has(n)) return true;
    for (let i = Math.sign(n); i !== n; i += Math.sign(n)) if (!has(i)) return false;   // only next to pages that exist
    const p = prep(n); if (!p) return false;
    p.style.left = `calc(${n * 100}% + ${n * 16}px)`;
    p.style.top = (opts.peekTop ? opts.peekTop() : 0) + 'px';
    target.appendChild(p); shown.set(n, p);
    return true;
  };
  const lastPage = (sign, upTo) => { let n = 0; while (Math.abs(n) < upTo && has(n + sign)) n += sign; return n; };
  const clearPeeks = () => { shown.forEach(p => p.remove()); shown.clear(); };
  const xNow = () => { const tf = getComputedStyle(target).transform, M = window.DOMMatrix || window.WebKitCSSMatrix; return tf && tf !== 'none' && M ? new M(tf).m41 : 0; };
  surface.addEventListener('touchstart', e => {
    if (e.touches.length > 1 || e.target.closest('input, textarea, .chart, .grip')) { s = null; return; }
    const t = e.touches[0];
    s = { x: t.clientX, y: t.clientY, axis: null, pos: 0, base: 0, lx: t.clientX, lt: performance.now(), v: 0 };
    if (moving) {
      // Caught while gliding: hold it where it is (and this touch doesn't count as a tap on a moving page)
      clearTimeout(moving.timer); moving = null;
      s.base = s.pos = xNow();
      noTapUntil = Infinity;
    }
    target.style.transition = 'none';
    target.style.transform = `translateX(${s.base}px)`;
  }, { passive: true });
  surface.addEventListener('touchmove', e => {
    if (!s || dragLive) return;
    const t = e.touches[0];
    const fx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(fx) < 8 && Math.abs(dy) < 8) return;
      s.axis = s.base || Math.abs(fx) > Math.abs(dy) ? 'x' : 'y';   // a caught page stays a sideways swipe
    }
    if (s.axis !== 'x') return;
    e.preventDefault();
    const now = performance.now();
    s.v = (t.clientX - s.lx) / Math.max(1, now - s.lt); s.lx = t.clientX; s.lt = now;
    const W = target.offsetWidth + 16;
    let x = s.base + fx;
    const f = -x / W, sign = f > 0 ? 1 : -1, end = lastPage(sign, Math.ceil(Math.abs(f)));   // the furthest page there is that way
    if (Math.abs(f) > Math.abs(end)) x = -(end + (f - end) * 0.25) * W;                      // past it: rubber band
    s.pos = x;
    target.style.transform = `translateX(${x}px)`;
  }, { passive: false });
  const done = () => {
    if (!s) return;
    const st = s; s = null;
    if (noTapUntil === Infinity) noTapUntil = performance.now() + 400;
    if (st.axis !== 'x' && !st.base) return;
    const W = target.offsetWidth + 16, f = -st.pos / W;
    // A flick (still moving fast when you let go) goes on to the next page that way; otherwise it settles on the nearest
    // page, and from rest 30% of the width is enough to turn one
    const flick = Math.abs(st.v) > 0.45 && performance.now() - st.lt < 100 && Math.abs(st.pos - st.base) > 40;
    let page = flick ? (st.v < 0 ? Math.floor(f) + 1 : Math.ceil(f) - 1) : Math.round(f + (f > 0 ? 0.2 : f < 0 ? -0.2 : 0));
    page = page > 0 ? lastPage(1, page) : page < 0 ? lastPage(-1, -page) : 0;
    target.style.transition = ease;
    target.style.transform = `translateX(${-page * W}px)`;
    if (page) {
      haptic();
      const m = moving = { page, timer: setTimeout(() => { if (moving !== m) return; moving = null; opts.commit(page); }, SWIPE_MS) };
    } else {
      const m = moving = { page, timer: setTimeout(() => { if (moving !== m) return; moving = null; clearPeeks(); }, 520) };
    }
  };
  surface.addEventListener('touchend', done);
  surface.addEventListener('touchcancel', done);
  surface.addEventListener('click', e => { if (performance.now() < noTapUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
}

/* Each workout on a day has its own timer and its own Finish (v0.33, ported line by line from Training β's Model/Sessions.swift).
   Stored as `sessions` on the day (group id → {start, end}). The day's own `session` (the shared format) is kept as the span
   of them all, so a day still reads as in progress / finished. Older days have only `session`: it belongs to the workouts
   that have logged sets (or the first workout), until the day is next changed. */
// Every workout's timer on a day
function sessions(k) {
  const d = dayOf(k);
  if (d.sessions && typeof d.sessions === 'object') return d.sessions;
  if (!d.session) return {};
  const gs = groups(k).map(g => g.id), withSets = gs.filter(g => groupSets(k, g).length);
  const out = {};
  (withSets.length ? withSets : gs.slice(0, 1)).forEach(g => { out[g] = { ...d.session }; });
  return out;
}
const sessionOf = (k, g) => sessions(k)[g] || null;
// The day's shared `session`: from the first start to the last end (open while any workout runs)
function span(ss) {
  const v = Object.values(ss); if (!v.length) return null;
  const start = Math.min(...v.map(s => s.start));
  return v.some(s => s.end == null) ? { start } : { start, end: Math.max(...v.map(s => s.end)) };
}
function putSessions(day, ss) {
  if (Object.keys(ss).length) day.sessions = ss; else delete day.sessions;
  const sp = span(ss); if (sp) day.session = sp; else delete day.session;
}
// Change one workout's timer (null removes it), keeping the day's span in step. (`base`: the timers as they were before
// sets were added in the same change, like β, which reads them from the data before that change.)
function setSession(k, g, s, base) {
  const ss = { ...(base || sessions(k)) };
  if (s) ss[g] = s; else delete ss[g];
  putSessions(ensureDay(k), ss);
}

// Per workout (no `g`: the whole day)
function isFinished(k, g) {
  if (g !== undefined) { const s = sessionOf(k, g); return !!(s && s.end != null); }
  const ss = sessions(k), gs = groups(k);
  if (!gs.length) { const s = dayOf(k).session; return !!(s && s.end != null); }   // an older day with a finished timer and no workouts
  return gs.every(x => ss[x.id] && ss[x.id].end != null);
}
function isRunning(k, g) {
  if (g !== undefined) { const s = sessionOf(k, g); return !!s && s.end == null; }
  return Object.values(sessions(k)).some(s => s.end == null);
}
// Finish is offered for a workout that's running, or for today's workout once something in it is logged.
const canFinish = (k, g) => !isFinished(k, g) && (isRunning(k, g) || (k === todayKey() && groupSets(k, g).length > 0));
const setsLeft = (k, g) => dayOf(k).items.reduce((a, it) => (g === undefined || it.w === g ? a + Math.max(0, (it.sets || 0) - gSets(it.exId, k, it.w).length) : a), 0);
// Time spent: each workout's duration added up
const dayDuration = k => Object.values(sessions(k)).reduce((a, s) => a + ((s.end != null ? s.end : s.start) - s.start), 0);
// The last set logged in a workout that day
const lastSetTs = (k, g) => { const ss = groupSets(k, g); return ss.length ? Math.max(...ss.map(s => s.ts)) : null; };

// Pausing is kept on this device only (like β's tt.paused): 'day|group' → when it was paused (ms)
let pausedAt = (() => { try { const v = JSON.parse(localStorage.getItem('tt.paused')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } })();
const savePaused = () => { try { localStorage.setItem('tt.paused', JSON.stringify(pausedAt)); } catch (e) {} };
const pauseKey = (k, g) => k + '|' + g;
const isPaused = (k, g) => pausedAt[pauseKey(k, g)] != null && isRunning(k, g);
// The timer's time: up to now, or up to when it was paused
function elapsed(k, g) {
  const s = sessionOf(k, g); if (!s) return 0;
  const p = pausedAt[pauseKey(k, g)];
  return (s.end != null ? s.end : p != null ? p : Date.now()) - s.start;
}
// "Now" for a workout: when its timer was paused, or now
const clock = (k, g) => (isPaused(k, g) ? pausedAt[pauseKey(k, g)] : Date.now());
function clearPause(k, g) { if (pausedAt[pauseKey(k, g)] != null) { delete pausedAt[pauseKey(k, g)]; savePaused(); } }
function startTimer(k, g) {
  haptic('impact');
  clearPause(k, g);
  setSession(k, g, { start: Date.now() });
}
// Resume a finished workout (Duration sheet)
function resume(k, g) {
  const s = sessionOf(k, g); if (!s) return;
  clearPause(k, g);
  setSession(k, g, { start: s.start });
}
// Tapping the timer: start it, pause it, carry on. (Ending is only Finish workout.)
function tapTimer(k, g) {
  const s = sessionOf(k, g);
  if (!s) return startTimer(k, g);
  if (s.end != null) return;
  const p = pausedAt[pauseKey(k, g)];
  if (p != null) {
    haptic('impact');
    clearPause(k, g);
    setSession(k, g, { start: s.start + (Date.now() - p) });   // the paused time doesn't count
  } else {
    haptic();
    pausedAt[pauseKey(k, g)] = Date.now(); savePaused();
  }
}

/* ================= Session timer (the exercise screen's top right: the timer of the workout on screen) ================= */
let timerTick = null;
const fmtDur = ms => {
  const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
};
const fmtMins = ms => { const m = Math.round(ms / 60000), h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : `${m} min`; };

// Start → running time (tap: pause, tap: carry on) → finished duration (tap: change it). Only Finish ends a workout.
function timerHTML(k, g) {
  const s = sessionOf(k, g);
  if (!s && k !== todayKey()) return '';   // no timer when filling in another day
  if (s && s.end != null) return `<button class="capsule glass timer ended" id="timer" aria-label="Workout finished, tap to change duration">${ICON_OK}<span>${fmtMins(s.end - s.start)}</span></button>`;
  if (s) {
    const p = isPaused(k, g);
    return `<button class="capsule glass timer running ${p ? 'paused' : ''}" id="timer" aria-label="${p ? 'Timer paused, tap to carry on' : 'Session time, tap to pause'}"><span class="tmark">${p ? `<span class="tpause">${ICON_PAUSE}</span>` : '<span class="rec"></span>'}</span><span id="timerText">${fmtDur(elapsed(k, g))}</span></button>`;
  }
  return `<button class="capsule glass timer" id="timer" aria-label="Start session timer">${ICON_TIMER}<span>Start</span></button>`;
}
function wireTimer(k, g) {
  clearInterval(timerTick);
  const b = $('timer'); if (!b) return;
  b.onclick = () => {
    const s = sessionOf(k, g);
    if (s && s.end != null) return openFinish(k, g);
    const fresh = !s;
    tapTimer(k, g); save();
    if (fresh) return render();                         // started: Finish may show on this page now
    const slot = $('timerSlot'); if (!slot) return;   // paused / carried on: only the timer changes
    slot.innerHTML = timerHTML(k, g);
    $('timer').classList.add('pop');
    wireTimer(k, g);
  };
  if (isRunning(k, g) && !isPaused(k, g)) timerTick = setInterval(() => { const t = $('timerText'); if (t) t.textContent = fmtDur(elapsed(k, g)); }, 1000);
}

/* Duration sheet: confirm/adjust the workout length to the minute */
const HOUR_OPTS = Array.from({ length: 10 }, (_, i) => ({ v: i, label: String(i) }));
const MIN_OPTS = Array.from({ length: 60 }, (_, i) => ({ v: i, label: pad(i) }));
/* Finish a workout: confirm the duration to the minute, and offer to log sets that were filled in but not ticked */
function untickedSets(k, g) {
  const out = [];
  dayOf(k).items.forEach((it, idx) => {
    const m = logModel(k, idx); if (!m || m.g !== g) return;
    for (let i = 0; i < m.n; i++) {
      if (m.bySlot[i]) continue;
      const v = suggest(m, i), w = parseW(v.w), r = parseR(v.r);
      out.push({ exId: m.ex.id, g: m.g, slot: i, w, r, ok: !isNaN(w) && !isNaN(r) });
    }
  });
  return out;
}
const openFinish = (k, g) => openSheet({ type: 'duration', k, g });
const LONG_GAP = 15 * 60000;   // a last set longer ago than this means the timer ran on after the workout
function sheetDuration(el) {
  const st = state.sheet, k = st.k, g = st.g;
  const s = sessionOf(k, g);
  const editing = !!(s && s.end != null);
  const logged = groupSets(k, g);
  const unticked = editing ? [] : untickedSets(k, g);
  const okUnticked = unticked.filter(u => u.ok);
  if (st.logRest === undefined) st.logRest = okUnticked.length > 0;
  // Default duration: the timer (up to its pause), or (if it never ran) the time since the first logged set.
  // Forgot to press Finish? If the last ticked set was a while ago, the workout ends at that set instead of now.
  const firstTs = logged.length ? Math.min(...logged.map(x => x.ts)) : null;
  const lastTs = logged.length ? Math.max(...logged.map(x => x.ts)) : null;
  const now = clock(k, g);
  const ranLong = !editing && lastTs != null && now - lastTs > LONG_GAP && (!s || lastTs > s.start);
  const endAt = editing ? s.end : ranLong ? lastTs : now;
  const ms = s ? endAt - s.start : firstTs != null && (k === todayKey() || ranLong) ? endAt - firstTs : 0;
  const mins = Math.max(0, Math.round(ms / 60000));
  const hm = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const nothing = !logged.length && !(st.logRest && okUnticked.length);
  const gr = groups(k).find(x => x.id === g);
  const title = editing ? 'Duration' : `Finish ${gr && gr.id !== OTHER ? gr.name : 'workout'}`;
  // One short card (β's FinishSheet): the counts, the switch, then "Started 20:36 · [1 h 05 min]" like an iOS Settings row;
  // tapping the value shows the hour/minute wheels in the same card (open at first when changing a finished workout)
  if (st.h === undefined) { st.h = Math.min(9, Math.floor(mins / 60)); st.m = mins % 60; }
  if (st.wheels === undefined) st.wheels = editing;
  const durText = () => st.h > 0 ? `${st.h} h ${pad(st.m)} min` : `${st.m} min`;
  el.innerHTML = sheetOpen(title,
    `${closeBtn('sCancel')}<b>${esc(title)}</b>${okBtn('sSave', editing ? 'Save duration' : 'Finish workout')}`,
    `${!editing ? `
      <div class="finish-summary">${plural(logged.length, 'set')} logged${unticked.length ? ` · ${plural(unticked.length, 'set')} not ticked` : ''}</div>
      ${okUnticked.length ? `
        <div class="group"><label class="set-row"><span class="lbl">Log the ${plural(okUnticked.length, 'unticked set')} as shown</span><input type="checkbox" switch class="switch" id="logRest" ${st.logRest ? 'checked' : ''}></label></div>
        <div class="footnote">Uses the weight and reps shown in each row.${unticked.length > okUnticked.length ? ` ${plural(unticked.length - okUnticked.length, 'set')} without numbers will be skipped.` : ''}</div>` : ''}
      ${nothing ? `<div class="footnote" style="color:var(--red)">No sets are logged, so this workout will show as empty. ${okUnticked.length ? 'Tick the sets you did, or log them above.' : 'Tick the sets you did first.'}</div>` : ''}` : ''}
     <div class="group dur-card ${st.wheels ? 'open' : ''}" style="${editing ? '' : 'margin-top:18px'}">
       <button class="dur-row" id="durRow" aria-expanded="${st.wheels}" aria-label="Duration, ${st.h} hours ${st.m} minutes"><span>${s ? `Started ${hm(s.start)}` : 'Duration'}</span><span class="dur-val" id="durVal">${durText()}</span></button>
       <div class="dur-wheels"><div><div class="wheels dur">${wheelHTML('wH', HOUR_OPTS)}<span class="unit">h</span>${wheelHTML('wM', MIN_OPTS)}<span class="unit">min</span></div></div></div>
     </div>
     ${ranLong ? `<div class="footnote">Ends at your last set, ${hm(lastTs)}.</div>` : !s ? `<div class="footnote">The timer wasn't running.</div>` : ''}
     ${editing && k === todayKey() ? `<button class="btn-tinted" id="sResume">${svg('<path d="M7 5l11 7-11 7z"/>', 16, 2.2)} Resume workout</button>
       <div class="footnote" style="text-align:center">Pressed Finish too early, or training again later today? The timer carries on from where it was.</div>` : ''}`);
  const showVal = () => { const v = $('durVal'); if (v) { v.textContent = durText(); $('durRow').setAttribute('aria-label', `Duration, ${st.h} hours ${st.m} minutes`); } };
  initWheel('wH', st.h, i => { st.h = HOUR_OPTS[i].v; showVal(); });
  initWheel('wM', st.m, i => { st.m = MIN_OPTS[i].v; showVal(); });
  $('durRow').onclick = () => {
    haptic();
    st.wheels = !st.wheels;
    const card = el.querySelector('.dur-card');
    card.classList.toggle('open', st.wheels);
    $('durRow').setAttribute('aria-expanded', String(st.wheels));
  };
  if ($('logRest')) $('logRest').onchange = e => { st.logRest = e.target.checked; renderSheet(); };
  $('sCancel').onclick = () => closeSheet();
  if ($('sResume')) $('sResume').onclick = () => { resume(k, g); haptic(); save(); closeSheet(); render(); };
  $('sSave').onclick = () => {
    const total = (st.h * 60 + st.m) * 60000;
    const base = sessions(k);
    ensureDay(k);
    if (!editing && st.logRest) {
      let ts = ranLong ? lastTs + 1 : Date.now();
      okUnticked.forEach(u => {
        data.sets.push({ id: uid(), exId: u.exId, date: k, slot: u.slot, weight: fromU(u.w), reps: u.r, ts: ts++, w: u.g });
        delete (state.drafts[u.exId + '|' + k + '|' + u.g] || {})[u.slot];
      });
    }
    // A running timer keeps its start and the duration sets the end; otherwise the duration counts back from the end
    if (s && !editing) setSession(k, g, { start: s.start, end: s.start + total }, base);
    else { const end = editing ? s.end : endAt; setSession(k, g, { start: end - total, end }, base); }
    padClose();
    clearPause(k, g);
    save();
    state.sheet = null;
    if (editing) { haptic(); return render(); }
    haptic('success');
    stopRest();
    if (groupSets(k, g).length) go('summary', { sumDate: k, sumG: g }); else go('day');
  };
}

/* ================= TODAY: add exercise / workout ================= */
/* The exercises to pick from: Browse / New, yours, then matches from the database. Used by Today's Add page and by the sheet over
   the exercise screen (add to its workout, or swap). o: { q, k, g, swapping, pick(exId), browse(), create(name) } */
function drawExPick(box, o) {
  const name = o.q.trim(), term = name.toLowerCase();
  const have = dayOf(o.k).items.filter(i => i.w === o.g).map(i => i.exId);   // (in that workout; in another one doesn't count)
  const mine = data.exercises.filter(e => e.name.toLowerCase().includes(term)).sort(byName);
  const fromLib = term ? libAll().filter(x => normName(x.name).includes(normName(term)) && !mineFor(x)).slice(0, 5) : [];
  box.innerHTML = `<div class="group"><button class="cell action" data-browse="1">${plusLead}Browse exercise database</button><button class="cell action" data-new="1">${plusLead}New exercise${name ? ` “${esc(name)}”` : ''}</button></div>
    ${mine.length ? `<div class="group">${mine.map(e => have.includes(e.id)
      ? `<button class="cell" disabled><span class="main">${esc(e.name)}</span><span class="detail">${e.id === o.swapping ? 'Current' : o.swapping ? 'In workout' : 'Added'}</span></button>`
      : cell({ attrs: `data-id="${esc(e.id)}"`, main: esc(e.name), chev: false })).join('')}</div>` : ''}
    ${fromLib.length ? `<div class="section">From the database</div><div class="group">${fromLib.map(x => libRowHTML(x, 'day', o.k, o.g)).join('')}</div>` : ''}`;
  box.querySelectorAll('[data-id]').forEach(b => b.onclick = () => o.pick(b.dataset.id));
  wireLibRows(box, () => drawExPick(box, o), o.pick);
  box.querySelector('[data-browse]').onclick = o.browse;
  box.querySelector('[data-new]').onclick = () => o.create(name);
}
function renderPicker() {
  const mode = state.pickerMode, k = state.selected;
  app.innerHTML = `
    <header class="nav">${backBtn(fmtShort(k))}</header>
    <div class="eyebrow">${fmtLong(k)}</div>
    <div class="large-title">Add</div>
    <div class="seg"><button data-m="workouts" class="${mode === 'workouts' ? 'on' : ''}">Workouts</button><button data-m="exercises" class="${mode === 'exercises' ? 'on' : ''}">Exercises</button></div>
    ${mode === 'exercises' || data.workouts.length ? searchHTML('q', mode === 'exercises' ? 'Search exercises' : 'Search workouts') : ''}
    <div id="results"></div>`;
  $('back').onclick = () => go('day');
  app.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { if (state.pickerMode !== b.dataset.m) state.soft = true; state.pickerMode = b.dataset.m; render(); });
  const results = $('results'), q = $('q');
  const drawWorkouts = () => {
    const term = state.pickerQuery.trim(), onDay = dayOf(k).workouts.map(w => w.id);
    const list = data.workouts.filter(w => w.name.toLowerCase().includes(term.toLowerCase())).sort(byName);
    // (its exercises under the name, on one line)
    const sub = w => esc(w.items.map(i => (exById(i.exId) || {}).name).filter(Boolean).join(', '));
    results.innerHTML = `<div class="group wo-pick">${list.length
      ? list.map(w => onDay.includes(w.id)
        ? `<button class="cell" disabled><span class="main"><div>${esc(w.name)}</div><div class="sub">${sub(w)}</div></span><span class="detail" style="color:var(--tint)" aria-label="On this day">${ICON_CHECK}</span></button>`
        : cell({ attrs: `data-w="${esc(w.id)}"`, main: esc(w.name), sub: sub(w), chev: false })).join('')
      : `<div class="empty">${data.workouts.length ? `No workouts match “${esc(term)}”.` : 'No workouts yet. Make one in the Workouts tab.'}</div>`}</div>`;
    results.querySelectorAll('[data-w]').forEach(b => b.onclick = () => addWorkoutToDay(b.dataset.w));
  };
  const draw = () => {
    if (mode === 'workouts') return drawWorkouts();
    drawExPick(results, { q: state.pickerQuery, k, g: OTHER, pick: addExerciseToDay,
      browse: () => go('lib', { libBack: 'picker', libEdit: false, libFilter: { q: state.pickerQuery.trim() } }),
      create: name => openSheet({ type: 'exForm', exId: null, name, onSave: addExerciseToDay }) });
  };
  if (q) { q.value = state.pickerQuery; q.oninput = () => { state.pickerQuery = q.value; draw(); }; }
  draw();
}
/* Sheet over the exercise screen (β's AddSheet there): add an exercise to the page's workout, or swap the page's exercise for
   another on this day. Browse shows the database in the same sheet. */
function sheetAddEx(el) {
  const s = state.sheet, { k, g, swapping } = s;
  const pick = id => {
    if (swapping) { if (!swapExercise(swapping, id, g, k)) return; } else addExercise(id, k, g);
    save(); closeSheet();
    const j = dayOf(k).items.findIndex(i => i.exId === id && i.w === g);
    if (swapping) { state.logExId = id; state.logG = g; state.soft = '#pager > .slide-wrap'; render(); }   // in its place: it crossfades
    else goPage(k, j < 0 ? logStart(id, k) : j, 'right');
  };
  const create = name => openSheet({ type: 'exForm', exId: null, name, onSave: pick, back: s });
  const title = s.lib ? 'Exercise database' : swapping ? 'Swap exercise' : 'Add exercise';
  el.innerHTML = sheetOpen(title, `${s.lib ? `<button class="circle glass" id="sBack" aria-label="Back">${ICON_BACK}</button>` : closeBtn('sCancel')}<b>${title}</b><span></span>`, `
    ${searchHTML('sq', 'Search exercises')}
    ${s.lib ? `<div class="group"><button class="cell action" id="libNew">${plusLead}Create your own exercise</button></div>` : ''}<div id="sres"></div>`);
  el.querySelector('.sheet').classList.add('tall');   // the same height whatever the search finds
  const q = $('sq'), box = $('sres');
  const draw = () => {
    if (s.lib) drawLibrary(box, s.q, { mode: 'day', k, g, redraw: draw, pick });
    else drawExPick(box, { q: s.q, k, g, swapping, pick, create, browse: () => { s.lib = true; renderSheet(); } });
  };
  q.value = s.q;
  q.oninput = () => { s.q = q.value; draw(); };
  if ($('sBack')) $('sBack').onclick = () => { s.lib = false; renderSheet(); };
  if ($('sCancel')) $('sCancel').onclick = () => closeSheet();
  if ($('libNew')) $('libNew').onclick = () => create(s.q.trim());
  draw();
}
// Makes a day real (stored), with its exercises in groups. A planned day that hasn't been touched yet is filled in from the plan.
function ensureDay(k) { return (data.days[k] = normalized(data.days[k] || virtualDay(k) || { items: [], workouts: [] })); }
// A single exercise opens right away; a workout stays on the day
function addExerciseToDay(exId) { addExercise(exId, state.selected); save(); go('log', { logExId: exId, logG: OTHER }); }
function addWorkoutToDay(wId) { addWorkout(wId, state.selected); save(); go('day'); }

/* ================= TODAY: calendar ================= */
/* The calendar behind the month name on Today (β's CalendarSheet): months to scroll through, from the first month you
   trained (at least a year back) to a year ahead. A dot = trained, a ring = planned, the day you're looking at in blue,
   today in red; tap a day to go to it. Opens on calMonth. */
function renderCalendar() {
  const tk = todayKey(), logged = loggedDays(), now = new Date();
  const mk = (y, m) => new Date(y, m, 1), start = state.calMonth;
  let firstK = null;
  for (const k of logged.keys()) if (!firstK || k < firstK) firstK = k;
  const fm = firstK ? parse(firstK) : now;
  let m = new Date(Math.min(mk(fm.getFullYear(), fm.getMonth()), mk(now.getFullYear(), now.getMonth() - 12), start));
  const last = new Date(Math.max(mk(now.getFullYear(), now.getMonth() + 12), start));
  const months = [];
  while (m <= last) { months.push(m); m = mk(m.getFullYear(), m.getMonth() + 1); }
  const cell = k => {
    const trained = logged.has(k), planned = !trained && dayOf(k).items.length > 0, sel = k === state.selected;
    return `<button class="${[k === tk && 'today', k < tk && 'past', sel && 'sel'].filter(Boolean).join(' ')}" data-k="${k}"
      aria-label="${fmtLong(k)}${k === tk ? ', today' : ''}${trained ? ', trained' : planned ? ', has a workout' : ''}"${sel ? ' aria-current="date"' : ''}><span class="num">${parse(k).getDate()}</span><span class="dot ${trained ? 'on' : planned ? 'plan' : ''}"></span></button>`;
  };
  const monthHTML = x => monthGridHTML(x, cell).replace('cal mg-days', 'cal cal-days');
  // It opens with its month at the top (no scroll jump while the sheet slides up: the months above it would show above
  // the sliding sheet). The earlier months are added above once it has settled, keeping what you see in place.
  if (state.calScroll) { state.calScroll = false; state.calFrom = dk(start); }
  const from = state.calFrom ? Math.max(0, months.findIndex(x => dk(x) === state.calFrom)) : 0;
  app.innerHTML = `
    <header class="nav sheet-nav">${closeBtn('back', 'Close calendar')}<b>Calendar</b><button class="capsule glass" id="calToday">Today</button></header>
    <div class="cal-months">${months.slice(from).map(monthHTML).join('')}</div>`;
  const list = app.querySelector('.cal-months');
  const addEarlier = now => {
    if (!state.calFrom || !list.isConnected) return;
    // Not while a finger is down, a scroll is gliding or the sheet still moves (changing the scroll position would stop it)
    if (!now && (touching || behindBusy || performance.now() - lastScroll < 150)) { calTimer = setTimeout(addEarlier, 200); return; }
    state.calFrom = null;
    const first = list.firstElementChild, y0 = first.getBoundingClientRect().top;
    list.insertAdjacentHTML('afterbegin', months.slice(0, from).map(monthHTML).join(''));
    window.scrollTo(0, window.scrollY + first.getBoundingClientRect().top - y0);
    syncTopbar();
  };
  clearTimeout(calTimer);
  if (from > 0) calTimer = setTimeout(addEarlier, SCREEN_MS + 50);
  const monthTop = d => {
    const el = app.querySelector(`.mgrid[data-m="${dk(mk(d.getFullYear(), d.getMonth()))}"]`), head = app.querySelector('header.nav');
    return el ? el.getBoundingClientRect().top + window.scrollY - head.getBoundingClientRect().bottom - 4 : 0;
  };
  $('back').onclick = () => go('day');
  $('calToday').onclick = () => { haptic(); addEarlier(true); window.scrollTo({ top: monthTop(now), behavior: reduceMotion() ? 'auto' : 'smooth' }); };
  list.onclick = e => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    const k = b.dataset.k;
    haptic();
    go('day', { selected: k, weekStart: startOfWeek(parse(k)), daySlide: k === state.selected ? null : k > state.selected ? 'right' : 'left' });
  };
}
let calTimer = 0;

/* ================= Progress + history (shared) ================= */
const STATS = [
  { key: 'e1rm', label: 'Est. 1RM', get unit() { return U(); } },
  { key: 'heaviest', label: 'Heaviest', get unit() { return U(); } },
  { key: 'volume', label: 'Volume', get unit() { return U(); } },
  { key: 'reps', label: 'Reps', unit: 'reps' },
];
function seriesFor(exId, key) {
  const src = state.statSrc || data.sets;
  return exDates(exId, src).map(k => {
    const ss = setsOf(exId, k, src);
    let v, note;
    if (key === 'e1rm') { const best = ss.reduce((a, s) => (e1rm(s) > e1rm(a) ? s : a)); v = toU(e1rm(best)); note = `from ${W(+best.weight)} × ${best.reps | 0}`; }
    else if (key === 'heaviest') { v = toU(Math.max(...ss.map(s => s.weight))); note = plural(ss.length, 'set'); }
    else if (key === 'volume') { v = toU(ss.reduce((a, s) => a + s.weight * s.reps, 0)); note = plural(ss.length, 'set'); }
    else { v = ss.reduce((a, s) => a + s.reps, 0); note = plural(ss.length, 'set'); }
    return { k, t: parse(k).getTime(), v, note };
  });
}
const fmtStat = (v, key) => key === 'volume' || key === 'reps' ? Math.round(v).toLocaleString('en-GB') : (Math.round(v * 10) / 10).toFixed(1);

/* Chart ranges 3M / 6M / 1Y / All under the chart (β's ChartRange): remembered on this device (β: tt.range), default All.
   "Latest" is always the latest session; the change and Best are for the range shown. */
const RANGES = [{ key: 'm3', short: '3M', long: '3 months', months: 3 }, { key: 'm6', short: '6M', long: '6 months', months: 6 },
                { key: 'y1', short: '1Y', long: '1 year', months: 12 }, { key: 'all', short: 'All', long: 'All time' }];
const chartRange = () => { let v = null; try { v = localStorage.getItem('tt.range'); } catch (e) {} return RANGES.find(r => r.key === v) || RANGES[3]; };
// The first day shown: today a number of months back (a day past the month's end becomes its last day, like Calendar in Swift)
function rangeStart(r, today = todayKey()) {
  if (!r.months) return null;
  const d = parse(today), y = d.getFullYear(), m = d.getMonth() - r.months;
  return dk(new Date(y, m, Math.min(d.getDate(), new Date(y, m + 1, 0).getDate())));
}
const inRange = (pts, r) => { const from = rangeStart(r); return from ? pts.filter(p => p.k >= from) : pts; };
function progressHTML(exId) {
  const stat = STATS.find(s => s.key === state.stat), rng = chartRange();
  const all = seriesFor(exId, stat.key), pts = inRange(all, rng);
  const last = all[all.length - 1];
  const best = pts.length ? Math.max(...pts.map(p => p.v)) : 0;
  const diff = pts.length > 1 ? pts[pts.length - 1].v - pts[0].v : 0;
  return `
    <div class="seg">${STATS.map(s => `<button data-s="${s.key}" class="${s.key === stat.key ? 'on' : ''}">${s.label}</button>`).join('')}</div>
    <div class="card">
      ${all.length ? `
        <div class="hsub">Latest · ${fmtShort(last.k)}</div>
        <div class="headline">${fmtStat(last.v, stat.key)}<small>${stat.unit}</small></div>
        ${pts.length > 1 ? `<div class="hsub"><span class="${diff > 0 ? 'hsub up' : ''}">${diff >= 0 ? '+' : '−'}${fmtStat(Math.abs(diff), stat.key)} ${stat.unit}</span> since ${fmtTiny(pts[0].k)} · Best ${fmtStat(best, stat.key)}</div>` : ''}` : ''}
      ${all.length && !pts.length ? `<div class="chart-none">No sessions in the last ${rng.long}.</div>` : '<div class="chart" id="chart"></div>'}
      ${all.length ? `<div class="seg rng" data-set="range">${RANGES.map(r => `<button data-rng="${r.key}" class="${r === rng ? 'on' : ''}" aria-label="${r.long}">${r.short}</button>`).join('')}</div>` : ''}
    </div>
    ${stat.key === 'e1rm' && all.length ? '<div class="footnote">Best set of each session, estimated with the Wathan formula. Most accurate for sets of about 10 reps or fewer.</div>' : ''}`;
}
function wireProgress(exId) {
  app.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { state.stat = remember('tt.stat', b.dataset.s); render(); });
  app.querySelectorAll('[data-rng]').forEach(b => b.onclick = () => {
    if (b.classList.contains('on')) return;
    haptic('select');
    try { localStorage.setItem('tt.range', b.dataset.rng); } catch (e) {}
    state.soft = '.card .chart, .card .chart-none, .card .hsub';
    render();
  });
  if ($('chart')) drawChart($('chart'), inRange(seriesFor(exId, state.stat), chartRange()), STATS.find(s => s.key === state.stat));
  wireHistory();
}
// History cards are drawn a screenful at a time: the first ones right away, more as you scroll near the end
// (years of sessions would otherwise mean thousands of rows to build and lay out before the screen can open)
const HIST_CHUNK = 12;
let hist = null, histObs = null;
function histCardHTML(h, k) {
  const ss = setsOf(h.exId, k, h.src);
  const best = Math.max(...ss.map(e1rm)), prId = h.prSet[k];
  // Your own days open that day's exercise screen on top (β); a friend's aren't tappable
  const tap = h.tap && logStart(h.exId, k) != null, tag = tap ? 'button' : 'div';
  return `<${tag} class="hcard${tap ? ' tap' : ''}"${tap ? ` data-hk="${k}" aria-label="${fmtLong(k)}: open the exercise on that day"` : ''}><div class="hcard-head"><b>${relDay(k)}</b><span>e1RM ${fmtStat(toU(best), 'e1rm')} ${U()}${tap ? `<i class="chev">${ICON_CHEV}</i>` : ''}</span></div>
    ${ss.map((s, i) => `<div class="hset"><span class="n">${i + 1}</span><span class="v">${numText(`${W(+s.weight)} ${U()} × ${s.reps | 0}`)}${prId === s.id ? '<span class="pr-badge">PR</span>' : ''}</span></div>`).join('')}</${tag}>`;
}
function historyHTML(exId) {
  const src = state.statSrc || data.sets;
  const dates = exDates(exId, src);
  // Each day's PR set (best estimated 1RM beating every earlier day), worked out oldest → newest in one pass
  const prSet = {}; let runBest = null;
  for (const k of dates) {
    const top = setsOf(exId, k, src).reduce((a, b) => (e1rm(b) > e1rm(a) ? b : a));
    if (runBest !== null && e1rm(top) > runBest + 1e-6) prSet[k] = top.id;
    runBest = Math.max(runBest || 0, e1rm(top));
  }
  // Redrawing the same screen (e.g. another stat) keeps as many cards as were already showing, so nothing jumps
  const key = `${state.tab}:${state.views[state.tab]}:${exId}:${src === data.sets ? 'me' : 'f'}`;
  const shown = hist && hist.key === key ? Math.max(hist.shown, HIST_CHUNK) : HIST_CHUNK;
  hist = { key, exId, src, prSet, dates: dates.slice().reverse(), shown, tap: src === data.sets && ['history', 'eDetail'].includes(state.views[state.tab]) };
  if (!dates.length) return '<div class="section">History</div><div class="group"><div class="empty">No sets logged yet.</div></div>';
  return `<div class="section">History</div><div id="hlist">${hist.dates.slice(0, shown).map(k => histCardHTML(hist, k)).join('')}</div>${shown < hist.dates.length ? '<div id="hmore" class="hmore" aria-hidden="true"></div>' : ''}`;
}
function wireHistory() {
  if (histObs) { histObs.disconnect(); histObs = null; }
  const more = $('hmore'), h = hist;
  if ($('hlist') && h && h.tap) $('hlist').onclick = e => { const c = e.target.closest('[data-hk]'); if (c) openDayLog(c.dataset.hk, h.exId); };
  if (!more || !h || !('IntersectionObserver' in window)) return;
  histObs = new IntersectionObserver(es => {
    if (!es.some(e => e.isIntersecting) || hist !== h || !more.isConnected) return;
    const next = h.dates.slice(h.shown, h.shown + HIST_CHUNK);
    h.shown += next.length;
    $('hlist').insertAdjacentHTML('beforeend', next.map(k => histCardHTML(h, k)).join(''));
    if (h.shown >= h.dates.length) { histObs.disconnect(); more.remove(); }
  }, { rootMargin: '0px 0px 900px 0px' });
  histObs.observe(more);
}

function renderHistory() {
  const ex = exById(state.logExId);
  if (!ex) return go('day');
  app.innerHTML = `
    <header class="nav">${backBtn(ex.name)}</header>
    <div class="eyebrow">${esc(ex.name)}</div>
    <div class="large-title">History</div>
    ${progressHTML(ex.id)}
    ${historyHTML(ex.id)}`;
  $('back').onclick = () => go(backOf('history'));
  wireProgress(ex.id);
}

function niceTicks(lo, hi, n) {
  const raw = (hi - lo) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const out = [];
  for (let v = Math.floor(lo / step) * step; ; v += step) { out.push(+v.toFixed(6)); if (v >= hi - 1e-9) break; }
  return out;
}
function drawChart(box, pts, stat) {
  if (!pts.length) { box.style.height = 'auto'; box.style.margin = '0'; box.innerHTML = '<div style="color:var(--label2);padding:20px 0;text-align:center">Log some sets to see your progress here.</div>'; return; }
  const tint = 'var(--tint)', gridC = 'var(--grid)', axis = 'var(--label2)', ring = 'var(--card)';
  const W = box.clientWidth || Math.min(app.clientWidth, 600) - 64, H = 210, L = 38, R = 8, T = 34, B = 22;
  const vals = pts.map(p => p.v);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { const p = Math.max(1, Math.abs(lo) * 0.05); lo -= p; hi += p; }
  const ticks = niceTicks(lo, hi, 4), y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const x = t => t1 === t0 ? L + (W - L - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const tickFmt = v => stat.key === 'volume' && y1 >= 10000 ? `${Math.round(v / 1000)}k` : fmtW(v);
  const grid = ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" style="stroke:${gridC}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" style="fill:${axis}">${tickFmt(v)}</text>`).join('');
  const xl = pts.length > 1
    ? `<text x="${L}" y="${H - 4}" font-size="11" style="fill:${axis}">${fmtTiny(pts[0].k)}</text><text x="${W - R}" y="${H - 4}" text-anchor="end" font-size="11" style="fill:${axis}">${fmtTiny(pts[pts.length - 1].k)}</text>`
    : `<text x="${x(t0)}" y="${H - 4}" text-anchor="middle" font-size="11" style="fill:${axis}">${fmtTiny(pts[0].k)}</text>`;
  const d = smoothPath(pts.map(p => [x(p.t), y(p.v)]));
  const lastP = pts[pts.length - 1];
  const dots = pts.length > 24 ? '' : pts.slice(0, -1).map(p => `<circle cx="${x(p.t)}" cy="${y(p.v)}" r="3" stroke-width="1.5" style="fill:${tint};stroke:${ring}"/>`).join('');
  const end = `<circle class="halo" cx="${x(lastP.t)}" cy="${y(lastP.v)}" r="9" opacity=".18" style="fill:${tint}"/><circle cx="${x(lastP.t)}" cy="${y(lastP.v)}" r="4.5" stroke-width="2" style="fill:${tint};stroke:${ring}"/>`;
  const animKey = `${state.tab}:${state.views[state.tab]}:${stat.key}:${pts.length}:${W}`;
  const still = animKey === drawChart.last || reduceMotion();
  drawChart.last = animKey;
  box.innerHTML = `<svg class="${still ? 'still' : 'draw'}" width="${W}" height="${H}" role="img" aria-label="${stat.label} over time">
      ${grid}${xl}
      <defs><linearGradient id="fillG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-opacity=".26" style="stop-color:${tint}"/><stop offset=".65" stop-opacity=".05" style="stop-color:${tint}"/><stop offset="1" stop-opacity="0" style="stop-color:${tint}"/></linearGradient></defs>
      ${pts.length > 1 ? `<path class="c-area" d="${d}L${x(t1).toFixed(1)},${H - B}L${x(t0).toFixed(1)},${H - B}Z" fill="url(#fillG)"/>` : ''}
      <path class="c-line" pathLength="1" d="${d}" fill="none" stroke-width="2.75" stroke-linejoin="round" stroke-linecap="round" style="stroke:${tint}"/>
      <g class="c-dots">${dots}</g><g class="c-end">${end}</g>
      <line id="cross" y1="${T - 4}" y2="${H - B}" stroke-opacity=".5" visibility="hidden" style="stroke:${axis}"/>
      <circle id="focus" r="6" stroke-width="2" visibility="hidden" style="fill:${tint};stroke:${ring}"/>
      <rect id="hit" x="0" y="0" width="${W}" height="${H}" fill="transparent"/>
    </svg><div class="tip glass" id="tip" hidden></div>`;
  const hit = box.querySelector('#hit'), cross = box.querySelector('#cross'), focus = box.querySelector('#focus'), tip = box.querySelector('#tip');
  const show = e => {
    const mx = e.clientX - hit.getBoundingClientRect().left;
    let p = pts[0];
    for (const q of pts) if (Math.abs(x(q.t) - mx) < Math.abs(x(p.t) - mx)) p = q;
    if (show.last !== p) { if (show.last) haptic(); show.last = p; }   // a light tick as you scrub from point to point
    const px = x(p.t), py = y(p.v);
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    focus.setAttribute('cx', px); focus.setAttribute('cy', py); focus.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = `<b>${fmtStat(p.v, stat.key)} ${stat.unit}</b> · ${fmtTiny(p.k)} · ${p.note}`;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(W - half, px)) + 'px';
  };
  hit.addEventListener('pointerdown', show);
  hit.addEventListener('pointermove', show);
}
window.addEventListener('resize', () => { if (!state.sheet && ['eDetail', 'history'].includes(state.views[state.tab])) render(); });

/* ================= EXERCISES tab ================= */
// "today", "yesterday", else "Sat 28 Nov" (β's lastLogged)
const lastLogged = k => k === todayKey() ? 'today' : k === dk(addDays(parse(todayKey()), -1)) ? 'yesterday' : fmtShort(k);
function renderExerciseList() {
  app.innerHTML = `
    <header class="nav"></header>
    <div class="large-title">Exercises</div>
    ${lib.error === 'rules' ? LIB_RULES_HELP : ''}
    ${searchHTML('q', 'Search')}
    <button class="btn-tinted add-top" id="newEx">${ICON_PLUS} Add exercise</button>
    <div id="results"></div>`;
  const q = $('q');
  q.value = state.exQuery;
  const draw = () => {
    state.exQuery = q.value;
    const term = q.value.trim().toLowerCase();
    const list = data.exercises.filter(e => e.name.toLowerCase().includes(term)).sort(byName);
    const fromLib = term ? libAll().filter(x => normName(x.name).includes(normName(term)) && !mineFor(x)).slice(0, 5) : [];
    $('results').innerHTML = (list.length || !fromLib.length ? `<div class="group">${list.length ? list.map(e => {
      const dates = exDates(e.id);
      return cell({ attrs: `data-id="${e.id}"`, main: esc(e.name), sub: dates.length ? `Last logged ${lastLogged(dates[dates.length - 1])}` : 'Never logged' });
    }).join('') : `<div class="empty">${data.exercises.length ? 'None of your exercises match.' : 'No exercises yet. Tap Add exercise to pick from the database.'}</div>`}</div>` : '')
      + (fromLib.length ? `<div class="section">From the database</div><div class="group">${fromLib.map(x => libRowHTML(x, 'list')).join('')}</div>` : '');
    $('results').querySelectorAll('[data-id]').forEach(b => b.onclick = () => go('eDetail', { detailExId: b.dataset.id }));
    wireLibRows($('results'), draw);
  };
  q.oninput = draw;
  draw();
  $('newEx').onclick = () => go('lib', { libBack: 'eList', libEdit: false, libFilter: { q: q.value.trim() } });
}

function renderExerciseDetail() {
  const ex = exById(state.detailExId);
  if (!ex) return go('eList');
  const vid = ytId(ex.video);
  app.innerHTML = `
    <header class="nav">${backBtn('Exercises')}<span class="spacer"></span><button class="capsule glass" id="edit">Edit</button></header>
    <div class="large-title">${esc(ex.name)}</div>
    ${progressHTML(ex.id)}
    ${ex.note ? `<div class="section">Note</div><div class="group"><div class="instr-text" style="padding:12px 16px">${esc(ex.note)}</div></div>` : ''}
    <div class="section">Instructions</div>
    <div class="group">
      ${ex.instructions ? `<div class="instr-text" style="padding:12px 16px">${esc(ex.instructions)}</div>` : ''}
      ${vid ? `<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/${vid}" title="Exercise video" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>
               <a class="cell action" style="justify-content:center" href="https://www.youtube.com/watch?v=${vid}" target="_blank" rel="noopener">Open in YouTube</a>` : ''}
      ${!ex.instructions && !vid ? '<div class="empty">No instructions yet. Tap Edit to add some.</div>' : ''}
    </div>
    ${historyHTML(ex.id)}`;
  $('back').onclick = () => go('eList');
  $('edit').onclick = () => openSheet({ type: 'exForm', exId: ex.id });
  wireProgress(ex.id);
}

/* ================= Plans (rotation) ================= */
// A plan is an ORDER of days (Day 1, Day 2, …; rest days count) that repeats, laid out on the calendar from its start.
// The schedule is worked out by walking day by day from the start:
//  • Rest days pass with time. A planned workout you don't do waits for you (everything after it moves along).
//  • Training the workout that's due moves the plan on. Training a different plan workout (e.g. on a rest day) does that
//    one early: its next turn is skipped, so the rest of the week stays the same.
//  • Moving a workout (Move, v0.33, like β) moves only that workout: its day keeps the plan's place ({ pinned, away }),
//    the day it lands on gets it as `moved` (not doing the plan early). See "days hold workouts".
//  • Days moved the old way (before v0.33, and by older copies of this app) are still read correctly: "Move back a day"
//    stored an extra rest day ({ rest: true, absorb }) where absorb says how far the change reached ('next' = the next rest
//    day is used up, 'round' = the round's last rest day is used up, none = from then on); "Do it today" on a rest day
//    stored today's copy of the next workout ({ pinned: true }).
// Planned days are read from the schedule until you touch them; then the day keeps its own copy.
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
const planById = id => data.plans.find(p => p.id === id);
const activePlan = () => (data.activePlan && planById(data.activePlan.planId)) ? data.activePlan : null;
const planEnd = (ap, plan) => plan.weeks ? dk(addDays(parse(ap.begin), plan.weeks * 7)) : null;
const isPlanWorkout = (plan, i) => !!(plan.days[i] && woById(plan.days[i].workoutId));
// Which day of the plan a (stored) day was
function planIndexOf(d, plan) {
  if (!d) return null;
  if (d.plan && d.plan.id === plan.id && d.plan.index >= 0 && d.plan.index < plan.days.length) return d.plan.index;
  // A plan workout that Training β moved to this day (`moved`) isn't doing the plan early (β's Move, v0.31)
  const ids = (d.workouts || []).filter(w => !w.moved).map(w => w.id);
  const j = plan.days.findIndex(x => x.workoutId && ids.includes(x.workoutId));
  return j >= 0 ? j : null;
}
/* The schedule is reused until something it depends on changes. Its fingerprint covers exactly what it reads:
   today, the active plan and its days, which workouts exist, and each stored day's rest/pinned/plan/workout/trained
   markers. (Ticking another set on a day that's already trained changes none of that.)
   The walk through past days is also kept: changes from today on (moving a workout, the previews of those moves,
   today's first set) only redo today onwards. */
let schedCache = null, sigMemo = null, pastWalk = null;
function schedSig() {
  if (sigMemo !== null) return sigMemo;   // worked out once per task (a screen draw asks for many days in a row)
  queueMicrotask(() => { sigMemo = null; });
  return (sigMemo = schedSigNow());
}
function schedSigNow() {
  const ap = data.activePlan, plan = ap && planById(ap.planId), tk = todayKey();
  if (!plan) return { all: tk + '|none', past: '' };
  const wi = new Map(), trained = ix().byDate;
  plan.days.forEach((d, i) => { if (d.workoutId && !wi.has(d.workoutId)) wi.set(d.workoutId, i); });
  let past = `${tk}|${ap.planId}|${ap.begin}|${ap.start}|${plan.weeks}|${plan.days.map(d => d.workoutId && woById(d.workoutId) ? d.workoutId : '-').join(',')}|`, fut = '';
  for (const k in data.days) {
    if (k < ap.begin) continue;
    const d = data.days[k];
    let e = k;
    if (d.rest) e += 'r' + (d.absorb || '');
    if (d.pinned) e += 'p';
    if (d.items.length) e += 'i';
    if (d.plan) e += d.plan.id === ap.planId ? 'P' + d.plan.index : 'x';
    if (d.workouts) for (const w of d.workouts) { const i = wi.get(w.id); e += i === undefined ? '?' : w.moved ? 'm' + i : 'w' + i; }
    if (trained.has(k)) e += 't';
    if (k < tk) past += e + ';'; else fut += e + ';';
  }
  return { past, all: past + '|' + fut };
}
function planSchedule() {
  const tk = todayKey(), sig = schedSig();
  if (schedCache && schedCache.sig === sig.all && schedCache.sets === data.sets) return schedCache;
  const out = schedCache = { tk, sig: sig.all, sets: data.sets, map: {}, plan: null, ap: null };
  const ap = activePlan(); if (!ap) return out;
  const plan = planById(ap.planId), len = plan.days.length;
  const isW = plan.days.map((_, i) => isPlanWorkout(plan, i));   // looked up once, not on every day
  out.plan = plan; out.ap = ap;
  if (!len || !isW.some(Boolean)) return out;
  const trained = ix().byDate;
  const end = planEnd(ap, plan);
  const restIdx = plan.days.map((_, i) => i).filter(i => !isW[i]);
  let pos = ((daysBetween(ap.start, ap.begin) % len) + len) % len;
  let skips = [], absorbs = [], n = 0;
  if (pastWalk && pastWalk.sig === sig.past) { pos = pastWalk.pos; skips = pastWalk.skips.slice(); absorbs = pastWalk.absorbs.slice(); n = pastWalk.n; }
  // The entry that's due now (after skipping workouts done early and rest days used up by a move)
  const due = () => {
    for (let guard = 0; guard < len * 4; guard++) {
      const i = pos % len, si = skips.indexOf(i);
      if (si >= 0) { skips.splice(si, 1); pos++; continue; }
      if (!isW[i]) { const ai = absorbs.findIndex(a => a === null || a === i); if (ai >= 0) { absorbs.splice(ai, 1); pos++; continue; } }
      return i;
    }
    return pos % len;
  };
  const addAbsorb = mode => {
    if (mode === 'next') absorbs.push(null);
    else if (mode === 'round') { const i = pos % len, r = restIdx.filter(x => x > i); absorbs.push(r.length ? r[r.length - 1] : null); }
  };
  // A plan workout done (or put) on a day: in turn moves the plan on; out of turn skips its next turn
  const place = j => { const i = due(); if (i === j) pos++; else skips.push(j); };
  const horizon = dk(addDays(parse(tk), 400)), d0 = parse(ap.begin), y0 = d0.getFullYear(), m0 = d0.getMonth(), n0 = d0.getDate();
  let atToday = false;
  for (; ; n++) {
    const k = dk(new Date(y0, m0, n0 + n));
    if (k > horizon || (end && k >= end)) break;
    if (!atToday && k >= tk) { atToday = true; pastWalk = { sig: sig.past, pos, skips: skips.slice(), absorbs: absorbs.slice(), n }; }
    const st = data.days[k], tr = trained.has(k);
    if (st && st.rest && !st.items.length && !tr) { addAbsorb(st.absorb); if (k >= tk) out.map[k] = { extra: true, absorb: st.absorb || null }; continue; }
    if (k < tk) {
      const j = tr ? planIndexOf(st, plan) : null;
      if (j !== null) { place(j); continue; }
      if (!isW[due()]) pos++;          // a rest day passes; a missed workout keeps waiting
      continue;
    }
    // today and later
    const own = st && (tr || st.pinned || (!st.plan && st.items.length));
    const j = own ? planIndexOf(st, plan) : null;
    if (j !== null) { place(j); out.map[k] = { index: j, own: true }; continue; }
    if (own) { out.map[k] = { other: true }; if (!isW[due()]) pos++; continue; }   // you're doing something else that day
    out.map[k] = { index: due() }; pos++;
  }
  return out;
}
function planDayFor(k) {
  const sc = planSchedule(), e = sc.map[k];
  if (!e || e.other) return null;
  if (e.extra) return { plan: sc.plan, ap: sc.ap, index: -1, workout: null, extra: true };
  return { plan: sc.plan, ap: sc.ap, index: e.index, workout: woById(sc.plan.days[e.index].workoutId) || null };
}
// The next planned workout from today on: { k, index, workout }
function upNext() {
  const sc = planSchedule();
  for (const k of Object.keys(sc.map).sort()) { const pd = planDayFor(k); if (pd && pd.workout) return { k, index: pd.index, workout: pd.workout }; }
  return null;
}
// Stored copies of planned days that no longer match the schedule (the workout moved) are dropped,
// unless you've trained, started a timer, or pinned them.
function purgeStalePlanDays() {
  const sc = planSchedule(), tk = todayKey();
  if (!sc.plan) return;
  let changed = false;
  for (const k in data.days) {
    const d = data.days[k];
    if (k < tk || !d.plan || d.pinned || d.rest || d.away != null || d.session || hasSets(k)) continue;   // (away: β moved its workout)
    const e = sc.map[k];
    if (!e || e.index !== d.plan.index) { delete data.days[k]; changed = true; }
  }
  if (changed) save();
}
function virtualDay(k) {
  const pd = planDayFor(k);
  if (!pd || !pd.workout) return null;
  return { items: pd.workout.items.filter(i => exById(i.exId)).map(i => ({ exId: i.exId, sets: i.sets, w: pd.workout.id })),
           workouts: [{ id: pd.workout.id, name: pd.workout.name }], plan: { id: pd.plan.id, index: pd.index } };
}
const planDayLabel = (plan, i) => { const w = woById(plan.days[i].workoutId); return w ? w.name : 'Rest'; };
const planSummary = p => `${p.days.length}-day rotation · ${plural(p.days.filter(d => woById(d.workoutId)).length, 'workout')} · ${p.weeks ? plural(p.weeks, 'week') : 'ongoing'}`;
/* Sheet: move one workout to another day (β's MoveSheet): months to scroll through (a ring = something planned, a dot =
   trained, the day it's on in blue); tap a day and the workout goes there, next to whatever that day already has. */
// One month as a card: its name, weekday letters and the days (shared shape with β's MonthGrid)
function monthGridHTML(m, cellHTML) {
  const lead = (m.getDay() - data.settings.weekStart + 7) % 7, count = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span></span>');
  for (let i = 0; i < count; i++) cells.push(cellHTML(dk(new Date(m.getFullYear(), m.getMonth(), i + 1))));
  return `<div class="mgrid" data-m="${dk(m)}"><div class="mg-title">${monthName(m)} ${m.getFullYear()}</div>
    <div class="cal-card"><div class="cal-head">${wd().map(w => `<div>${w}</div>`).join('')}</div><div class="cal mg-days">${cells.join('')}</div></div></div>`;
}
function sheetMove(el) {
  const { k, g } = state.sheet;
  const gr = groups(k).find(x => x.id === g);
  if (!gr || !canMove(k, g)) { closeSheet(); return; }
  const logged = loggedDays(), tk = todayKey(), d0 = parse(k);
  // The month of the day it's on, a month before and six after
  const months = Array.from({ length: 8 }, (_, i) => new Date(d0.getFullYear(), d0.getMonth() + i - 1, 1));
  const cell = k2 => {
    const trained = logged.has(k2), planned = !trained && dayOf(k2).items.length > 0, here = k2 === k;
    return `<button class="${[k2 === tk && 'today', here && 'sel here'].filter(Boolean).join(' ')}" data-mk="${k2}" ${here ? 'disabled' : ''}
      aria-label="${fmtLong(k2)}${k2 === tk ? ', today' : ''}${here ? ', where it is now' : trained ? ', trained' : planned ? ', has a workout' : ''}"><span class="num">${parse(k2).getDate()}</span><span class="dot ${trained ? 'on' : planned ? 'plan' : ''}"></span></button>`;
  };
  el.innerHTML = sheetOpen(`Move ${gr.name}`, `${closeBtn('sCancel')}<b>Move ${esc(gr.name)}</b><span></span>`, `
    <div class="finish-sub mv-hint">Tap the day ${esc(gr.name)} should move to.</div>
    <div class="mgrids">${months.map(m => monthGridHTML(m, cell)).join('')}</div>`);
  const sh = el.querySelector('.sheet');
  sh.classList.add('tall');
  // Opens on the month of the day it's on
  const start = el.querySelector(`.mgrid[data-m="${dk(new Date(d0.getFullYear(), d0.getMonth(), 1))}"]`);
  if (start && !sh.classList.contains('still')) sh.scrollTop = start.offsetTop - el.querySelector('.sheet-head').offsetHeight - el.querySelector('.mv-hint').offsetHeight - 6;
  $('sCancel').onclick = () => closeSheet();
  el.querySelectorAll('[data-mk]').forEach(b => b.onclick = () => {
    const to = b.dataset.mk; if (to === k) return;
    closeSheet();
    moveGroup(g, k, to);
    save(); render();
  });
}

// The active plan first, then by name
function plansSorted() {
  const ap = activePlan();
  return data.plans.slice().sort((a, b) => (ap && a.id === ap.planId ? -1 : ap && b.id === ap.planId ? 1 : byName(a, b)));
}
function renderPlanList() {
  const ap = activePlan(), list = plansSorted();
  return `${list.length ? `<div class="group">${list.map(p => cell({ attrs: `data-plan="${p.id}"`, main: esc(p.name), sub: planSummary(p),
      detail: ap && ap.planId === p.id ? '<span class="pill-active">Active</span>' : '' })).join('')}</div>` : ''}
    <button class="btn-tinted" id="newP">${ICON_PLUS} Create a new plan</button>
    ${!list.length ? '<div class="footnote" style="text-align:center">A plan is a rotation of your workouts and rest days that fills in your calendar.</div>' : ''}`;
}

function renderPlanView() {
  const p = planById(state.planId);
  if (!p) return go('wList');
  const ap = activePlan();
  const isActive = ap && ap.planId === p.id;
  const tk = todayKey();
  const nx = isActive ? upNext() : null;
  const end = isActive ? planEnd(ap, p) : null;
  const coming = isActive ? Array.from({ length: 10 }, (_, i) => dk(addDays(parse(tk), i))).filter(k => !end || k < end) : [];
  app.innerHTML = `
    <header class="nav">${backBtn('Workouts')}<span class="spacer"></span><button class="capsule glass" id="editP">Edit</button></header>
    <div class="large-title">${esc(p.name)}</div>
    <div class="day-sub" style="margin-top:-8px">${isActive
      ? `Active since ${fmtTiny(ap.begin)}${end ? ` · ends ${fmtTiny(end)}` : ''}`
      : planSummary(p)}</div>
    <div class="section">Rotation</div>
    <div class="group">${p.days.map((d, i) => {
      const w = woById(d.workoutId), now = nx && nx.index === i;
      return `<div class="set-row"><span class="main"><span class="daynum ${now ? 'now' : ''}">${i + 1}</span>${w ? esc(w.name) : '<span style="color:var(--label2)">Rest</span>'}</span>
        <span class="detail" style="color:${now ? 'var(--tint)' : 'var(--label2)'};font-weight:${now ? 600 : 400}">${now ? 'Up next' : w ? plural(w.items.length, 'exercise') : ''}</span></div>`;
    }).join('') || '<div class="empty">No days yet. Tap Edit to build the rotation.</div>'}</div>
    <div class="footnote">After the last day it starts again from day 1.${p.weeks ? ` Runs for ${plural(p.weeks, 'week')}.` : ' Runs until you end it.'}</div>
    ${isActive ? `
      <div class="section">Coming up</div>
      <div class="group">${coming.map(k => {
        const d = dayOf(k), pd = planDayFor(k), done = hasSets(k);
        const label = d.items.length ? (d.workouts.length ? d.workouts.map(w => esc(w.name)).join(' + ') : 'Custom workout') : pd && pd.extra ? 'Rest (moved)' : 'Rest';
        return cell({ attrs: `data-goday="${k}"`, main: `${k === tk ? 'Today' : k === dk(addDays(parse(tk), 1)) ? 'Tomorrow' : fmtShort(k)}`,
          detail: `<span style="color:${d.items.length ? 'var(--label)' : 'var(--label2)'}">${label}${done ? ' ✓' : ''}</span>` });
      }).join('')}</div>
      <div class="footnote">Missed a workout? It waits for you and the rest moves along. Can't make a day? Open it in Today and tap Move on the workout: only that workout moves, the rest of the plan stays where it is.</div>
      <div class="group" style="margin-top:24px"><button class="cell destructive" id="endP">End plan</button></div>`
    : `<button class="primary" id="startP" ${p.days.length ? '' : 'disabled'}>Start plan</button>`}
    <div class="group" style="margin-top:24px"><button class="cell action" id="sendP" ${p.days.length ? '' : 'disabled'}>${ICON_GIFT}Send to a friend</button></div>`;
  $('back').onclick = () => go('wList');
  $('editP').onclick = () => go('pEdit', { pdraft: { id: p.id, name: p.name, weeks: p.weeks, days: p.days.map(d => ({ ...d })) } });
  if ($('startP')) $('startP').onclick = () => openSheet({ type: 'planStart', planId: p.id });
  $('sendP').onclick = () => openSheet({ type: 'sendTo', kind: 'plan', id: p.id });
  app.querySelectorAll('[data-goday]').forEach(b => b.onclick = () => { const k = b.dataset.goday; state.views.workouts = 'wList'; state.tab = 'today'; state.views.today = 'day'; state.selected = k; state.weekStart = startOfWeek(parse(k)); render(); window.scrollTo(0, 0); });
  if ($('endP')) $('endP').onclick = () => confirmAction({ title: `End ${p.name}?`, message: "Days you've already trained are kept; the planned days ahead disappear.", action: 'End plan', onOk: () => {
    // Keep days already filled in; future planned days disappear
    for (const k in data.days) if (k >= tk && (data.days[k].plan || data.days[k].rest) && !hasSets(k) && !data.days[k].session) delete data.days[k];
    data.activePlan = null; save(); state.pending = null; render();
  } });
}

// Says why a form can't be saved, under the field it's about
function formError(id, text, field) {
  haptic('error');
  const e = $(id); e.textContent = text;
  if (field) field.focus(); else e.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
}
function renderPlanEdit() {
  const dr = state.pdraft;
  if (!dr) return go('wList');
  const rows = dr.days.map((d, i) => {
    const w = woById(d.workoutId);
    return `<div class="cell-wrap drag-row" style="display:flex;align-items:center">
      <button class="circle" data-rmday="${i}" aria-label="Remove day ${i + 1}" style="color:var(--red);margin-left:8px;width:36px;height:36px">${svg('<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/><path d="M8 12h8" stroke="#fff" stroke-width="2.2"/>', 22)}</button>
      ${cell({ attrs: `data-day="${i}" style="padding-left:4px;padding-right:4px"`, main: `<span class="daynum">${i + 1}</span>${w ? esc(w.name) : '<span style="color:var(--label2)">Rest</span>'}`, detail: w ? plural(w.items.length, 'exercise') : '' })}
      <button class="grip" aria-label="Drag to reorder">${ICON_GRIP}</button>
    </div>`;
  }).join('');
  app.innerHTML = `
    <header class="nav">${closeBtn('cancel')}<span class="spacer"></span><b class="title">${dr.id ? 'Edit Plan' : 'New Plan'}</b><span class="spacer"></span>${okBtn('saveP')}</header>
    <div class="group" style="margin-top:8px"><input class="field-input" id="pName" placeholder="Plan name, e.g. Push pull legs" autocomplete="off" style="font-size:20px;font-weight:600"></div>
    <div class="err" id="pErr"></div>
    <div class="section">Rotation</div>
    <div class="group"><div id="dayRows">${rows}</div>
      <div class="cell-wrap"><button class="cell action" id="addDay">${plusLead}Add workout day</button></div>
      <div class="cell-wrap"><button class="cell action" id="addRest">${plusLead}Add rest day</button></div></div>
    <div class="footnote">The days repeat in this order. Tap a day to change it, drag ≡ to reorder.</div>
    <div class="section">Length</div>
    <div class="group"><div class="set-row"><span class="lbl">Run for</span>
      <div class="mini-stepper"><button id="wkMinus" aria-label="Shorter">−</button><span style="min-width:84px">${dr.weeks ? plural(dr.weeks, 'week') : 'Ongoing'}</span><button id="wkPlus" aria-label="Longer">+</button></div></div></div>
    ${dr.id ? `<div class="group" style="margin-top:28px"><button class="cell destructive" id="delP">Delete Plan</button></div>` : ''}`;
  const name = $('pName');
  name.value = dr.name;
  name.oninput = () => { dr.name = name.value; $('pErr').textContent = ''; };
  const back = () => go(dr.id ? 'pView' : 'wList', { pdraft: null });
  $('cancel').onclick = back;
  $('addDay').onclick = () => openSheet({ type: 'planDay', index: dr.days.length, isNew: true });
  $('addRest').onclick = () => { dr.days.push({ workoutId: null }); render(); };
  app.querySelectorAll('[data-day]').forEach(b => b.onclick = () => openSheet({ type: 'planDay', index: Number(b.dataset.day) }));
  app.querySelectorAll('[data-rmday]').forEach(b => { const day = dr.days[Number(b.dataset.rmday)]; b.onclick = () => { haptic('impact'); collapseOut(b.closest('.cell-wrap'), () => { dr.days = dr.days.filter(d => d !== day); }); }; });
  makeSortable($('dayRows'), (from, to) => { dr.days.splice(to, 0, dr.days.splice(from, 1)[0]); render(); });
  $('wkMinus').onclick = () => { haptic(); dr.weeks = Math.max(0, (dr.weeks || 0) - 1); render(); };
  $('wkPlus').onclick = () => { haptic(); dr.weeks = Math.min(52, (dr.weeks || 0) + 1); render(); };
  $('saveP').onclick = () => {
    const nm = dr.name.trim();
    if (!nm) return formError('pErr', 'Give the plan a name.', name);
    if (!dr.days.some(d => woById(d.workoutId))) return formError('pErr', 'Add at least one workout day.');
    const old = dr.id && planById(dr.id);   // (gone if another device deleted it meanwhile: then it's made again)
    let id = old && dr.id;
    if (old) Object.assign(old, { name: nm, weeks: dr.weeks, days: dr.days });
    else { id = uid(); data.plans.push({ id, name: nm, weeks: dr.weeks, days: dr.days }); }
    save(); go('pView', { pdraft: null, planId: id });
  };
  if ($('delP')) $('delP').onclick = () => confirmAction({ title: 'Delete this plan?', action: 'Delete Plan', onOk: () => {
    if (data.activePlan && data.activePlan.planId === dr.id) data.activePlan = null;
    data.plans = data.plans.filter(p => p.id !== dr.id);
    save(); go('wList', { pdraft: null });
  } });
}

/* Sheet: pick what a rotation day is */
function sheetPlanDay(el) {
  const s = state.sheet, dr = state.pdraft;
  const cur = dr.days[s.index];
  const list = data.workouts.slice().sort(byName);
  el.innerHTML = sheetOpen('Choose day', `${closeBtn('sCancel')}<b>Day ${s.index + 1}</b><span></span>`, `
    <div class="group">
      <button class="cell" data-w="">${'<span class="main" style="color:var(--label2)">Rest</span>'}${cur && !cur.workoutId && !s.isNew ? `<span class="chev" style="color:var(--tint)">${ICON_OK}</span>` : ''}</button>
    </div>
    <div class="section">Workouts</div>
    ${list.length ? `<div class="group">${list.map(w => `<button class="cell" data-w="${w.id}"><span class="main"><div>${esc(w.name)}</div><div class="sub">${plural(w.items.length, 'exercise')}</div></span>${cur && cur.workoutId === w.id ? `<span class="chev" style="color:var(--tint)">${ICON_OK}</span>` : ''}</button>`).join('')}</div>`
      : '<div class="group"><div class="empty">No workouts yet. Switch to Workouts at the top of this tab and create some first.</div></div>'}`);
  $('sCancel').onclick = () => closeSheet();
  el.querySelectorAll('[data-w]').forEach(b => b.onclick = () => {
    const v = { workoutId: b.dataset.w || null };
    if (s.isNew) dr.days.push(v); else dr.days[s.index] = v;
    closeSheet(); render();
  });
}

/* Sheet: start a plan (date + which day to start on) */
function sheetPlanStart(el) {
  const s = state.sheet, p = planById(s.planId), ap = activePlan();
  const replacing = ap && ap.planId !== p.id ? planById(ap.planId) : null;
  s.date = s.date || todayKey();
  el.innerHTML = sheetOpen('Start plan', `${closeBtn('sCancel')}<b>Start ${esc(p.name)}</b><span></span>`, `
    <div class="group">
      <div class="set-row"><span class="lbl">First day</span><input type="date" id="pDate" class="date-input" value="${s.date}"></div>
    </div>
    <div class="section">Start with</div>
    <div class="group"><div class="wheels">${wheelHTML('wDay', p.days.map((d, i) => ({ v: i, label: `Day ${i + 1} · ${planDayLabel(p, i)}` })))}</div></div>
    ${replacing ? `<div class="footnote" style="color:var(--red)">This ends ${esc(replacing.name)}. Days you've already trained are kept.</div>` : ''}
    <button class="primary" id="sGo">${replacing ? 'Replace and start' : 'Start plan'}</button>`);
  initWheel('wDay', 0);
  $('pDate').onchange = e => { s.date = e.target.value || todayKey(); };
  $('sCancel').onclick = () => closeSheet();
  $('sGo').onclick = () => {
    const first = s.date, startIdx = wheelIndex('wDay');
    for (const k in data.days) if (k >= todayKey() && (data.days[k].plan || data.days[k].rest) && !hasSets(k) && !data.days[k].session) delete data.days[k];
    data.activePlan = { planId: p.id, begin: first, start: dk(addDays(parse(first), -startIdx)) };
    haptic('success'); save(); state.sheet = null;
    render();
  };
}

/* ================= WORKOUTS tab ================= */
function renderWorkoutList() {
  const list = data.workouts.slice().sort(byName);
  const seg = state.wSeg;
  const head = `
    <header class="nav"></header>
    <div class="large-title">Workouts</div>
    <div class="seg"><button data-wseg="plans" class="${seg === 'plans' ? 'on' : ''}">Plans</button><button data-wseg="workouts" class="${seg === 'workouts' ? 'on' : ''}">Workouts</button></div>`;
  if (seg === 'plans') {
    app.innerHTML = head + renderPlanList();
    app.querySelectorAll('[data-wseg]').forEach(b => b.onclick = () => { if (state.wSeg !== b.dataset.wseg) state.soft = true; state.wSeg = remember('tt.wSeg', b.dataset.wseg); render(); });
    $('newP').onclick = () => go('pEdit', { pdraft: { id: null, name: '', weeks: 8, days: [] } });
    app.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => go('pView', { planId: b.dataset.plan }));
    return;
  }
  app.innerHTML = head + `
    ${list.length ? `<div class="group">${list.map(w => cell({ attrs: `data-id="${w.id}"`, main: esc(w.name),
      sub: `${plural(w.items.length, 'exercise')} · ${plural(w.items.reduce((a, i) => a + i.sets, 0), 'set')}` })).join('')}</div>` : ''}
    <button class="btn-tinted" id="newW">${ICON_PLUS} Create a new workout</button>`;
  const create = () => go('wEdit', { draft: { id: null, name: '', items: [] } });
  $('newW').onclick = create;
  app.querySelectorAll('[data-wseg]').forEach(b => b.onclick = () => { if (state.wSeg !== b.dataset.wseg) state.soft = true; state.wSeg = remember('tt.wSeg', b.dataset.wseg); render(); });
  app.querySelectorAll('[data-id]').forEach(b => b.onclick = () => {
    const w = woById(b.dataset.id);
    go('wEdit', { draft: { id: w.id, name: w.name, items: w.items.map(i => ({ ...i })) } });
  });
}

function renderWorkoutEdit() {
  const dr = state.draft;
  if (!dr) return go('wList');
  const usedIn = dr.id ? data.plans.filter(p => p.days.some(d => d.workoutId === dr.id)) : [];
  const rows = dr.items.map((it, i) => {
    const ex = exById(it.exId);
    return `<div class="cell-wrap drag-row" style="display:flex;align-items:center">
      <button class="circle" data-rm="${i}" aria-label="Remove" style="color:var(--red);margin-left:8px;width:36px;height:36px">${svg('<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/><path d="M8 12h8" stroke="#fff" stroke-width="2.2"/>', 22)}</button>
      ${cell({ attrs: `data-sets="${i}" style="padding-left:4px;padding-right:4px"`, main: esc(ex ? ex.name : 'Deleted exercise'), detail: plural(it.sets, 'set') })}
      <button class="grip" aria-label="Drag to reorder">${ICON_GRIP}</button>
    </div>`;
  }).join('');
  app.innerHTML = `
    <header class="nav">${closeBtn('cancel')}<span class="spacer"></span><b class="title">${dr.id ? 'Edit Workout' : 'New Workout'}</b><span class="spacer"></span>${okBtn('saveW')}</header>
    <div class="group" style="margin-top:8px"><input class="field-input" id="wName" placeholder="Workout name, e.g. Push day" autocomplete="off" style="font-size:20px;font-weight:600"></div>
    <div class="err" id="wErr"></div>
    <div class="section">Exercises</div>
    <div class="group"><div id="wList">${rows}</div><div class="cell-wrap"><button class="cell action" id="addToW">${plusLead}Add exercise</button></div></div>
    ${dr.items.length ? `<div class="group" style="margin-top:28px"><button class="cell action" id="sendW">${ICON_GIFT}Send to a friend</button></div>` : ''}
    ${dr.id ? `<div class="group" style="margin-top:14px"><button class="cell destructive" id="delW">Delete Workout</button></div>` : ''}`;
  const name = $('wName');
  name.value = dr.name;
  name.oninput = () => { dr.name = name.value; $('wErr').textContent = ''; };
  $('cancel').onclick = () => go('wList', { draft: null });
  $('addToW').onclick = () => openSheet({ type: 'addToWorkout', step: 'pick', q: '' });
  if ($('sendW')) $('sendW').onclick = () => openSheet({ type: 'sendTo', kind: 'workout', id: dr.id, draft: { name: dr.name.trim() || 'Workout', items: dr.items.map(i => ({ ...i })) } });
  app.querySelectorAll('[data-sets]').forEach(b => b.onclick = () => openSheet({ type: 'setCount', index: Number(b.dataset.sets) }));
  app.querySelectorAll('[data-rm]').forEach(b => { const it = dr.items[Number(b.dataset.rm)]; b.onclick = () => { haptic('impact'); collapseOut(b.closest('.cell-wrap'), () => { dr.items = dr.items.filter(i => i !== it); }); }; });
  makeSortable($('wList'), (from, to) => { dr.items.splice(to, 0, dr.items.splice(from, 1)[0]); render(); });
  $('saveW').onclick = () => {
    const nm = dr.name.trim();
    if (!nm) return formError('wErr', 'Give the workout a name.', name);
    const old = dr.id && woById(dr.id);   // (gone if another device deleted it meanwhile: then it's made again)
    if (old) Object.assign(old, { name: nm, items: dr.items });
    else data.workouts.push({ id: uid(), name: nm, items: dr.items });
    save(); go('wList', { draft: null });
  };
  if ($('delW')) $('delW').onclick = () => confirmAction({
    title: usedIn.length ? `Used in ${usedIn.map(p => p.name).join(', ')}. Those days will become rest days.` : 'Delete this workout?', action: 'Delete Workout', onOk: () => {
      data.workouts = data.workouts.filter(w => w.id !== dr.id);
      save(); go('wList', { draft: null });
    } });
}

/* ================= Cloud: accounts + sync (Firebase) ================= */
// Local-first: the app always reads and writes the copy on this device. When you're signed in,
// every change is sent to your account, and changes from your other devices are merged in.
// Each record is its own document; a record is newer when its `u` (updated) time is higher.
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCvoT-mdnLPmgy33VbsBNngtGHsJ6KoNOc',
  authDomain: 'workout-tracker-705ae.firebaseapp.com',
  projectId: 'workout-tracker-705ae',
  storageBucket: 'workout-tracker-705ae.firebasestorage.app',
  messagingSenderId: '366945347041',
  appId: '1:366945347041:web:64698c9f5e6232efad9ea0',
};
const cloud = { fb: null, auth: null, db: null, user: null, status: 'off', error: '', unsubs: [], timer: null, sync: null, ready: false };

// How each part of the data maps to a Firestore collection under users/{uid}/
const COLS = {
  exercises: { get: () => Object.fromEntries(data.exercises.map(e => [e.id, e])), set: m => { data.exercises = Object.values(m); } },
  workouts: { get: () => Object.fromEntries(data.workouts.map(w => [w.id, w])), set: m => { data.workouts = Object.values(m); } },
  days: { get: () => ({ ...data.days }), set: m => { data.days = m; } },
  sets: { get: () => Object.fromEntries(data.sets.map(s => [s.id, s])), set: m => { data.sets = Object.values(m); } },
  plans: { get: () => Object.fromEntries(data.plans.map(p => [p.id, p])), set: m => { data.plans = Object.values(m); } },
  meta: {
    get: () => ({ settings: data.settings, active: data.activePlan || { planId: null } }),
    set: m => {
      if (m.settings) data.settings = migrate({ exercises: [], days: {}, sets: [], settings: m.settings }).settings;
      if (m.active) data.activePlan = m.active.planId ? m.active : null;
    },
  },
};
const hash = str => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const syncKey = uid => 'tt.sync.' + uid;
const loadSync = uid => { try { return JSON.parse(localStorage.getItem(syncKey(uid))) || null; } catch (e) { return null; } };
// What was last synced is written a moment later (it's large and changes in bursts); always before the app is put away.
// Not when the data itself couldn't be saved: after a reload, what's missing here would look deleted.
const saveSyncNow = () => { clearTimeout(saveSyncNow.t); saveSyncNow.t = null; try { if (cloud.user && cloud.sync && !saveError) localStorage.setItem(syncKey(cloud.user.uid), JSON.stringify(cloud.sync)); } catch (e) {} };
const saveSync = () => { if (!saveSyncNow.t) saveSyncNow.t = setTimeout(saveSyncNow, 1500); };
// A set only ever changes its weight, reps or slot, so its hash is remembered until one of those changes
const recHashes = new WeakMap();
function recHash(col, rec) {
  if (col !== 'sets') return hash(JSON.stringify(rec));
  const c = recHashes.get(rec);
  if (c && c.w === rec.weight && c.r === rec.reps && c.s === rec.slot) return c.h;
  const h = hash(JSON.stringify(rec)); recHashes.set(rec, { w: rec.weight, r: rec.reps, s: rec.slot, h }); return h;
}
const stripRec = d => { const r = { ...d }; delete r.u; delete r.deleted; return r; };

function setCloudStatus(s, err = '') {
  cloud.status = s; cloud.error = err;
  const el = document.getElementById('syncStatus');
  if (el) el.textContent = cloudStatusText();
}
function cloudStatusText() {
  return { off: 'Not signed in', connecting: 'Connecting…', syncing: 'Syncing…', synced: 'Backed up', offline: 'Offline — will sync later', error: 'Sync problem: ' + cloud.error }[cloud.status] || '';
}

async function initCloud() {
  try {
    const fb = cloud.fb = await import('./firebase-346e04e6.js'); // file name changes with its contents, so an old cached copy is never used
    const app = fb.initializeApp(FIREBASE_CONFIG);
    cloud.auth = fb.initializeAuth(app, { persistence: [fb.indexedDBLocalPersistence, fb.browserLocalPersistence], popupRedirectResolver: fb.browserPopupRedirectResolver });
    cloud.db = fb.initializeFirestore(app, { localCache: fb.persistentLocalCache({ tabManager: fb.persistentSingleTabManager() }) });
    fb.getRedirectResult(cloud.auth).catch(e => { cloud.authError = friendlyAuthError(e); render(); });
    fb.onAuthStateChanged(cloud.auth, user => {
      stopListening();
      stopFriends();
      stopLibrary();
      syncGen++;
      cloud.user = user; cloud.sync = null;
      if (user) startSync(); else setCloudStatus('off');
      bgRender();
    });
    cloud.ready = true;
  } catch (e) {
    cloud.ready = false;
    setCloudStatus('error', 'could not load sign-in (are you offline?)');
  }
  window.addEventListener('online', resumeSync);
}

// The data on this device belongs to one account. If a different account signs in here,
// put the previous person's data aside (kept on this device) instead of uploading it to the new account.
// Returns whether the data here already belonged to this account and is all there: only then does what was last synced with
// it still describe this device (β's claimLocalData).
function claimLocalData(uid) {
  let owner = null;
  try { owner = localStorage.getItem('tt.owner'); } catch (e) {}
  if (owner === uid) return loadedWhole;
  if (owner) {
    try { localStorage.setItem('tt.v1.' + owner, JSON.stringify(data)); } catch (e) {}
    let mine = null;
    try { mine = JSON.parse(localStorage.getItem('tt.v1.' + uid)); } catch (e) {}
    padClose(); stopRest(); pausedAt = {}; savePaused();
    state.drafts = {}; state.keptVideos = {}; state.selected = todayKey(); state.weekStart = startOfWeek(new Date());
    data = migrate(mine && mine.exercises && mine.sets ? mine : { exercises: [], days: {}, sets: [], workouts: [], settings: prefsOnly() });
    saveLocal();
    applyTheme();
  }
  try { localStorage.setItem('tt.owner', uid); } catch (e) {}
  return false;
}
// The settings that belong to the phone rather than to a person (an empty start keeps them)
const prefsOnly = () => { const { units, theme, weekStart, defaultSets, accent } = data.settings; return { units, theme, weekStart, defaultSets, ...(accent ? { accent } : {}) }; };

let syncGen = 0;   // moves on at every sign-in/out and restart, so late answers are ignored
async function startSync() {
  const fb = cloud.fb, uid = cloud.user.uid, gen = ++syncGen;
  stopListening();
  // What was last synced only describes this device's data if it already belonged to this account. Otherwise (another account
  // was here in between, or the local copy was lost) start over with a full merge: using the old record would make everything
  // missing here look deleted, and wipe it from the account.
  const same = claimLocalData(uid);
  if (!data.settings.name && cloud.user.displayName) { data.settings.name = cloud.user.displayName; save(); }
  cloud.sync = same ? loadSync(uid) : null;
  setCloudStatus('connecting');
  try {
    if (!cloud.sync) {
      // First time this device signs in to this account: download everything once and merge it in. Nothing is sent, and what
      // was synced isn't remembered, until all of it is here (half of it would overwrite the account's own copy).
      const st = { since: 0, maps: {} };
      for (const col of Object.keys(COLS)) {
        st.maps[col] = {};
        const snap = await fb.getDocs(fb.collection(cloud.db, 'users', uid, col));
        if (gen !== syncGen) return;
        // An empty answer from the empty offline copy would look like an empty account
        if (snap.metadata && snap.metadata.fromCache) throw Object.assign(new Error('unavailable'), { code: 'unavailable' });
        const local = COLS[col].get(), units = data.settings.units;
        snap.forEach(d => {
          const v = d.data();
          st.since = Math.max(st.since, v.u || 0);
          if (v.deleted) { delete local[d.id]; return; }
          const rec = stripRec(v);
          local[d.id] = rec;                                   // the account's copy wins on a clash
          st.maps[col][d.id] = hash(JSON.stringify(rec));
        });
        COLS[col].set(local);
        if (col === 'meta') metaChanged(units);
      }
      cloud.sync = st;
      loadedWhole = true;
      saveLocal();
      saveSync();
      bgRender();
    }
    listen();
    if (!friends.unsub) startFriends();
    if (!lib.unsub) startLibrary();
    await pushChanges();                                       // upload anything only this device has
  } catch (e) {
    if (gen !== syncGen) return;
    setCloudStatus(navigator.onLine ? 'error' : 'offline', e.code || e.message);
    if (!cloud.sync) retryPush();
  }
}
// Send what's waiting, or carry on with a first download that didn't get through
function resumeSync() { if (cloud.user && !cloud.deleting) { if (cloud.sync) pushChanges(); else startSync(); } }
// Settings arrived from the account: show them. Numbers typed but not ticked were in the old unit.
function metaChanged(unitsBefore) {
  if (data.settings.units !== unitsBefore) { padHide(); state.drafts = {}; }
  state.weekStart = startOfWeek(addDays(state.weekStart, 3));   // (from the middle of the week shown, so it stays on that week)
  applyTheme();
}

// Live updates from your other devices
function listen() {
  const fb = cloud.fb, uid = cloud.user.uid, gen = syncGen;
  // The query stays the same from one launch to the next (it moves on about once a month): Firestore can then answer it
  // from its last answer plus what changed, instead of reading every record kept on the phone to work it out again.
  // (Records it returns that haven't changed are skipped below, so starting a bit further back costs very little.)
  if (!cloud.sync.from || (cloud.sync.since || 0) - cloud.sync.from > 30 * 864e5) {
    cloud.sync.from = Math.max(0, (cloud.sync.since || 0) - 5 * 60 * 1000);   // small margin for clock differences
    saveSync();
  }
  const since = cloud.sync.from;
  for (const col of Object.keys(COLS)) {
    const q = fb.query(fb.collection(cloud.db, 'users', uid, col), fb.where('u', '>', since));
    cloud.unsubs.push(fb.onSnapshot(q, snap => {
      let changed = false;
      if (gen !== syncGen || !cloud.sync) return;
      const local = COLS[col].get(), units = data.settings.units;
      const map = cloud.sync.maps[col] = cloud.sync.maps[col] || {};
      snap.docChanges().forEach(ch => {
        if (ch.doc.metadata.hasPendingWrites || ch.type === 'removed') return; // our own write echoing back
        const v = ch.doc.data();
        cloud.sync.since = Math.max(cloud.sync.since, v.u || 0);
        if (v.deleted) { if (local[ch.doc.id]) { delete local[ch.doc.id]; changed = true; } delete map[ch.doc.id]; return; }
        const rec = stripRec(v), h = hash(JSON.stringify(rec));
        if (map[ch.doc.id] === h && local[ch.doc.id]) return;
        local[ch.doc.id] = rec; map[ch.doc.id] = h; changed = true;
      });
      saveSync();
      if (changed) {
        COLS[col].set(local);
        if (col === 'meta') metaChanged(units);
        // The exercise you're resting from was taken off its day on another device
        if (rest && !(data.days[rest.date] && data.days[rest.date].items.some(i => i.exId === rest.exId))) stopRest();
        saveLocal();
        bgRender();
      }
      if (!snap.metadata.fromCache && cloud.status !== 'syncing') setCloudStatus('synced');
    }, e => setCloudStatus('error', e.code || e.message)));
  }
}
function stopListening() { cloud.unsubs.forEach(u => u()); cloud.unsubs = []; }

// Send local changes (compares each record with what was last synced)
function scheduleSync() { if (!cloud.user || !cloud.sync) return; clearTimeout(cloud.timer); cloud.timer = setTimeout(pushChanges, 600); }
// Records that differ from what was last synced (and deleted ones)
function syncOps(now) {
  const ops = [];
  for (const col of Object.keys(COLS)) {
    const local = COLS[col].get();
    const map = cloud.sync.maps[col] = cloud.sync.maps[col] || {};
    for (const id in local) {
      const h = recHash(col, local[id]);
      if (map[id] !== h) ops.push({ col, id, body: { ...JSON.parse(JSON.stringify(local[id])), u: now }, h });
    }
    for (const id in map) if (!(id in local)) ops.push({ col, id, body: { deleted: true, u: now }, h: null });
  }
  return ops;
}
// A save the cloud turned down is tried again later: sooner at first, then every few minutes
function retryPush() {
  clearTimeout(cloud.retryT);
  cloud.retryWait = Math.min(300000, (cloud.retryWait || 7500) * 2);
  cloud.retryT = setTimeout(() => { cloud.retryT = null; resumeSync(); }, cloud.retryWait);
}
async function pushChanges() {
  clearTimeout(cloud.timer); cloud.timer = null;
  clearTimeout(cloud.retryT); cloud.retryT = null;
  if (!cloud.user || !cloud.sync || cloud.deleting) return;
  const fb = cloud.fb, uid = cloud.user.uid, sync = cloud.sync;
  const ops = syncOps(Date.now());
  if (!ops.length) { if (cloud.status !== 'error') setCloudStatus(navigator.onLine ? 'synced' : 'offline'); return; }
  setCloudStatus('syncing');
  try {
    for (let i = 0; i < ops.length; i += 400) {
      const part = ops.slice(i, i + 400), batch = fb.writeBatch(cloud.db);
      part.forEach(o => batch.set(fb.doc(cloud.db, 'users', uid, o.col, o.id), o.body));
      // Marked as synced right away (Firestore keeps queued writes and sends them when back online, and nothing is sent
      // twice). If the cloud turns the save down, the marks are taken back, so the records are sent again later.
      const before = part.map(o => sync.maps[o.col][o.id]);
      part.forEach(o => { if (o.h) sync.maps[o.col][o.id] = o.h; else delete sync.maps[o.col][o.id]; });
      saveSync();
      const undo = () => {
        if (cloud.sync !== sync) return;
        part.forEach((o, j) => {
          const m = sync.maps[o.col];
          if (o.h ? m[o.id] !== o.h : o.id in m) return;           // sent again since: that send counts
          if (before[j] === undefined) delete m[o.id]; else m[o.id] = before[j];
        });
        saveSync(); retryPush();
      };
      const sent = batch.commit();
      if (navigator.onLine) await sent.catch(e => { undo(); throw e; }); else sent.catch(e => { undo(); setCloudStatus('error', e.code || e.message); });
    }
    cloud.retryWait = 0;
    setCloudStatus(navigator.onLine ? 'synced' : 'offline');
  } catch (e) {
    setCloudStatus(navigator.onLine ? 'error' : 'offline', e.code || e.message);
  }
}

function friendlyAuthError(e) {
  const c = (e && e.code) || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'Wrong email or password.';
  if (c.includes('email-already-in-use')) return 'There is already an account with that email. Sign in instead.';
  if (c.includes('weak-password')) return 'Use at least 6 characters for the password.';
  if (c.includes('invalid-email')) return "That email address doesn't look right.";
  if (c.includes('popup-closed') || c.includes('cancelled-popup')) return '';
  if (c.includes('network')) return "Couldn't reach the server. Check your connection.";
  if (c.includes('unauthorized-domain')) return 'This web address is not allowed yet (add it under Authentication → Settings → Authorized domains).';
  if (c.includes('operation-not-allowed')) return 'This sign-in method is turned off in Firebase.';
  if (c.includes('too-many-requests')) return 'Too many attempts. Wait a moment and try again.';
  return 'Sign-in failed (' + (c || e.message || 'unknown error') + ').';
}

/* Sign-in sheet */
const ICON_GOOGLE = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;
function sheetSignin(el) {
  const s = state.sheet;
  s.mode = s.mode || 'signin';
  const create = s.mode === 'create';
  el.innerHTML = sheetOpen('Sign in', `${closeBtn('sCancel')}<b>${create ? 'Create account' : 'Sign in'}</b><span></span>`, `
    <div class="finish-sub" style="margin:0 8px 14px">Back up your workouts, use them on all your devices, and add friends.</div>
    <button class="google-btn" id="gBtn">${ICON_GOOGLE}<span>Continue with Google</span></button>
    <div class="or"><span>or use email</span></div>
    <div class="group">
      <input class="field-input" id="aEmail" type="email" inputmode="email" autocomplete="email" placeholder="Email" value="${esc(s.email || '')}">
      <div style="border-top:.5px solid var(--sep);margin:0 18px"></div>
      <input class="field-input" id="aPass" type="password" autocomplete="${create ? 'new-password' : 'current-password'}" placeholder="${create ? 'Choose a password (6+ characters)' : 'Password'}">
    </div>
    <div class="err" id="aErr">${esc(s.err || cloud.authError || '')}</div>
    ${s.msg ? `<div class="finish-sub" style="margin:10px 8px 0;color:var(--green)">${esc(s.msg)}</div>` : ''}
    <button class="primary" id="aGo">${create ? 'Create account' : 'Sign in'}</button>
    <div class="auth-links">
      <button class="tint" id="aMode">${create ? 'I already have an account' : 'Create an account'}</button>
      ${create ? '' : '<button class="tint" id="aForgot">Forgot password?</button>'}
    </div>`);
  cloud.authError = '';
  const email = $('aEmail'), pass = $('aPass');
  email.oninput = () => { s.email = email.value; };
  const busy = on => { ['gBtn', 'aGo'].forEach(id => { const b = $(id); if (b) b.disabled = on; }); };
  const fail = e => { busy(false); s.err = friendlyAuthError(e); s.msg = ''; renderSheet(); };
  $('sCancel').onclick = () => closeSheet();
  $('aMode').onclick = () => { s.mode = create ? 'signin' : 'create'; s.err = ''; s.msg = ''; renderSheet(); };
  if (!cloud.ready) { $('aErr').textContent = 'Sign-in is still loading — check your connection and try again.'; }
  if ($('gBtn')) $('gBtn').onclick = async () => {
    if (!cloud.ready) return;
    busy(true);
    const provider = new cloud.fb.GoogleAuthProvider();
    try { await cloud.fb.signInWithPopup(cloud.auth, provider); closeSheet(); }
    catch (e) {
      if ((e.code || '').includes('popup-blocked') || (e.code || '').includes('operation-not-supported')) {
        try { await cloud.fb.signInWithRedirect(cloud.auth, provider); } catch (e2) { fail(e2); }
      } else fail(e);
    }
  };
  $('aGo').onclick = async () => {
    if (!cloud.ready) return;
    s.err = ''; busy(true);
    try {
      if (create) await cloud.fb.createUserWithEmailAndPassword(cloud.auth, email.value.trim(), pass.value);
      else await cloud.fb.signInWithEmailAndPassword(cloud.auth, email.value.trim(), pass.value);
      closeSheet(); render();
    } catch (e) { fail(e); }
  };
  if ($('aForgot')) $('aForgot').onclick = async () => {
    if (!email.value.trim()) { s.err = 'Type your email above first.'; return renderSheet(); }
    try { await cloud.fb.sendPasswordResetEmail(cloud.auth, email.value.trim()); s.err = ''; s.msg = 'Password reset email sent. Check your inbox.'; renderSheet(); }
    catch (e) { fail(e); }
  };
}

/* ================= SETTINGS tab ================= */
const APP_VERSION = '0.38';
function applyTheme() {
  document.documentElement.dataset.theme = data.settings.theme;
  const pink = data.settings.accent === 'pink';
  if (pink) document.documentElement.dataset.accent = 'pink'; else delete document.documentElement.dataset.accent;
  const dark = data.settings.theme === 'dark' || (data.settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const m = $('themeColor'); if (m) m.content = pink ? (dark ? '#0c040d' : '#fde9f4') : dark ? '#000000' : '#f2f2f7';
}

// Save a backup file of all your data (share sheet on phones, download elsewhere)
async function exportBackup() {
  const json = JSON.stringify(data, null, 2);
  const fname = `training-backup-${todayKey()}.json`;
  try {
    const file = new File([json], fname, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Training backup' }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = fname;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// Units, Appearance and Week starts on are menus, like β's Pickers in its Settings form
const PREF_MENUS = { units: { label: 'Units', options: [['metric', 'kg'], ['imperial', 'lb']] },
                     theme: { label: 'Appearance', options: [['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark']] },
                     accent: { label: 'Color', options: [['blue', 'Blue'], ['pink', 'Pink']] },   // saved as accent: 'pink'; blue = no accent (like β)
                     weekStart: { label: 'Week starts on', options: [[1, 'Monday'], [0, 'Sunday']] } };
const ICON_UPDOWN = svg('<path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4"/>', 14, 2.4);
/* A small menu drawn like iOS's: it grows out of the value you tapped, a ✓ on the current choice; tapping outside closes it */
function openMenu(anchor, options, current, onPick) {
  haptic('select');
  document.querySelectorAll('.imenu').forEach(x => x.remove());
  const el = document.createElement('div');
  el.className = 'imenu';
  el.innerHTML = `<div class="im-box glass" role="menu">${options.map(([v, label]) => `<button role="menuitemradio" aria-checked="${v === current}" data-i="${options.findIndex(o => o[0] === v)}">
    <span class="im-check">${v === current ? ICON_OK : ''}</span>${esc(label)}</button>`).join('')}</div>`;
  document.body.appendChild(el);
  const box = el.firstElementChild, r = anchor.getBoundingClientRect(), vh = window.innerHeight, h = box.offsetHeight;
  const below = r.bottom + 8 + h < vh - 16;
  box.style.right = Math.max(12, window.innerWidth - r.right - 4) + 'px';
  box.style.top = (below ? r.bottom + 8 : Math.max(12, r.top - 8 - h)) + 'px';
  box.style.transformOrigin = `100% ${below ? 0 : 100}%`;
  void box.offsetWidth; el.classList.add('on');
  const close = () => { if (el.classList.contains('out')) return; el.classList.remove('on'); el.classList.add('out'); setTimeout(() => el.remove(), reduceMotion() ? 0 : 260); };
  el.onclick = e => {
    const b = e.target.closest('[data-i]');
    close();
    if (b) { haptic('select'); setTimeout(() => onPick(options[Number(b.dataset.i)][0]), 120); }
  };
  window.addEventListener('scroll', close, { once: true, passive: true });
}
function renderSettings() {
  const st = data.settings;
  const nSets = data.sets.length, nEx = data.exercises.length;
  const initial = (st.name.trim()[0] || '?').toUpperCase();
  app.innerHTML = `
    <header class="nav"></header>
    <div class="large-title">Settings</div>
    <div class="group">
      <div class="profile"><div class="avatar">${esc(initial)}</div><input id="pName" placeholder="Your name" autocomplete="off" maxlength="40" value="${esc(st.name)}" aria-label="Your name"></div>
      ${cloud.user ? `
        <div class="set-row"><span class="main" style="min-width:0"><div class="lbl">Account</div><div class="sub" style="font-size:14px;color:var(--label2);overflow:hidden;text-overflow:ellipsis">${esc(cloud.user.email || cloud.user.displayName || 'Signed in')}</div></span>
          <span class="badge" id="syncStatus">${esc(cloudStatusText())}</span></div>
        <button class="cell destructive" id="signOutBtn" style="justify-content:flex-start">Sign out</button>`
      : `<button class="cell action" id="signIn">${plusLead}Sign in to back up and sync</button>`}
    </div>
    ${cloud.status === 'error' && cloud.user ? `<div class="err">${esc(cloudStatusText())}</div>` : ''}

    <div class="section">Preferences</div>
    <div class="group">
      ${Object.entries(PREF_MENUS).map(([key, m]) => `<button class="set-row menu-row" data-menu="${key}" aria-haspopup="menu"><span class="lbl">${m.label}</span>
        <span class="mval">${esc((m.options.find(o => o[0] === st[key]) || m.options[0])[1])}${ICON_UPDOWN}</span></button>`).join('')}
      <div class="set-row"><span class="lbl">Default sets</span>
        <div class="mini-stepper"><button id="dsMinus" ${st.defaultSets <= 1 ? 'disabled' : ''} aria-label="Fewer default sets">−</button><span>${st.defaultSets}</span><button id="dsPlus" ${st.defaultSets >= 10 ? 'disabled' : ''} aria-label="More default sets">+</button></div></div>
    </div>
    <div class="footnote">Default sets is used when you add a single exercise to a day or to a workout.</div>
    <div class="section">Data</div>
    <div class="group">
      <button class="cell action" id="export">Export backup</button>
      <button class="cell action" id="import">Import backup</button>
    </div>
    <div class="group"><button class="cell destructive" id="erase">Erase all workout data</button></div>
    <div class="footnote">${cloud.user ? 'Your workouts are backed up to your account and synced between your devices.' : "You're not signed in, so your workouts are stored only on this device. Sign in above, or export a backup now and then."}</div>
    <div class="err" id="setErr"></div>
    ${cloud.user ? `<div class="group" style="margin-top:28px"><button class="cell destructive" id="delAcct">Delete account</button></div>
      <div class="footnote">Permanently deletes your account and everything stored about you in the cloud.</div>` : ''}

    <div class="section">About</div>
    <div class="group">
      <div class="set-row"><span class="lbl">Version</span><span class="detail" style="color:var(--label2)">${APP_VERSION}</span></div>
      <a class="cell" href="https://github.com/lukaslundmark1/Workout-Tracker" target="_blank" rel="noopener"><span class="main">Source code</span><span class="detail" style="color:var(--label2)">GitHub</span><span class="chev">${ICON_CHEV}</span></a>
    </div>
    <input type="file" id="importFile" accept="application/json,.json" hidden>`;

  if ($('signIn')) $('signIn').onclick = () => openSheet({ type: 'signin' });
  const name = $('pName');
  name.oninput = () => { st.name = name.value; save(); syncMyNameSoon(); app.querySelector('.avatar').textContent = (name.value.trim()[0] || '?').toUpperCase(); };
  app.querySelectorAll('[data-menu]').forEach(b => b.onclick = () => {
    const key = b.dataset.menu;
    openMenu(b.querySelector('.mval'), PREF_MENUS[key].options, st[key] || PREF_MENUS[key].options[0][0], v => {
      if ((st[key] || PREF_MENUS[key].options[0][0]) === v) return;
      if (key === 'accent' && v === 'blue') delete st.accent; else st[key] = v;
      if (key === 'units') state.drafts = {};            // typed-but-unsaved numbers were in the old unit
      if (key === 'theme' || key === 'accent') applyTheme();
      if (key === 'weekStart') state.weekStart = startOfWeek(parse(state.selected));
      save(); state.pending = null; render();
    });
  });
  $('dsMinus').onclick = () => { haptic(); st.defaultSets = Math.max(1, st.defaultSets - 1); save(); render(); };
  $('dsPlus').onclick = () => { haptic(); st.defaultSets = Math.min(10, st.defaultSets + 1); save(); render(); };

  $('export').onclick = () => exportBackup();
  $('import').onclick = () => $('importFile').click();
  $('signOutBtn') && ($('signOutBtn').onclick = () => openSheet({ type: 'signout' }));
  $('delAcct') && ($('delAcct').onclick = () => openSheet({ type: 'deleteAccount' }));
  $('importFile').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    e.target.value = '';                                  // the same file can be picked again
    const r = new FileReader(), bad = () => { haptic('error'); if ($('setErr')) $('setErr').textContent = "That file isn't a Training backup."; };
    r.onerror = bad;
    r.onload = () => {
      let d;
      try { d = JSON.parse(r.result); if (!d || !Array.isArray(d.exercises) || !Array.isArray(d.sets)) throw 0; d = cleanBackup(d); } catch (err) { return bad(); }
      if ($('setErr')) $('setErr').textContent = '';
      confirmAction({ title: 'Replace everything with this backup?', action: 'Replace everything', onOk: () => replaceData(d),
        message: `${plural(d.exercises.length, 'exercise')}, ${plural(d.sets.length, 'set')} and ${plural(d.workouts.length, 'workout')}.${cloud.user ? " This also replaces what's in your account." : ''}` });
    };
    r.readAsText(f);
  };
  $('erase').onclick = () => confirmAction({ title: `Erase ${plural(nSets, 'set')} and ${plural(nEx, 'exercise')}${cloud.user ? ' on all your devices' : ''}?`, message: "This can't be undone.", action: 'Erase all workout data', onOk: () => {
    replaceData({ exercises: [], days: {}, sets: [], workouts: [], settings: data.settings });
  } });
}
// Everything here becomes something else (a backup, or nothing): what belonged to the old training goes too
function replaceData(d) {
  padHide();
  data = migrate(d);
  state.drafts = {}; state.keptVideos = {}; state.pending = null; state.collapsed.clear();
  if (rest && !data.days[rest.date]) stopRest();
  pausedAt = Object.fromEntries(Object.entries(pausedAt).filter(([key]) => { const i = key.indexOf('|'); return isRunning(key.slice(0, i), key.slice(i + 1)); })); savePaused();
  state.weekStart = startOfWeek(parse(state.selected));
  closeStaleSessions();
  save(); applyTheme(); render();
}

/* ================= FRIENDS ================= */
// Friends are a symmetric link between two people (links/{uidA_uidB}). Each person controls their own
// switches on the link: share[myUid] = whether the other person can see my training (read-only).
// Invites use a short code (codes/{CODE} → uid + name) or a link to the app with #add-CODE.
const friends = { links: [], unsub: null, cache: {}, exCache: {}, error: '', nameTimer: null, gifts: { in: [], out: [], seen: null, error: '' }, giftUnsubs: [] };
const pairId = (a, b) => (a < b ? a + '_' + b : b + '_' + a);
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const fmtCode = c => (c ? c.slice(0, 3) + '-' + c.slice(3) : '');
const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const myName = () => (data.settings.name || '').trim() || (cloud.user && (cloud.user.displayName || (cloud.user.email || '').split('@')[0])) || 'Someone';
const otherOf = l => l.members.find(m => m !== cloud.user.uid);
const nameOf = l => (l.names && l.names[otherOf(l)]) || 'Friend';
const inviteUrl = () => location.origin + location.pathname + '#add-' + data.settings.code;
const isPerm = e => String((e && (e.code || e.message)) || '').includes('permission');
const initialOf = n => (String(n).trim()[0] || '?').toUpperCase();

function startFriends() {
  const fb = cloud.fb, uid = cloud.user.uid;
  friends.error = '';
  ensureCode();
  friends.unsub = fb.onSnapshot(fb.query(fb.collection(cloud.db, 'links'), fb.where('members', 'array-contains', uid)), snap => {
    friends.links = snap.docs.map(d => cleanLink(d.id, d.data())).filter(Boolean);
    friends.links.forEach(l => { if (!l.names || l.names[uid] !== myName()) fb.updateDoc(fb.doc(cloud.db, 'links', l.id), { ['names.' + uid]: myName(), u: Date.now() }).catch(() => {}); });
    renderDock();
    if (['friends', 'friend'].includes(state.views.friends) && state.tab === 'friends') bgRender();
  }, e => { friends.error = isPerm(e) ? 'rules' : (e.code || e.message); if (state.tab === 'friends') bgRender(); });
  startGifts();
  if (state.inviteCode) openSheet({ type: 'addFriend', code: state.inviteCode, auto: true }), (state.inviteCode = null);
}
function stopFriends() { if (friends.unsub) friends.unsub(); friends.unsub = null; friends.links = []; friends.cache = {}; friends.exCache = {}; stopGifts(); }

// Each account gets one friend code, reserved in codes/{CODE}
// Your code is worked out from your account id, so every device shows the same code and it never changes.
// (If that code is ever taken by someone else, the next variant is used.)
function codeFor(uid, variant) {
  const h = (str, seed) => { let x = seed >>> 0; for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; } return x; };
  const a = h(uid + ':' + variant, 2166136261), b = h(variant + ':' + uid, 374761393);
  let out = '';
  for (let i = 0; i < 6; i++) out += CODE_ABC[((i < 3 ? a >>> (i * 5) : b >>> ((i - 3) * 5))) & 31];
  return out;
}
async function ensureCode() {
  const fb = cloud.fb, uid = cloud.user.uid;
  try {
    for (let v = 0; v < 6; v++) {
      const code = codeFor(uid, v);
      const ref = fb.doc(cloud.db, 'codes', code);
      const ex = await fb.getDoc(ref);
      if (ex.exists() && ex.data().uid !== uid) continue;   // taken by someone else
      await fb.setDoc(ref, { uid, name: myName() });
      const old = data.settings.code;
      if (old !== code) {
        // Release an older random code from before this fix, if it's ours
        if (old) fb.getDoc(fb.doc(cloud.db, 'codes', old)).then(d => { if (d.exists() && d.data().uid === uid) fb.deleteDoc(d.ref || fb.doc(cloud.db, 'codes', old)); }).catch(() => {});
        data.settings.code = code; save();
      }
      if (state.tab === 'friends') bgRender();
      return;
    }
  } catch (e) {
    friends.error = isPerm(e) ? 'rules' : (e.code || e.message);
    if (state.tab === 'friends') bgRender();
  }
}
function syncMyNameSoon() {
  if (!cloud.user || !friends.unsub) return;
  clearTimeout(friends.nameTimer);
  friends.nameTimer = setTimeout(() => {
    const fb = cloud.fb, uid = cloud.user.uid;
    if (data.settings.code) fb.setDoc(fb.doc(cloud.db, 'codes', data.settings.code), { uid, name: myName() }).catch(() => {});
    friends.links.forEach(l => fb.updateDoc(fb.doc(cloud.db, 'links', l.id), { ['names.' + uid]: myName(), u: Date.now() }).catch(() => {}));
  }, 1500);
}

async function lookupCode(code) {
  const snap = await cloud.fb.getDoc(cloud.fb.doc(cloud.db, 'codes', code));
  return snap.exists() ? snap.data() : null;
}
async function sendFriendRequest(other, otherName, share) {
  const fb = cloud.fb, me = cloud.user.uid, id = pairId(me, other), ref = fb.doc(cloud.db, 'links', id);
  const ex = await fb.getDoc(ref);
  if (ex.exists()) {
    const l = { id, ...ex.data() };
    if (l.status === 'pending' && l.from === other) return acceptFriend(l, share);   // they already asked you
    throw new Error(l.status === 'accepted' ? "You're already friends." : 'Request already sent.');
  }
  await fb.setDoc(ref, { members: [me, other].sort(), from: me, status: 'pending', share: { [me]: !!share }, names: { [me]: myName(), [other]: otherName || 'Friend' }, u: Date.now() });
}
const acceptFriend = (l, share) => cloud.fb.updateDoc(cloud.fb.doc(cloud.db, 'links', l.id), { status: 'accepted', ['share.' + cloud.user.uid]: !!share, ['names.' + cloud.user.uid]: myName(), u: Date.now() });
const setShare = (l, on) => cloud.fb.updateDoc(cloud.fb.doc(cloud.db, 'links', l.id), { ['share.' + cloud.user.uid]: on, u: Date.now() });
const removeLink = l => cloud.fb.deleteDoc(cloud.fb.doc(cloud.db, 'links', l.id));

// A friend's training (read-only): exercises + the last 120 days of sets and days
async function loadFriend(uid, force) {
  const c = friends.cache[uid];
  if (c && !force && Date.now() - c.at < 60 * 1000) return c;
  const fb = cloud.fb, col = n => fb.collection(cloud.db, 'users', uid, n);
  const cutoff = dk(addDays(new Date(), -120));
  const [ex, sets, days] = await Promise.all([
    fb.getDocs(col('exercises')),
    fb.getDocs(fb.query(col('sets'), fb.where('date', '>=', cutoff))),
    fb.getDocs(fb.query(col('days'), fb.where(fb.documentId(), '>=', cutoff))),
  ]);
  // Their data is written by them, so it's cleaned before use (see "Cleaning data that comes from outside this phone")
  const live = s => s.docs.map(d => ({ ...d.data(), id: d.id })).filter(x => !x.deleted);
  const out = { exercises: live(ex).map(cleanExercise).filter(Boolean), sets: live(sets).map(cleanSet).filter(Boolean),
    days: cleanDays(Object.fromEntries(live(days).map(d => [d.id, d]))), at: Date.now() };
  friends.cache[uid] = out;
  return out;
}
async function loadFriendExercise(uid, exId) {
  const key = uid + '|' + exId;
  if (friends.exCache[key] && Date.now() - friends.exCache[key].at < 60 * 1000) return friends.exCache[key].sets;
  const fb = cloud.fb;
  const snap = await fb.getDocs(fb.query(fb.collection(cloud.db, 'users', uid, 'sets'), fb.where('exId', '==', exId)));
  const sets = snap.docs.map(d => ({ ...d.data(), id: d.id })).filter(x => !x.deleted).map(cleanSet).filter(Boolean);
  friends.exCache[key] = { sets, at: Date.now() };
  return sets;
}

const RULES_HELP = `<div class="group hero" style="text-align:left">
  <h2 style="text-align:center">One more Firebase step</h2>
  <p>Friends needs updated security rules. In the Firebase console, open Firestore → Rules, replace them with the new rules from Claude, and click Publish. Then reopen the app.</p></div>`;

function renderFriends() {
  const head = `<header class="nav"><span class="spacer"></span>${cloud.user ? `<button class="circle glass" id="addF" aria-label="Add friend">${svg('<path d="M12 5v14M5 12h14"/>', 20, 2.4)}</button>` : ''}</header>
    <div class="large-title">Friends</div>`;
  const meCell = `<div class="group"><button class="cell me-cell" id="meCell"><span class="avatar">${esc(initialOf(myLabel()))}</span>
    <span class="main"><div>${esc(myLabel())}</div><div class="sub">Your profile</div></span><span class="chev">${ICON_CHEV}</span></button></div>`;
  const wireMe = () => { $('meCell').onclick = () => go('me', { prof: 'me' }); };
  if (!cloud.user) {
    app.innerHTML = head + meCell + `
      <div class="group hero">
        <div class="hero-icon plain">${ICON_FRIENDS.replace('width="26" height="26"', 'width="52" height="52"')}</div>
        <h2>Train together</h2>
        <p>Add friends, share your training, and follow each other's progress. Sign in to get started.</p>
      </div>
      <button class="primary" id="fSignIn">Sign in</button>`;
    $('fSignIn').onclick = () => openSheet({ type: 'signin' });
    wireMe();
    return;
  }
  if (friends.error === 'rules') { app.innerHTML = head + meCell + RULES_HELP; wireMe(); return; }
  const me = cloud.user.uid;
  const incoming = friends.links.filter(l => l.status === 'pending' && l.from !== me);
  const outgoing = friends.links.filter(l => l.status === 'pending' && l.from === me);
  const accepted = friends.links.filter(l => l.status === 'accepted').sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const avatar = n => `<span class="avatar sm">${esc(initialOf(n))}</span>`;
  const inbox = pendingGifts();
  app.innerHTML = head + meCell + `
    ${inbox.length ? `<div class="section">Inbox</div><div class="group">${inbox.map(g => `<button class="cell" data-gift="${esc(g.id)}"><span class="inbox-ic">${ICON_GIFT}</span>
      <span class="main"><div>${esc(g.name)}</div><div class="sub">From ${esc(g.fromName || 'a friend')} · ${giftSummary(g.kind, g.payload || {})}</div></span><span class="chev">${ICON_CHEV}</span></button>`).join('')}</div>` : ''}
    ${friends.gifts.error === 'rules' ? `<div class="err">Sending workouts and plans needs the new Firebase rules. Open Firestore → Rules, paste the rules from Claude and click Publish.</div>` : ''}
    <div class="group code-card">
      <div class="lb-label">Your friend code</div>
      <div class="code">${data.settings.code ? esc(fmtCode(data.settings.code)) : '<span style="color:var(--label3)">······</span>'}</div>
      <div class="code-btns">
        <button class="capsule glass" id="shareInv" ${data.settings.code ? '' : 'disabled'}>${svg('<path d="M12 3v12M7 8l5-5 5 5M5 14v5h14v-5"/>', 17, 2)} Share invite</button>
        <button class="capsule glass" id="copyCode" ${data.settings.code ? '' : 'disabled'}>${svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>', 17, 2)} <span id="copyLbl">Copy code</span></button>
      </div>
    </div>
    ${friends.error ? `<div class="err">${esc(friends.error)}</div>` : ''}
    ${incoming.length ? `<div class="section">Requests</div><div class="group">${incoming.map(l => `
      <div class="set-row"><span class="main">${avatar(nameOf(l))}${esc(nameOf(l))}</span>
        <span style="display:flex;gap:6px"><button class="capsule tint-fill" data-acc="${esc(l.id)}">Accept</button><button class="circle" data-dec="${esc(l.id)}" aria-label="Decline" style="width:36px;height:36px;color:var(--label2)">${ICON_X}</button></span></div>`).join('')}</div>` : ''}
    <div class="section">Friends</div>
    ${accepted.length ? `<div class="group">${accepted.map(l => {
      const o = otherOf(l), theyShare = l.share && l.share[o], iShare = l.share && l.share[me];
      return `<button class="cell" data-friend="${esc(l.id)}"><span class="avatar sm">${esc(initialOf(nameOf(l)))}</span><span class="main"><div>${esc(nameOf(l))}</div>
        <div class="sub">${theyShare ? 'Shares their training' : 'Not sharing'}${iShare ? ' · you share yours' : ''}</div></span><span class="chev">${ICON_CHEV}</span></button>`;
    }).join('')}</div>` : `<div class="group"><div class="empty">No friends yet. Share your code, or tap + to add someone by their code.</div></div>`}
    ${outgoing.length ? `<div class="section">Sent</div><div class="group">${outgoing.map(l => `
      <div class="set-row"><span class="main">${avatar(nameOf(l))}${esc(nameOf(l))}</span>
        <span style="display:flex;align-items:center;gap:8px"><span class="badge">Waiting</span><button class="circle" data-dec="${esc(l.id)}" aria-label="Cancel request" style="width:36px;height:36px;color:var(--label2)">${ICON_X}</button></span></div>`).join('')}</div>` : ''}`;

  wireMe();
  $('addF').onclick = () => openSheet({ type: 'addFriend', code: '' });
  $('shareInv').onclick = async () => {
    const text = `Add me on Training tracker — my friend code is ${fmtCode(data.settings.code)}`;
    try { if (navigator.share) { await navigator.share({ title: 'Training tracker', text, url: inviteUrl() }); return; } } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text + '\n' + inviteUrl()); $('copyLbl').textContent = 'Copied'; } catch (e) {}
  };
  $('copyCode').onclick = async () => { try { await navigator.clipboard.writeText(fmtCode(data.settings.code)); $('copyLbl').textContent = 'Copied'; setTimeout(() => { const c = $('copyLbl'); if (c) c.textContent = 'Copy code'; }, 1500); } catch (e) {} };
  app.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => openSheet({ type: 'acceptFriend', id: b.dataset.acc }));
  app.querySelectorAll('[data-gift]').forEach(b => b.onclick = () => openSheet({ type: 'gift', id: b.dataset.gift }));
  app.querySelectorAll('[data-dec]').forEach(b => b.onclick = () => { const l = friends.links.find(x => x.id === b.dataset.dec); if (l) removeLink(l).catch(e => { friends.error = e.code || e.message; render(); }); });
  app.querySelectorAll('[data-friend]').forEach(b => b.onclick = () => go('friend', { friendLink: b.dataset.friend, prof: b.dataset.friend, friendErr: '' }));
}

function renderFriend() {
  const l = friends.links.find(x => x.id === state.friendLink && x.status === 'accepted');
  if (!l) return go('friends');
  state.prof = l.id;
  const me = cloud.user.uid, o = otherOf(l), name = nameOf(l);
  const theyShare = l.share && l.share[o], iShare = !!(l.share && l.share[me]);
  if (friends.cache[o] && Date.now() - friends.cache[o].at > 60 * 1000 && !state.friendLoading) delete friends.cache[o];
  const c = friends.cache[o];
  let body = '';
  if (!theyShare) body = `<div class="group"><div class="empty">${esc(name)} isn't sharing their training with you.</div></div>`;
  else if (state.friendErr) body = `<div class="err">${esc(state.friendErr)}</div>`;
  else if (!c) body = SKELETON;
  else body = profileBodyHTML(c, true);
  app.innerHTML = `
    <header class="nav">${backBtn('Friends')}<span class="spacer"></span>${theyShare ? `<button class="circle glass" id="fRefresh" aria-label="Refresh">${svg('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>', 18, 2.2)}</button>` : ''}</header>
    <div class="friend-head"><span class="avatar">${esc(initialOf(name))}</span><div class="large-title" style="margin:0">${esc(name)}</div></div>
    ${body}
    ${giftHistoryHTML(l)}
    <div class="section">Your sharing</div>
    <div class="group"><label class="set-row"><span class="lbl">Share my training with ${esc(name)}</span>
      <input type="checkbox" switch class="switch" id="shareSw" ${iShare ? 'checked' : ''}></label></div>
    <div class="footnote">${esc(name)} can see your workouts, sets and progress, but can't change anything.</div>
    <div class="group" style="margin-top:28px"><button class="cell destructive" id="unfriend">Remove friend</button></div>`;
  $('back').onclick = () => go('friends');
  $('shareSw').onchange = e => setShare(l, e.target.checked).catch(err => { friends.error = err.code || err.message; });
  $('unfriend').onclick = () => confirmAction({ title: `Remove ${name} as a friend?`, message: "You'll stop seeing each other's training. You can add each other again with your codes.", action: 'Remove friend', onOk: () => {
    state.pending = null; removeLink(l).catch(e => { friends.error = e.code || e.message; bgRender(); });   // (the page closes when the link goes: renderFriend)
  } });
  if ($('fRefresh')) $('fRefresh').onclick = () => { delete friends.cache[o]; state.friendErr = ''; render(); };
  wireProfileBody();
  wireGiftHistory(l);
  if (theyShare && !c && !state.friendLoading && !state.friendErr) {   // (after an error only Refresh, or opening the page, tries again)
    state.friendLoading = true;
    loadFriend(o).then(() => { state.friendLoading = false; if (state.views.friends === 'friend') bgRender(); })
      .catch(e => { state.friendLoading = false; state.friendErr = isPerm(e) ? "Couldn't load — check that the new Firebase rules are published." : (e.code || e.message); if (state.tab === 'friends' && state.views.friends === 'friend') bgRender(); });
  }
}

/* ================= Sending workouts and plans to friends =================
   A sent item is a document gifts/{id}: { from, to, fromName, toName, kind: 'workout'|'plan', name, payload, status, u }.
   The payload is self-contained (exercises by name, with their details), so it doesn't depend on the sender's ids.
   The recipient sees it in their Inbox and can Add (copies it in) or Decline; the sender sees the status.
   Firestore rules: only friends can send, only the recipient can change the status. */
const GIFT_MAX = { name: 60, instr: 2000, items: 60, days: 120 };   // safety limits on what's accepted from someone else
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

// What gets sent
function exPayload(id) {
  const e = exById(id); if (!e) return null;
  return { name: e.name, track: e.track, muscle: e.muscle || '', equip: e.equip || '', lib: e.lib || '', instructions: e.instructions || '', video: e.video || '' };
}
function workoutPayload(w) {
  return { name: w.name, items: w.items.map(i => ({ ex: exPayload(i.exId), sets: i.sets })).filter(i => i.ex) };
}
function planPayload(p) {
  const ids = [...new Set(p.days.map(d => d.workoutId).filter(id => woById(id)))];
  return { name: p.name, weeks: p.weeks || 0, workouts: ids.map(id => workoutPayload(woById(id))), days: p.days.map(d => ({ w: ids.indexOf(d.workoutId) })) };
}
// Short description of an item, e.g. "Plan · 7-day rotation · 2 workouts" or "Workout · 5 exercises"
function giftSummary(kind, payload) {
  if (kind === 'plan') {
    const days = Array.isArray(payload.days) ? payload.days.length : 0, wo = Array.isArray(payload.workouts) ? payload.workouts.length : 0;
    const weeks = cl.int(payload.weeks, 0, 52);
    return `Plan · ${days}-day rotation · ${plural(wo, 'workout')}${weeks ? ` · ${plural(weeks, 'week')}` : ''}`;
  }
  return `Workout · ${plural(Array.isArray(payload.items) ? payload.items.length : 0, 'exercise')}`;
}

// Bringing a received item in. Everything from the other person is cleaned up first (lengths, numbers, known values).
const TRACK_OK = [TRACK_A.map(t => t.v), TRACK_B.map(t => t.v)];
function importExercise(x) {
  const name = str(x && x.name, GIFT_MAX.name) || 'Exercise';
  const lib = str(x.lib, 80);
  const have = (lib && data.exercises.find(e => e.lib === lib)) || data.exercises.find(e => normName(e.name) === normName(name));
  if (have) return have.id;
  const track = Array.isArray(x.track) && TRACK_OK[0].includes(x.track[0]) && TRACK_OK[1].includes(x.track[1]) ? [x.track[0], x.track[1]] : ['weight', 'reps'];
  const id = uid();
  const rec = { id, name, track, instructions: str(x.instructions, GIFT_MAX.instr), video: ytId(x.video) ? str(x.video, 200) : '',
    muscle: MUSCLES.some(m => m[0] === x.muscle) ? x.muscle : '', equip: EQUIP.some(m => m[0] === x.equip) ? x.equip : '' };
  if (lib && libById(lib)) rec.lib = lib;
  data.exercises.push(rec);
  return id;
}
const uniqueName = (name, list, from) => list.some(x => x.name.toLowerCase() === name.toLowerCase()) ? `${name} (${from})` : name;
function importWorkout(wp, from) {
  const items = (Array.isArray(wp && wp.items) ? wp.items : []).slice(0, GIFT_MAX.items)
    .filter(i => i && i.ex).map(i => ({ exId: importExercise(i.ex), sets: Math.max(1, Math.min(10, parseInt(i.sets, 10) || 3)) }));
  const id = uid();
  data.workouts.push({ id, name: uniqueName(str(wp && wp.name, GIFT_MAX.name) || 'Workout', data.workouts, from), items });
  return id;
}
function importPlan(pp, from) {
  const wids = (Array.isArray(pp.workouts) ? pp.workouts : []).slice(0, GIFT_MAX.days).map(w => importWorkout(w, from));
  const days = (Array.isArray(pp.days) ? pp.days : []).slice(0, GIFT_MAX.days).map(d => ({ workoutId: d && wids[d.w] ? wids[d.w] : null }));
  const id = uid();
  data.plans.push({ id, name: uniqueName(str(pp.name, GIFT_MAX.name) || 'Plan', data.plans, from), weeks: Math.max(0, Math.min(52, parseInt(pp.weeks, 10) || 0)), days: days.length ? days : [{ workoutId: null }] });
  return id;
}

/* What others wrote is cleaned as it arrives, like β's `Gift` and `FriendLink`: text cut to size, numbers and lists checked, so
   nothing after this has to wonder what's in it. (importExercise still checks each exercise's own fields.) */
function giftWorkout(w) {
  w = w && typeof w === 'object' ? w : {};
  return { name: str(w.name, GIFT_MAX.name) || 'Workout', items: (Array.isArray(w.items) ? w.items : []).slice(0, GIFT_MAX.items).filter(i => i && i.ex)
    .map(i => { const x = typeof i.ex === 'object' ? i.ex : {}; return { ex: { ...x, name: str(x.name, GIFT_MAX.name) || 'Exercise', lib: str(x.lib, 80) }, sets: Math.max(1, Math.min(10, parseInt(i.sets, 10) || 3)) }; }) };
}
function cleanGift(id, d) {
  const kind = d.kind === 'plan' ? 'plan' : 'workout', p = d.payload && typeof d.payload === 'object' ? d.payload : {};
  let payload;
  if (kind === 'plan') {
    const workouts = (Array.isArray(p.workouts) ? p.workouts : []).slice(0, GIFT_MAX.days).map(giftWorkout);
    payload = { name: str(p.name, GIFT_MAX.name) || 'Plan', weeks: Math.max(0, Math.min(52, parseInt(p.weeks, 10) || 0)), workouts,
      days: (Array.isArray(p.days) ? p.days : []).slice(0, GIFT_MAX.days).map(x => ({ w: x && Object.hasOwn(workouts, x.w) ? Number(x.w) : -1 })) };
  } else payload = giftWorkout(p);
  return { id, from: cl.text(d.from, 128), to: cl.text(d.to, 128), fromName: str(d.fromName, 60), toName: str(d.toName, 60), kind,
    name: str(d.name, GIFT_MAX.name) || (kind === 'plan' ? 'Plan' : 'Workout'), status: cl.oneOf(d.status, ['pending', 'added', 'declined'], 'pending'), u: cl.num(d.u, 0, 8.64e15), payload };
}
function cleanLink(id, d) {
  if (!Array.isArray(d.members) || d.members.length !== 2) return null;
  const map = (o, f) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).map(([k, v]) => [k, f(v)]));
  return { id, members: d.members.map(m => cl.text(m, 128)), from: cl.text(d.from, 128), status: d.status === 'accepted' ? 'accepted' : 'pending',
    share: map(d.share, v => v === true), names: map(d.names, v => str(v, 60)), u: cl.num(d.u, 0, 8.64e15) };
}
// Live lists of what you've received and sent
function startGifts() {
  const fb = cloud.fb, uid = cloud.user.uid;
  friends.gifts = { in: [], out: [], seen: null, error: '' };
  const onErr = e => { friends.gifts.error = isPerm(e) ? 'rules' : (e.code || e.message); if (state.tab === 'friends') bgRender(); };
  const col = fb.collection(cloud.db, 'gifts');
  friends.giftUnsubs = [
    fb.onSnapshot(fb.query(col, fb.where('to', '==', uid)), snap => {
      const list = snap.docs.map(d => cleanGift(d.id, d.data()));
      const g = friends.gifts;
      // Something new arrived while the app is open: say so
      if (g.seen) list.filter(x => x.status === 'pending' && !g.seen.has(x.id)).forEach(x =>
        toast(`<span class="tic" style="background:var(--tint-soft);color:var(--tint)">${ICON_GIFT}</span><span>${esc(x.fromName || 'A friend')} sent you ${esc(x.name)}<small>Open Friends to add it</small></span>`));
      g.seen = new Set(list.map(x => x.id));
      g.in = list; g.error = '';
      giftsChanged();
    }, onErr),
    fb.onSnapshot(fb.query(col, fb.where('from', '==', uid)), snap => {
      friends.gifts.out = snap.docs.map(d => cleanGift(d.id, d.data()));
      giftsChanged();
    }, onErr),
  ];
}
function stopGifts() { (friends.giftUnsubs || []).forEach(u => u()); friends.giftUnsubs = []; friends.gifts = { in: [], out: [], seen: null, error: '' }; }
const pendingGifts = () => (friends.gifts ? friends.gifts.in.filter(g => g.status === 'pending').sort((a, b) => b.u - a.u) : []);
function giftsChanged() {
  renderDock();
  const v = state.views.friends;
  if (state.sheet && state.sheet.type === 'gift') renderSheet();
  if (state.tab === 'friends' && (v === 'friends' || v === 'friend')) bgRender();
}

// Send one item to one or more friends
async function sendGift(kind, item, links) {
  const fb = cloud.fb, me = cloud.user.uid;
  const payload = kind === 'plan' ? planPayload(item) : workoutPayload(item);
  const sends = links.map(l => fb.setDoc(fb.doc(cloud.db, 'gifts', uid()), {
    from: me, to: otherOf(l), fromName: str(myName(), 60), toName: str(nameOf(l), 60), kind, name: str(item.name, GIFT_MAX.name) || (kind === 'plan' ? 'Plan' : 'Workout'),
    payload, status: 'pending', u: Date.now(),
  }));
  await Promise.all(sends);
}
const whenSent = u => { const r = relDay(dk(new Date(u || Date.now()))); return r === 'Today' || r === 'Yesterday' ? r.toLowerCase() : `on ${r}`; };
const sentToast = (name, links) => haptic('success') || toast(`<span class="tic" style="background:var(--green-soft);color:var(--green)">${ICON_OK}</span><span>Sent ${esc(name)}<small>To ${links.map(l => esc(nameOf(l))).join(', ')}</small></span>`);
const sendErrText = e => isPerm(e) ? 'Sending needs the new Firebase rules. Open Firestore → Rules, paste the rules from Claude and click Publish.' : `Couldn't send (${esc(e.code || e.message)}).`;

function acceptGift(g) {
  const from = str(g.fromName, 40) || 'friend';
  let target;
  if (g.kind === 'plan') target = { view: 'pView', planId: importPlan(g.payload || {}, from) };
  else target = { view: 'wEdit', workoutId: importWorkout(g.payload || {}, from) };
  save();
  g.status = 'added';
  cloud.fb.updateDoc(cloud.fb.doc(cloud.db, 'gifts', g.id), { status: 'added', u: Date.now() }).catch(() => {});
  closeSheet();
  // Open what was added in the Workouts tab
  state.tab = 'workouts';
  if (target.view === 'pView') { state.views.workouts = 'wList'; state.wSeg = remember('tt.wSeg', 'plans'); go('pView', { planId: target.planId }); }
  else { state.views.workouts = 'wList'; state.wSeg = remember('tt.wSeg', 'workouts'); render(); }
  toast(`<span class="tic" style="background:var(--green-soft);color:var(--green)">${ICON_OK}</span><span>${esc(g.name)} added<small>${g.kind === 'plan' ? 'Start it whenever you like' : 'It\'s in your workouts'}</small></span>`);
}
function declineGift(g) {
  g.status = 'declined';
  cloud.fb.updateDoc(cloud.fb.doc(cloud.db, 'gifts', g.id), { status: 'declined', u: Date.now() }).catch(() => {});
  closeSheet();
  render();
}
function unsendGift(g) {
  friends.gifts.out = friends.gifts.out.filter(x => x.id !== g.id);
  cloud.fb.deleteDoc(cloud.fb.doc(cloud.db, 'gifts', g.id)).catch(() => {});
  render();
}

/* Sheet: pick friends to send a workout or plan to */
function sheetSendTo(el) {
  const s = state.sheet;
  const item = s.kind === 'plan' ? planById(s.id) : (s.draft || woById(s.id));
  if (!item) { closeSheet(); return; }
  const accepted = cloud.user ? friends.links.filter(l => l.status === 'accepted').sort((a, b) => nameOf(a).localeCompare(nameOf(b))) : [];
  s.picked = s.picked || [];
  const body = !cloud.user
    ? `<div class="group hero" style="margin-top:0"><p>Sign in and add a friend to send them ${s.kind === 'plan' ? 'plans' : 'workouts'}.</p></div><button class="primary" id="sSignIn">Sign in</button>`
    : !accepted.length
      ? `<div class="group"><div class="empty">No friends yet. Add someone in the Friends tab first.</div></div>`
      : `<div class="group">${accepted.map(l => { const on = s.picked.includes(l.id); return `<button class="cell pick-row ${on ? 'on' : ''}" data-pick="${esc(l.id)}">
          <span class="avatar sm">${esc(initialOf(nameOf(l)))}</span><span class="main">${esc(nameOf(l))}</span>
          <span class="pick-dot" aria-hidden="true">${on ? ICON_CHECK : ''}</span></button>`; }).join('')}</div>
        <div class="footnote">They get their own copy${s.kind === 'plan' ? ', with its workouts and exercises' : ' with its exercises'}. Changes you make later won't affect it.</div>
        <div class="err" id="sendErr">${s.err || ''}</div>
        <button class="primary" id="sGo" ${s.picked.length && !s.busy ? '' : 'disabled'}>${s.busy ? 'Sending…' : s.picked.length > 1 ? `Send to ${s.picked.length} friends` : 'Send'}</button>`;
  el.innerHTML = sheetOpen('Send to a friend', `${closeBtn('sCancel')}<b>Send ${esc(item.name || (s.kind === 'plan' ? 'plan' : 'workout'))}</b><span></span>`, `
    <div class="finish-sub" style="margin:0 8px 12px">${giftSummary(s.kind, s.kind === 'plan' ? planPayload(item) : workoutPayload(item))}</div>${body}`);
  $('sCancel').onclick = () => closeSheet();
  if ($('sSignIn')) $('sSignIn').onclick = () => openSheet({ type: 'signin' });
  el.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
    const id = b.dataset.pick; s.picked = s.picked.includes(id) ? s.picked.filter(x => x !== id) : [...s.picked, id]; s.err = ''; haptic(); renderSheet();
  });
  if ($('sGo')) $('sGo').onclick = () => {
    const links = friends.links.filter(l => s.picked.includes(l.id));
    s.busy = true; renderSheet();
    sendGift(s.kind, item, links).then(() => { if (state.sheet === s) closeSheet(); sentToast(item.name, links); render(); })
      .catch(e => { s.busy = false; s.err = sendErrText(e); if (state.sheet === s) renderSheet(); });
  };
}

/* Sheet: from a friend's page, pick a plan or workout to send them */
function sheetSendPick(el) {
  const s = state.sheet, l = friends.links.find(x => x.id === s.link);
  if (!l) { closeSheet(); return; }
  const row = (kind, x, sub) => `<div class="set-row"><span class="main" style="display:block;min-width:0"><div>${esc(x.name)}</div><div class="sub">${sub}</div></span>
    <button class="capsule tint-fill" data-send="${kind}:${x.id}" ${s.busy ? 'disabled' : ''}>Send</button></div>`;
  el.innerHTML = sheetOpen('Send to ' + nameOf(l), `${closeBtn('sCancel')}<b>Send to ${esc(nameOf(l))}</b><span></span>`, `
    ${data.plans.length ? `<div class="section">Plans</div><div class="group">${plansSorted().map(p => row('plan', p, planSummary(p))).join('')}</div>` : ''}
    ${data.workouts.length ? `<div class="section">Workouts</div><div class="group">${[...data.workouts].sort(byName).map(w => row('workout', w, plural(w.items.length, 'exercise'))).join('')}</div>` : ''}
    ${!data.plans.length && !data.workouts.length ? '<div class="group"><div class="empty">You have no workouts or plans yet. Make some in the Workouts tab.</div></div>' : ''}
    <div class="err">${s.err || ''}</div>`);
  $('sCancel').onclick = () => closeSheet();
  el.querySelectorAll('[data-send]').forEach(b => b.onclick = () => {
    const [kind, id] = b.dataset.send.split(':');
    const item = kind === 'plan' ? planById(id) : woById(id);
    if (!item) return;
    s.busy = true; renderSheet();
    sendGift(kind, item, [l]).then(() => { if (state.sheet === s) closeSheet(); sentToast(item.name, [l]); render(); })
      .catch(e => { s.busy = false; s.err = sendErrText(e); if (state.sheet === s) renderSheet(); });
  });
}

/* Sheet: something a friend sent you — see what's in it, then Add or Decline */
function sheetGift(el) {
  const g = friends.gifts && friends.gifts.in.find(x => x.id === state.sheet.id);
  if (!g) { closeSheet(); return; }
  const p = g.payload || {};
  const exLine = i => {
    const nm = str(i.ex && i.ex.name, GIFT_MAX.name), isNew = !data.exercises.some(e => (i.ex.lib && e.lib === i.ex.lib) || normName(e.name) === normName(nm));
    return `<div class="set-row"><span class="main">${esc(nm)}${isNew ? '<span class="badge" style="margin-left:8px">New</span>' : ''}</span><span class="detail" style="color:var(--label2)">${plural(parseInt(i.sets, 10) || 3, 'set')}</span></div>`;
  };
  const items = w => (Array.isArray(w.items) ? w.items : []).filter(i => i && i.ex);
  let content;
  if (g.kind === 'plan') {
    const ws = Array.isArray(p.workouts) ? p.workouts : [];
    content = `<div class="section">Rotation</div><div class="group">${(p.days || []).map((d, i) => { const w = ws[d.w];
        return `<div class="set-row"><span class="main"><span class="daynum">${i + 1}</span>${w ? esc(str(w.name, GIFT_MAX.name)) : '<span style="color:var(--label2)">Rest</span>'}</span></div>`; }).join('')}</div>
      ${ws.map(w => `<div class="section">${esc(str(w.name, GIFT_MAX.name))}</div><div class="group">${items(w).map(exLine).join('') || '<div class="empty">No exercises</div>'}</div>`).join('')}`;
  } else content = `<div class="section">Exercises</div><div class="group">${items(p).map(exLine).join('') || '<div class="empty">No exercises</div>'}</div>`;
  const newCount = new Set((g.kind === 'plan' ? (p.workouts || []).flatMap(items) : items(p)).map(i => i.ex)
    .filter(x => !data.exercises.some(e => (x.lib && e.lib === x.lib) || normName(e.name) === normName(x.name))).map(x => normName(x.name))).size;
  el.innerHTML = sheetOpen(g.name, `${closeBtn('sCancel')}<b>From ${esc(g.fromName || 'a friend')}</b><span></span>`, `
    <div class="gift-head"><div class="gift-ic">${ICON_GIFT}</div><div class="large-title" style="margin:0;font-size:28px">${esc(g.name)}</div>
      <div class="finish-sub">${giftSummary(g.kind, p)}<br>Sent ${whenSent(g.u)}</div></div>
    ${content}
    <div class="footnote">${newCount ? `${plural(newCount, 'exercise')} you don't have yet will be added to your exercises. ` : ''}Exercises you already have are reused.</div>
    <button class="primary" id="gAdd">${g.kind === 'plan' ? 'Add plan' : 'Add to my workouts'}</button>
    <button class="btn-tinted" id="gDecline" style="color:var(--red);background:var(--red-soft)">Decline</button>`);
  $('sCancel').onclick = () => closeSheet();
  $('gAdd').onclick = () => { haptic('success'); acceptGift(g); };
  $('gDecline').onclick = () => declineGift(g);
}

// What you've sent to / received from one friend (friend page)
function giftHistoryHTML(l) {
  if (!friends.gifts) return '';
  const o = otherOf(l);
  const sent = friends.gifts.out.filter(g => g.to === o).sort((a, b) => b.u - a.u).slice(0, 8);
  const got = friends.gifts.in.filter(g => g.from === o && g.status !== 'pending').sort((a, b) => b.u - a.u).slice(0, 5);
  const badge = st => st === 'added' ? '<span class="badge ok">Added</span>' : st === 'declined' ? '<span class="badge">Declined</span>' : '<span class="badge">Waiting</span>';
  return `<div class="section">Send to ${esc(nameOf(l))}</div>
    <div class="group"><button class="cell action" id="sendPick">${svg('<path d="M4 12l16-8-6 16-2-7-8-1z"/>', 18, 2)}Send a workout or plan</button></div>
    ${sent.length ? `<div class="group" style="margin-top:10px">${sent.map(g => `<div class="set-row"><span class="main" style="display:block;min-width:0"><div>${esc(g.name)}</div>
      <div class="sub">${g.kind === 'plan' ? 'Plan' : 'Workout'} · sent ${whenSent(g.u)}</div></span>
      <span style="display:flex;align-items:center;gap:6px">${badge(g.status)}${g.status === 'pending' ? `<button class="circle" data-unsend="${esc(g.id)}" aria-label="Unsend ${esc(g.name)}" style="width:32px;height:32px;color:var(--label2)">${ICON_X}</button>` : ''}</span></div>`).join('')}</div>` : ''}
    ${got.length ? `<div class="footnote">From ${esc(nameOf(l))}: ${got.map(g => `${esc(g.name)} (${g.status === 'added' ? 'added' : 'declined'})`).join(', ')}.</div>` : ''}`;
}
function wireGiftHistory(l) {
  if ($('sendPick')) $('sendPick').onclick = () => openSheet({ type: 'sendPick', link: l.id });
  app.querySelectorAll('[data-unsend]').forEach(b => b.onclick = () => { const g = friends.gifts.out.find(x => x.id === b.dataset.unsend); if (g) unsendGift(g); });
}

/* ================= Cleaning data that comes from outside this phone =================
   Friends' training, shared database entries, received plans and imported backups are written by other people
   (or come from a file), so every value is checked before the app uses it: text is cut to a sane length,
   numbers must be real numbers in a sensible range, dates must look like dates, ids are plain, unknown fields are dropped.
   (Text is also escaped whenever it's shown, and the Content-Security-Policy blocks any injected script.) */
const cl = {
  text: (v, n = 80) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, n),
  id: v => cl.text(v, 64).replace(/[^\w:.-]/g, ''),
  num: (v, min, max, dflt = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; },
  int: (v, min, max, dflt = 0) => Math.round(cl.num(v, min, max, dflt)),
  date: v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null),
  oneOf: (v, list, dflt = '') => (list.includes(v) ? v : dflt),
};
const cleanTrack = t => Array.isArray(t) && t.length === 2 && TRACK_A.some(x => x.v === t[0]) && TRACK_B.some(x => x.v === t[1]) ? [t[0], t[1]] : ['weight', 'reps'];
function cleanSet(s) {
  const date = cl.date(s && s.date);
  if (!date || !s.id || !s.exId) return null;
  return { id: cl.id(s.id), exId: cl.id(s.exId), date, slot: cl.int(s.slot, 0, 50), weight: cl.num(s.weight, 0, 2000), reps: cl.int(s.reps, 0, 1000), ts: cl.num(s.ts, 0, 9e15) };
}
function cleanExercise(e) {
  if (!e || !e.id) return null;
  const out = { id: cl.id(e.id), name: cl.text(e.name, 60).trim() || 'Exercise', track: cleanTrack(e.track), instructions: cl.text(e.instructions, 2000),
    video: ytId(e.video) ? cl.text(e.video, 200) : '', muscle: cl.oneOf(e.muscle, MUSCLES.map(m => m[0])), equip: cl.oneOf(e.equip, EQUIP.map(m => m[0])) };
  if (e.lib) out.lib = cl.text(e.lib, 80);
  if (e.note) out.note = cl.text(e.note, NOTE_MAX);
  return out;
}
function cleanDay(d) {
  if (!d || typeof d !== 'object') return null;
  const out = {
    items: (Array.isArray(d.items) ? d.items : []).slice(0, 60).filter(i => i && i.exId).map(i => ({ exId: cl.id(i.exId), sets: i.sets == null ? null : cl.int(i.sets, 0, 50) })),
    workouts: (Array.isArray(d.workouts) ? d.workouts : []).slice(0, 10).filter(w => w && w.id).map(w => ({ id: cl.id(w.id), name: cl.text(w.name, 60) })),
  };
  if (d.session && typeof d.session === 'object') { out.session = { start: cl.num(d.session.start, 0, 9e15) }; if (d.session.end != null) out.session.end = cl.num(d.session.end, 0, 9e15); }
  if (d.plan && typeof d.plan === 'object') out.plan = { id: cl.id(d.plan.id), index: cl.int(d.plan.index, 0, 500) };
  if (d.pinned) out.pinned = true;
  if (d.rest) out.rest = true;
  if (d.absorb === 'next' || d.absorb === 'round') out.absorb = d.absorb;
  return out;
}
const cleanDays = days => Object.fromEntries(Object.entries(days && typeof days === 'object' ? days : {}).filter(([k]) => cl.date(k)).map(([k, d]) => [k, cleanDay(d)]).filter(([, d]) => d));
function cleanWorkout(w) {
  if (!w || !w.id) return null;
  return { id: cl.id(w.id), name: cl.text(w.name, 60).trim() || 'Workout', items: (Array.isArray(w.items) ? w.items : []).slice(0, 60).filter(i => i && i.exId).map(i => ({ exId: cl.id(i.exId), sets: cl.int(i.sets, 1, 10, 3) })) };
}
function cleanPlan(p) {
  if (!p || !p.id) return null;
  return { id: cl.id(p.id), name: cl.text(p.name, 60).trim() || 'Plan', weeks: cl.int(p.weeks, 0, 52),
    days: (Array.isArray(p.days) ? p.days : []).slice(0, 120).map(d => ({ workoutId: d && d.workoutId ? cl.id(d.workoutId) : null })) };
}
/* A backup also keeps β's extras (since v0.35.1; both apps, same rules): which workout a set or a day's exercise belongs to
   (`w`), a set's videos (`v`: Photos ids, at most 20, each 1–300 characters), a moved workout (`moved`), where a day's plan
   workout went (`away`: a date, or "" for an emptied plan day) and each workout's own timer (`sessions`, at most 20). */
function backupSet(raw) {
  const out = cleanSet(raw);
  if (!out) return null;
  if (typeof raw.w === 'string') out.w = cl.id(raw.w);
  if (Array.isArray(raw.v)) { const v = raw.v.filter(x => typeof x === 'string' && x.length > 0 && x.length <= 300).slice(0, 20); if (v.length) out.v = v; }
  return out;
}
const cleanSession = x => { const o = { start: cl.num(x.start, 0, 9e15) }; if (x.end != null) o.end = cl.num(x.end, 0, 9e15); return o; };
function backupDays(days) {
  const out = cleanDays(days);
  for (const k in out) {
    const raw = days[k], d = out[k];
    // (cleanDay keeps items and workouts in order, dropping the same ones every time, so they line up again here)
    const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 60).filter(i => i && i.exId);
    items.forEach((i, n) => { if (typeof i.w === 'string') d.items[n].w = cl.id(i.w); });
    const wos = (Array.isArray(raw.workouts) ? raw.workouts : []).slice(0, 10).filter(w => w && w.id);
    wos.forEach((w, n) => { if (w.moved) d.workouts[n].moved = true; });
    if (typeof raw.away === 'string') d.away = cl.date(raw.away) || '';
    if (raw.sessions && typeof raw.sessions === 'object' && !Array.isArray(raw.sessions)) {
      const ss = {};
      Object.keys(raw.sessions).sort().slice(0, 20).forEach(g => { const x = raw.sessions[g]; if (x && typeof x === 'object' && !Array.isArray(x)) ss[cl.id(g)] = cleanSession(x); });
      d.sessions = ss;
    }
  }
  return out;
}
// A whole backup file (Settings → Import)
function cleanBackup(d) {
  const settings = d.settings && typeof d.settings === 'object' ? d.settings : {};
  const ap = d.activePlan && typeof d.activePlan === 'object' && cl.date(d.activePlan.begin) && cl.date(d.activePlan.start)
    ? { planId: cl.id(d.activePlan.planId), begin: d.activePlan.begin, start: d.activePlan.start } : null;
  return {
    exercises: d.exercises.map(cleanExercise).filter(Boolean),
    sets: d.sets.map(backupSet).filter(Boolean),
    days: backupDays(d.days),
    workouts: (Array.isArray(d.workouts) ? d.workouts : []).map(cleanWorkout).filter(Boolean),
    plans: (Array.isArray(d.plans) ? d.plans : []).map(cleanPlan).filter(Boolean),
    activePlan: ap,
    settings: { units: cl.oneOf(settings.units, ['metric', 'imperial'], 'metric'), theme: cl.oneOf(settings.theme, ['system', 'light', 'dark'], 'system'),
      ...(settings.accent === 'pink' ? { accent: 'pink' } : {}),
      weekStart: cl.oneOf(settings.weekStart, [0, 1], 1), defaultSets: cl.int(settings.defaultSets, 1, 10, 3), name: cl.text(settings.name, 40),
      ...(settings.code ? { code: cl.text(settings.code, 8).replace(/[^A-Z0-9]/g, '') } : {}) },
  };
}
// A shared database entry (written by any user)
function cleanLibEntry(docId, d) {
  const name = cl.text(d && d.name, 60).trim();
  if (!name) return null;
  return { id: 's:' + cl.id(docId), docId: cl.id(docId), name, muscle: cl.oneOf(d.muscle, MUSCLES.map(m => m[0])), equip: cl.oneOf(d.equip, EQUIP.map(m => m[0])),
    track: cleanTrack(d.track), by: cl.id(d.by), byName: cl.text(d.byName, 40), u: cl.num(d.u, 0, 9e15) };
}

/* ================= Leaving: sign out, delete account ================= */
// Remove your training from this phone (your cloud copy is untouched unless you deleted your account)
async function wipeDevice(uid) {
  clearTimeout(saveSyncNow.t); saveSyncNow.t = null; cloud.sync = null;   // nothing may be written back after this
  const keep = prefsOnly();
  try {
    ['tt.v1', 'tt.owner', 'tt.rest', 'tt.paused', 'tt.lib', 'tt.sync.' + uid, 'tt.v1.' + uid].forEach(k => localStorage.removeItem(k));
    Object.keys(localStorage).filter(k => k.startsWith(SKEY)).forEach(k => localStorage.removeItem(k));   // the sets, kept per month
    localStorage.setItem('tt.v1', JSON.stringify(migrate({ exercises: [], days: {}, sets: [], workouts: [], settings: keep })));
  } catch (e) {}
  // Firestore keeps its own offline copy on the phone too
  try { await cloud.fb.terminate(cloud.db); await cloud.fb.clearIndexedDbPersistence(cloud.db); } catch (e) {}
  location.reload();
}
async function signOutNow(removeHere) {
  const uid = cloud.user && cloud.user.uid;
  try { await pushChanges(); } catch (e) {}
  stopListening(); stopFriends(); stopLibrary();
  saveSyncNow();
  await cloud.fb.signOut(cloud.auth);
  if (removeHere && uid) await wipeDevice(uid);
}
// Deletes everything about you in the cloud, then the account itself, then this phone's copy
async function deleteAccount(password, progress) {
  const fb = cloud.fb, user = cloud.user, uid = user.uid;
  const google = (user.providerData || []).some(p => p.providerId === 'google.com') && !(user.providerData || []).some(p => p.providerId === 'password');
  progress('Confirming it\'s you…');
  if (google) await fb.reauthenticateWithPopup(user, new fb.GoogleAuthProvider());
  else await fb.reauthenticateWithCredential(user, fb.EmailAuthProvider.credential(user.email, password));
  cloud.deleting = true;
  stopListening(); stopFriends(); stopLibrary();
  const delDocs = async (snap, path) => {
    const refs = snap.docs.map(d => fb.doc(cloud.db, ...path, d.id));
    for (let i = 0; i < refs.length; i += 50) await Promise.all(refs.slice(i, i + 50).map(r => fb.deleteDoc(r)));
  };
  progress('Deleting your training…');
  for (const col of Object.keys(COLS)) await delDocs(await fb.getDocs(fb.collection(cloud.db, 'users', uid, col)), ['users', uid, col]);
  progress('Deleting friends and shared items…');
  const where = (col, f, op, v) => fb.getDocs(fb.query(fb.collection(cloud.db, col), fb.where(f, op, v)));
  await delDocs(await where('links', 'members', 'array-contains', uid), ['links']);
  await delDocs(await where('gifts', 'to', '==', uid), ['gifts']);
  await delDocs(await where('gifts', 'from', '==', uid), ['gifts']);
  await delDocs(await where('library', 'by', '==', uid), ['library']);
  for (let v = 0; v < 6; v++) await fb.deleteDoc(fb.doc(cloud.db, 'codes', codeFor(uid, v))).catch(() => {});   // your friend code (only yours can be deleted)
  progress('Deleting your account…');
  await fb.deleteUser(user);
  await wipeDevice(uid);
}

/* Sheet: sign out (optionally removing your training from this phone) */
function sheetSignOut(el) {
  const s = state.sheet;
  if (s.remove === undefined) s.remove = navigator.onLine !== false;
  el.innerHTML = sheetOpen('Sign out', `${closeBtn('sCancel')}<b>Sign out</b><span></span>`, `
    <div class="group"><label class="set-row"><span class="lbl">Remove my training from this phone</span><input type="checkbox" switch class="switch" id="soRemove" ${s.remove ? 'checked' : ''}></label></div>
    <div class="footnote">${navigator.onLine === false ? "You're offline, so your latest changes may not be backed up yet. Keep them on this phone until you're back online. "
      : ''}Your training stays safe in your account either way. Removing it is a good idea on a phone other people use.</div>
    <button class="primary destructive-fill" id="soGo" ${s.busy ? 'disabled' : ''}>${s.busy ? 'Signing out…' : 'Sign out'}</button>`);
  $('sCancel').onclick = () => closeSheet();
  $('soRemove').onchange = e => { s.remove = e.target.checked; };
  $('soGo').onclick = async () => { s.busy = true; renderSheet(); const rm = s.remove; await signOutNow(rm); if (!rm) closeSheet(); };
}

/* Sheet: delete account */
function sheetDeleteAccount(el) {
  const s = state.sheet, u = cloud.user;
  if (!u) { closeSheet(); return; }
  const google = (u.providerData || []).some(p => p.providerId === 'google.com') && !(u.providerData || []).some(p => p.providerId === 'password');
  el.innerHTML = sheetOpen('Delete account', `${closeBtn('sCancel')}<b>Delete account</b><span></span>`, `
    <div class="finish-sub" style="margin:0 8px 14px;text-align:left">This permanently deletes your account and everything stored about you in the cloud: your training, plans, exercises, friend code, friendships, things you've sent or received, and exercises you shared to the database. It also removes your training from this phone. <b>This can't be undone.</b></div>
    <div class="group"><button class="cell action" id="daExport">${svg('<path d="M12 3v12M7 10l5 5 5-5M5 19h14"/>', 18, 2.2)}Export a copy first</button></div>
    ${google ? '<div class="footnote">To confirm it\'s you, Google will ask you to sign in again.</div>'
      : `<div class="section">Confirm with your password</div><div class="group"><input class="field-input" id="daPass" type="password" autocomplete="current-password" placeholder="Password"></div>`}
    <div class="err" id="daErr">${esc(s.err || '')}</div>
    ${s.busy ? `<div class="footnote" style="text-align:center">${esc(s.busy)}</div>` : ''}
    <button class="primary destructive-fill" id="daGo" ${s.busy ? 'disabled' : ''}>Delete account</button>`);
  $('sCancel').onclick = () => { if (!s.busy) closeSheet(); };
  $('daExport').onclick = () => exportBackup();
  if ($('daPass')) { $('daPass').value = s.pass || ''; $('daPass').oninput = e => { s.pass = e.target.value; }; }
  $('daGo').onclick = async () => {
    if (!google && !(s.pass || '').length) { s.err = 'Enter your password.'; return renderSheet(); }
    if (!s.armed) {
      s.err = ''; renderSheet();
      return confirmAction({ title: 'Delete your account and everything in it?', message: "This can't be undone.", action: 'Delete everything', onOk: () => { s.armed = true; $('daGo') && $('daGo').onclick(); } });
    }
    s.err = '';
    try { await deleteAccount(s.pass, msg => { s.busy = msg; if (state.sheet === s) renderSheet(); }); }
    catch (e) {
      cloud.deleting = false; s.busy = ''; s.armed = false;
      const c = (e && e.code) || '';
      s.err = /wrong-password|invalid-credential|invalid-login/.test(c) ? "That password isn't right."
        : /popup-closed|cancelled/.test(c) ? 'Cancelled. Nothing was deleted.'
        : /network/.test(c) ? "You're offline. Connect to the internet and try again."
        : `Something went wrong (${c || e.message}). If some of your data was already removed, try again to finish.`;
      if (state.sheet === s) renderSheet();
      if (cloud.user) startSync();   // carry on syncing what's left (trying again finishes the job)
    }
  };
}

/* ================= Profiles (yours and friends') =================
   Same layout for both: stats and the last 3 workouts.
   "See all" opens every workout; a workout opens its sets; an exercise in it opens its graph + history. */
const myLabel = () => (data.settings.name || '').trim() || (cloud.user && (cloud.user.displayName || (cloud.user.email || '').split('@')[0])) || 'You';
const profRoot = () => state.prof === 'me' ? 'me' : 'friend';
// Where "back" (or pulling down) goes from a profile screen
function backOf(v) {
  if (v === 'pWorkouts') return profRoot();
  if (v === 'pWorkout') return state.pwBack || profRoot();
  if (v === 'fEx') return state.fExBack || profRoot();
  if (v === 'lib') return state.libBack || 'eList';
  if (v === 'dlog') return state.dlog ? state.dlog.back : 'day';
  if (v === 'history') return state.histBack || 'log';
  return PULL_BACK[v];
}
// The training shown on the current profile: your own data, or the friend's cached copy
function profSrc() {
  if (state.prof === 'me') return { exercises: data.exercises, sets: data.sets, days: data.days, mine: true };
  const l = friends.links.find(x => x.id === state.friendLink);
  return l && friends.cache[otherOf(l)] ? friends.cache[otherOf(l)] : null;
}
const profName = () => { if (state.prof === 'me') return myLabel(); const l = friends.links.find(x => x.id === state.friendLink); return l ? nameOf(l) : 'Friend'; };
// Days that count as a workout: sets logged, or a finished (or today's running) session
function profDates(c) {
  const tk = todayKey();
  const sess = Object.keys(c.days).filter(k => k <= tk && c.days[k].session && (c.days[k].session.end || k === tk));
  return [...new Set([...[...ix(c.sets).byDate.keys()].filter(k => k <= tk), ...sess])].sort().reverse();
}
const relDay = k => {
  const n = daysBetween(k, todayKey());
  if (n === 0) return 'Today';
  if (n === 1) return 'Yesterday';
  return parse(k).getFullYear() === new Date().getFullYear() ? fmtShort(k) : fmtDayYear(k);
};
const setTxt = s => +s.weight > 0 ? `${W(+s.weight)} ${U()} × ${s.reps | 0}` : `${s.reps | 0} reps`;
const workoutTitle = (c, k) => { const d = c.days[k]; return d && d.workouts && d.workouts.length ? d.workouts.map(w => esc(w.name)).join(' + ') : 'Custom workout'; };
function workoutRowHTML(c, k) {
  const ss = setsOn(k, c.sets), d = c.days[k];
  const nEx = new Set(ss.map(s => s.exId)).size;
  const bits = [relDay(k)];
  if (nEx) bits.push(plural(nEx, 'exercise'), plural(ss.length, 'set')); else bits.push('No sets logged');
  if (d && d.session) bits.push(d.session.end ? fmtMins(d.session.end - d.session.start) : '<span style="color:var(--green)">in progress</span>');
  return cell({ attrs: `data-pw="${k}"`, main: workoutTitle(c, k), sub: bits.join(' · ') });
}
function lastTrainedLabel(k) {
  if (!k) return '–';
  const n = daysBetween(k, todayKey());
  return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 7 ? `${n} days` : parse(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
function profileBodyHTML(c, isFriend) {
  const dates = profDates(c), since30 = dk(addDays(new Date(), -30)), wk = dk(startOfWeek(new Date()));
  return `
    <div class="stat-row three">
      <div class="stat"><div class="stat-n">${dates.filter(d => d >= since30).length}</div><div class="stat-l">in 30 days</div></div>
      <div class="stat"><div class="stat-n">${dates.filter(d => d >= wk).length}</div><div class="stat-l">this week</div></div>
      <div class="stat"><div class="stat-n">${lastTrainedLabel(dates[0])}</div><div class="stat-l">last workout</div></div>
    </div>
    <div class="section sec-link"><span>Recent workouts</span>${dates.length > 3 ? '<button id="seeW">See all</button>' : ''}</div>
    ${dates.length ? `<div class="group">${dates.slice(0, 3).map(k => workoutRowHTML(c, k)).join('')}</div>`
      : `<div class="group"><div class="empty">${isFriend ? 'No workouts in the last 4 months.' : 'No workouts logged yet.'}</div></div>`}
`;
}
// Taps inside a profile body, a workout page or the full lists
function wireProfileBody(from) {
  const here = state.views[state.tab];
  if ($('seeW')) $('seeW').onclick = () => go('pWorkouts');
  app.querySelectorAll('[data-pw]').forEach(b => b.onclick = () => go('pWorkout', { pwDate: b.dataset.pw, pwBack: here }));
  app.querySelectorAll('[data-pe]').forEach(b => b.onclick = () => go('fEx', { friendEx: b.dataset.pe, fExBack: here }));
}

function renderMe() {
  state.prof = 'me';
  const c = profSrc();
  app.innerHTML = `
    <header class="nav">${backBtn('Friends')}</header>
    <div class="friend-head"><span class="avatar">${esc(initialOf(myLabel()))}</span><div class="large-title" style="margin:0">${esc(myLabel())}</div></div>
    ${profileBodyHTML(c, false)}
    <div class="footnote" style="margin-top:22px">${cloud.user ? 'This is what friends you share with see. ' : ''}Change your name in Settings.</div>`;
  $('back').onclick = () => go('friends');
  wireProfileBody();
}

function profHeader(title) {
  return `<header class="nav">${backBtn('Back')}</header>
    <div class="eyebrow">${esc(profName())}</div>
    <div class="large-title">${title}</div>`;
}
function renderProfWorkouts() {
  const c = profSrc(); if (!c) return go(profRoot());
  const dates = profDates(c);
  const months = [];
  for (const k of dates) { const m = k.slice(0, 7); if (!months.length || months[months.length - 1].m !== m) months.push({ m, ks: [] }); months[months.length - 1].ks.push(k); }
  app.innerHTML = profHeader('Workouts') + months.map(({ m, ks }) => `
    <div class="section">${parse(m + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</div>
    <div class="group">${ks.map(k => workoutRowHTML(c, k)).join('')}</div>`).join('')
    + (c.mine ? '' : '<div class="footnote">The last 4 months.</div>');
  $('back').onclick = () => go(backOf('pWorkouts'));
  wireProfileBody();
}
function renderProfWorkout() {
  const c = profSrc(); if (!c) return go(profRoot());
  const k = state.pwDate, d = c.days[k], ss = setsOn(k, c.sets);
  const exIds = [...new Set(ss.slice().sort((a, b) => a.ts - b.ts).map(s => s.exId))];
  const exName = id => { const e = c.exercises.find(x => x.id === id); return e ? e.name : 'Exercise'; };
  const dur = d && d.session ? (d.session.end ? ` · ${fmtMins(d.session.end - d.session.start)}` : ' · in progress') : '';
  app.innerHTML = `
    <header class="nav">${backBtn('Back')}</header>
    <div class="eyebrow">${esc(profName())} · ${fmtLong(k)}${dur}</div>
    <div class="large-title">${workoutTitle(c, k)}</div>
    ${exIds.length ? `<div class="group">${exIds.map(id => cell({ attrs: `data-pe="${id}"`, main: esc(exName(id)),
        sub: setsOf(id, k, c.sets).map(setTxt).join(' · ') })).join('')}</div>
      <div class="footnote">${plural(ss.length, 'set')} logged. Tap an exercise to see its progress.</div>`
      : '<div class="group"><div class="empty">No sets logged.</div></div>'}`;
  $('back').onclick = () => go(backOf('pWorkout'));
  wireProfileBody();
}
/* ================= Exercise database =================
   Built-in starter list (in the app, works offline) + exercises people chose to share (Firestore library/{id}).
   Picking one copies it into your own exercises; your own variations can stay private. */
const MUSCLES = [['chest', 'Chest'], ['back', 'Back'], ['shoulders', 'Shoulders'], ['arms', 'Arms'], ['legs', 'Legs'], ['glutes', 'Glutes'], ['core', 'Core'], ['full', 'Full body']];
const EQUIP = [['barbell', 'Barbell'], ['dumbbell', 'Dumbbell'], ['machine', 'Machine'], ['cable', 'Cable'], ['bodyweight', 'Bodyweight'], ['kettlebell', 'Kettlebell'], ['other', 'Other']];
const muscleName = k => (MUSCLES.find(m => m[0] === k) || [, ''])[1];
const equipName = k => (EQUIP.find(m => m[0] === k) || [, ''])[1];
const normMemo = new Map();
const normName = n => { const k = String(n || ''); let v = normMemo.get(k); if (v === undefined) { v = k.toLowerCase().replace(/[^a-z0-9]/g, ''); if (normMemo.size > 5000) normMemo.clear(); normMemo.set(k, v); } return v; };
const LIB_RAW = 'Bench press|chest|barbell\nIncline bench press|chest|barbell\nDecline bench press|chest|barbell\nClose-grip bench press|arms|barbell\nDumbbell bench press|chest|dumbbell\nIncline dumbbell press|chest|dumbbell\nDumbbell fly|chest|dumbbell\nIncline dumbbell fly|chest|dumbbell\nMachine chest press|chest|machine\nIncline machine press|chest|machine\nPec deck|chest|machine\nCable fly|chest|cable\nLow-to-high cable fly|chest|cable\nSmith machine bench press|chest|machine\nPush-up|chest|bodyweight\nDip|chest|bodyweight\nDeadlift|back|barbell\nSumo deadlift|back|barbell\nBarbell row|back|barbell\nPendlay row|back|barbell\nT-bar row|back|barbell\nRack pull|back|barbell\nDumbbell row|back|dumbbell\nChest-supported dumbbell row|back|dumbbell\nDumbbell pullover|back|dumbbell\nPull-up|back|bodyweight\nChin-up|back|bodyweight\nInverted row|back|bodyweight\nLat pulldown|back|cable\nClose-grip lat pulldown|back|cable\nStraight-arm pulldown|back|cable\nSeated cable row|back|cable\nSingle-arm cable row|back|cable\nMachine row|back|machine\nAssisted pull-up|back|machine\nBack extension|back|bodyweight\nShrug|back|barbell\nDumbbell shrug|back|dumbbell\nOverhead press|shoulders|barbell\nPush press|shoulders|barbell\nSeated dumbbell shoulder press|shoulders|dumbbell\nArnold press|shoulders|dumbbell\nLateral raise|shoulders|dumbbell\nFront raise|shoulders|dumbbell\nRear delt fly|shoulders|dumbbell\nUpright row|shoulders|barbell\nMachine shoulder press|shoulders|machine\nMachine lateral raise|shoulders|machine\nReverse pec deck|shoulders|machine\nCable lateral raise|shoulders|cable\nFace pull|shoulders|cable\nCable rear delt fly|shoulders|cable\nBarbell curl|arms|barbell\nEZ-bar curl|arms|barbell\nPreacher curl|arms|barbell\nDumbbell curl|arms|dumbbell\nHammer curl|arms|dumbbell\nIncline dumbbell curl|arms|dumbbell\nConcentration curl|arms|dumbbell\nCable curl|arms|cable\nMachine preacher curl|arms|machine\nSkull crusher|arms|barbell\nOverhead dumbbell triceps extension|arms|dumbbell\nDumbbell kickback|arms|dumbbell\nTriceps pushdown|arms|cable\nRope pushdown|arms|cable\nOverhead cable triceps extension|arms|cable\nMachine triceps extension|arms|machine\nBench dip|arms|bodyweight\nWrist curl|arms|dumbbell\nReverse curl|arms|barbell\nBack squat|legs|barbell\nFront squat|legs|barbell\nBox squat|legs|barbell\nRomanian deadlift|legs|barbell\nGood morning|legs|barbell\nBarbell lunge|legs|barbell\nGoblet squat|legs|dumbbell\nBulgarian split squat|legs|dumbbell\nDumbbell lunge|legs|dumbbell\nWalking lunge|legs|dumbbell\nDumbbell Romanian deadlift|legs|dumbbell\nStep-up|legs|dumbbell\nLeg press|legs|machine\nHack squat|legs|machine\nSmith machine squat|legs|machine\nLeg extension|legs|machine\nLying leg curl|legs|machine\nSeated leg curl|legs|machine\nStanding calf raise|legs|machine\nSeated calf raise|legs|machine\nLeg press calf raise|legs|machine\nPendulum squat|legs|machine\nBelt squat|legs|machine\nNordic curl|legs|bodyweight\nBodyweight squat|legs|bodyweight\nHip thrust|glutes|barbell\nGlute bridge|glutes|barbell\nDumbbell hip thrust|glutes|dumbbell\nSingle-leg hip thrust|glutes|bodyweight\nMachine hip thrust|glutes|machine\nHip abduction|glutes|machine\nHip adduction|legs|machine\nGlute kickback machine|glutes|machine\nCable kickback|glutes|cable\nCable pull-through|glutes|cable\nFrog pump|glutes|bodyweight\nKettlebell swing|glutes|kettlebell\nPlank|core|bodyweight\nCrunch|core|bodyweight\nHanging leg raise|core|bodyweight\nHanging knee raise|core|bodyweight\nLying leg raise|core|bodyweight\nAb wheel rollout|core|other\nRussian twist|core|bodyweight\nDead bug|core|bodyweight\nCable crunch|core|cable\nPallof press|core|cable\nCable woodchopper|core|cable\nMachine crunch|core|machine\nDecline sit-up|core|bodyweight\nSide plank|core|bodyweight\nKettlebell goblet squat|legs|kettlebell\nKettlebell deadlift|legs|kettlebell\nTurkish get-up|full|kettlebell\nFarmer\'s carry|full|dumbbell\nPower clean|full|barbell\nClean and jerk|full|barbell\nSnatch|full|barbell\nThruster|full|barbell';
const LIB_BUILTIN = LIB_RAW.split('\n').map(l => { const [name, muscle, equip] = l.split('|'); return { id: 'b:' + normName(name), name, muscle, equip, builtin: true }; });
const lib = { shared: (() => { try { return (JSON.parse(localStorage.getItem('tt.lib')) || []).map(x => cleanLibEntry(x.docId, x)).filter(Boolean); } catch (e) { return []; } })(), unsub: null, admin: false, error: '' };
const LIB_NAMES = new Set(LIB_BUILTIN.map(b => normName(b.name)));
let libAllMemo = null;   // the combined list is rebuilt only when the shared entries change
const libAll = () => {
  if (libAllMemo && libAllMemo.src === lib.shared && libAllMemo.n === lib.shared.length) return libAllMemo.list;
  const list = [...LIB_BUILTIN, ...lib.shared.filter(x => !LIB_NAMES.has(normName(x.name)))].sort(byName);
  libAllMemo = { src: lib.shared, n: lib.shared.length, list };
  return list;
};
const libById = id => libAll().find(x => x.id === id);
const libByName = n => libAll().find(x => normName(x.name) === normName(n));
const mineFor = entry => data.exercises.find(e => e.lib === entry.id || normName(e.name) === normName(entry.name));
const canDeleteLib = entry => !entry.builtin && cloud.user && (entry.by === cloud.user.uid || lib.admin);
// Who shared it (built-in ones show only their name). Muscle group and equipment aren't shown, only searched (v0.36).
const libSub = x => x.builtin ? '' : `Added by ${x.by && cloud.user && x.by === cloud.user.uid ? 'you' : esc(x.byName || 'someone')}`;
// The database's search, same as β's Library.search: names with the text first, then exercises where every word is in the
// name or starts a word of the muscle group or equipment ("chest", "legs machine")
function libSearch(query) {
  const term = normName(query), list = libAll();
  if (!term) return query.trim() ? [] : list;
  const words = query.split(/\s+/).map(normName).filter(Boolean), named = [], tagged = [];
  for (const x of list) {
    const name = normName(x.name);
    if (name.includes(term)) { named.push(x); continue; }
    const tags = `${muscleName(x.muscle)} ${equipName(x.equip)}`.toLowerCase().split(' ');
    if (words.every(w => name.includes(w) || (w.length >= 3 && tags.some(t => t.startsWith(w))))) tagged.push(x);
  }
  return [...named, ...tagged];
}

function startLibrary() {
  const fb = cloud.fb, me = cloud.user.uid;
  lib.unsub = fb.onSnapshot(fb.collection(cloud.db, 'library'), snap => {
    lib.shared = snap.docs.map(d => cleanLibEntry(d.id, d.data())).filter(Boolean);
    try { localStorage.setItem('tt.lib', JSON.stringify(lib.shared)); } catch (e) {}
    lib.error = '';
    const v = state.views[state.tab];
    if (v === 'lib' || v === 'eList' || v === 'picker') bgRender();
  }, e => { lib.error = isPerm(e) ? 'rules' : (e.code || e.message); });
  fb.getDoc(fb.doc(cloud.db, 'admins', me)).then(d => { lib.admin = d.exists(); }).catch(() => {});
}
function stopLibrary() { if (lib.unsub) lib.unsub(); lib.unsub = null; lib.admin = false; }

// Copy a database exercise into your own list (or find the one you already have)
function addFromLib(entry) {
  const have = mineFor(entry);
  if (have) { if (!have.lib) { have.lib = entry.id; have.muscle = have.muscle || entry.muscle; have.equip = have.equip || entry.equip; save(); } return have.id; }
  const id = uid();
  data.exercises.push({ id, name: entry.name, track: entry.track || ['weight', 'reps'], instructions: '', video: '', lib: entry.id, muscle: entry.muscle || '', equip: entry.equip || '' });
  save();
  return id;
}
// Existing exercises with a common name get linked to the database once (adds muscle group + equipment)
function linkExistingToLib() {
  let changed = false;
  for (const e of data.exercises) {
    if (e.lib) continue;
    const b = LIB_BUILTIN.find(x => normName(x.name) === normName(e.name));
    if (b) { e.lib = b.id; e.muscle = e.muscle || b.muscle; e.equip = e.equip || b.equip; changed = true; }
  }
  if (changed) save();
}
function shareToLib(ex) {
  const fb = cloud.fb, docId = uid();
  ex.lib = 's:' + docId;
  const rec = { name: ex.name, muscle: ex.muscle || '', equip: ex.equip || '', track: ex.track, by: cloud.user.uid, byName: myName(), u: Date.now() };
  lib.shared.push({ id: ex.lib, docId, ...rec });
  fb.setDoc(fb.doc(cloud.db, 'library', docId), rec).catch(e => {
    lib.shared = lib.shared.filter(x => x.docId !== docId);
    if (ex.lib === 's:' + docId) { delete ex.lib; save(); }
    lib.error = isPerm(e) ? 'rules' : (e.code || e.message); render();
  });
}
function removeFromLib(entry) {
  lib.shared = lib.shared.filter(x => x.id !== entry.id);
  cloud.fb.deleteDoc(cloud.fb.doc(cloud.db, 'library', entry.docId)).catch(e => { lib.error = isPerm(e) ? 'rules' : (e.code || e.message); render(); });
}
const LIB_RULES_HELP = `<div class="err">The shared database needs updated Firebase rules. Open Firestore → Rules, paste the new rules from Claude and click Publish.</div>`;

// Rows for database results. mode 'day' = adding to a day (k), in one of its workouts (g); 'list' = to your exercises.
function libRowHTML(x, mode, k, g = OTHER) {
  const mine = mineFor(x);
  const added = mode === 'day' ? (mine && dayOf(k).items.some(i => i.exId === mine.id && i.w === g)) : !!mine;
  const armed = state.pending === 'libdel:' + x.id;
  const lead = state.libEdit && canDeleteLib(x) ? `<span class="del-dot" data-libdel="${x.id}" role="button" aria-label="Remove ${esc(x.name)} from the database">−</span>` : '';
  return `<button class="cell ${armed ? 'armed' : ''}" ${added && mode === 'day' && !state.libEdit ? 'disabled' : ''} data-lib="${x.id}">${lead}<span class="main"><div>${armed ? 'Tap − again to remove' : esc(x.name)}</div>${libSub(x) ? `<div class="sub">${libSub(x)}</div>` : ''}</span>
    ${state.libEdit ? '' : added ? `<span class="detail">${mode === 'day' ? 'Added' : 'In your list'}</span>` : `<span class="add-dot" aria-hidden="true">${svg('<path d="M12 5v14M5 12h14"/>', 16, 2.6)}</span>`}</button>`;
}
// pick(exId): what a tap does with the exercise (none: it's only copied to your list); after(): draw the rows again
function wireLibRows(root, after, pick) {
  root.querySelectorAll('[data-libdel]').forEach(b => b.onclick = ev => {
    ev.stopPropagation();
    const x = libById(b.dataset.libdel); if (!x) return;
    if (state.pending !== 'libdel:' + x.id) return arm('libdel:' + x.id, after);
    state.pending = null; removeFromLib(x); after();
  });
  root.querySelectorAll('[data-lib]').forEach(b => b.onclick = () => {
    const x = libById(b.dataset.lib); if (!x || state.libEdit) return;
    const id = addFromLib(x);
    if (pick) return pick(id);
    after();
  });
}

// The database's results for a search (the database page, and the sheet over the exercise screen)
function drawLibrary(box, query, { mode, k, g, redraw, pick }) {
  const list = libSearch(query), q = query.trim();
  box.innerHTML = list.length
    ? `<div class="group">${list.map(x => libRowHTML(x, mode, k, g)).join('')}</div><div class="footnote">${plural(list.length, 'exercise')}${lib.shared.length ? ` · ${lib.shared.length} shared by people using the app` : ''}. Tap one to add it to your exercises.</div>`
    : `<div class="group"><div class="empty">Nothing matches${q ? ` “${esc(q)}”` : ''}. Create your own above.</div></div>`;
  wireLibRows(box, redraw, pick);
}
function renderLibrary() {
  const mode = state.libBack === 'picker' ? 'day' : 'list';
  const f = state.libFilter = state.libFilter || { q: '' };
  const deletable = libAll().some(canDeleteLib);
  if (!deletable) state.libEdit = false;
  app.innerHTML = `
    <header class="nav">${backBtn('Back')}<span class="spacer"></span>${deletable ? `<button class="capsule glass" id="libEdit">${state.libEdit ? 'Done' : 'Edit'}</button>` : ''}</header>
    ${mode === 'day' ? `<div class="eyebrow">Adding to ${fmtLong(state.selected)}</div>` : ''}
    <div class="large-title">Exercise database</div>
    ${lib.error === 'rules' ? LIB_RULES_HELP : ''}
    ${searchHTML('lq', 'Search exercises')}
    <div class="group"><button class="cell action" id="libNew">${plusLead}Create your own exercise</button></div>
    <div id="libRes"></div>`;
  const q = $('lq'); q.value = f.q;
  const draw = () => {
    f.q = q.value;
    drawLibrary($('libRes'), f.q, { mode, k: state.selected, g: OTHER, redraw: draw, pick: mode === 'day' ? addExerciseToDay : null });
  };
  q.oninput = draw;
  draw();
  $('back').onclick = () => { state.libEdit = false; go(backOf('lib')); };
  if ($('libEdit')) $('libEdit').onclick = () => { state.libEdit = !state.libEdit; state.pending = null; render(); };
  $('libNew').onclick = () => openSheet({ type: 'exForm', exId: null, name: f.q.trim(),
    onSave: id => mode === 'day' ? addExerciseToDay(id) : go('eDetail', { detailExId: id }) });
}

// A friend's exercise: same graph and history as your own, read-only
function renderFriendExercise() {
  if (state.prof === 'me') {
    const ex = data.exercises.find(e => e.id === state.friendEx);
    if (!ex) return go('me');
    state.statSrc = null;
    app.innerHTML = `
      <header class="nav">${backBtn('Back')}</header>
      <div class="eyebrow">${esc(myLabel())}</div>
      <div class="large-title">${esc(ex.name)}</div>
      ${progressHTML(ex.id) + historyHTML(ex.id)}`;
    $('back').onclick = () => go(backOf('fEx'));
    wireProgress(ex.id);
    return;
  }
  const l = friends.links.find(x => x.id === state.friendLink);
  if (!l) return go('friends');
  const o = otherOf(l), c = friends.cache[o];
  const ex = c && c.exercises.find(e => e.id === state.friendEx);
  if (!ex) return go('friend');
  const key = o + '|' + ex.id, cached = friends.exCache[key];
  app.innerHTML = `
    <header class="nav">${backBtn('Back')}</header>
    <div class="eyebrow">${esc(nameOf(l))}</div>
    <div class="large-title">${esc(ex.name)}</div>
    ${cached ? (state.statSrc = cached.sets, progressHTML(ex.id) + historyHTML(ex.id)) : state.fExErr === key ? `<div class="group"><div class="empty">Couldn't load this exercise.</div></div>` : SKELETON}`;
  $('back').onclick = () => { state.fExErr = null; go(backOf('fEx')); };
  if (cached) { wireProgress(ex.id); state.statSrc = null; }
  else if (state.fExErr !== key) loadFriendExercise(o, ex.id).then(() => { if (state.views.friends === 'fEx') bgRender(); })
    .catch(() => { state.fExErr = key; if (state.views.friends === 'fEx') bgRender(); });
}

/* Sheet: add a friend by code */
function sheetAddFriend(el) {
  const s = state.sheet;
  if (s.share === undefined) s.share = true;
  el.innerHTML = sheetOpen('Add friend', `${closeBtn('sCancel')}<b>Add friend</b><span></span>`, `
    <div class="finish-sub" style="margin:0 8px 12px">Ask your friend for their code. It's at the top of their Friends tab.</div>
    <div class="group"><input class="field-input code-input" id="fCode" placeholder="ABC-123" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(fmtCode(cleanCode(s.code)))}"></div>
    ${s.found ? `
      <div class="group" style="margin-top:14px"><div class="profile"><span class="avatar">${esc(initialOf(s.found.name))}</span><div><div style="font-weight:600;font-size:18px">${esc(s.found.name)}</div><div class="sub" style="color:var(--label2);font-size:14px">${esc(fmtCode(cleanCode(s.code)))}</div></div></div>
        <label class="set-row"><span class="lbl">Share my training with them</span><input type="checkbox" switch class="switch" id="fShare" ${s.share ? 'checked' : ''}></label></div>
      <div class="footnote">You can change this any time on their page.</div>` : ''}
    <div class="err" id="fErr">${esc(s.err || '')}</div>
    <button class="primary" id="fGo">${s.found ? 'Send friend request' : 'Find'}</button>`);
  const inp = $('fCode');
  inp.oninput = () => { const c = cleanCode(inp.value); inp.value = c.length > 3 ? fmtCode(c) : c; if (c !== cleanCode(s.code)) { s.code = c; if (s.found) { s.found = null; s.err = ''; renderSheet(); $('fCode').focus(); } } };
  if ($('fShare')) $('fShare').onchange = e => { s.share = e.target.checked; };
  $('sCancel').onclick = () => closeSheet();
  const find = async () => {
    const code = cleanCode(s.code);
    if (code.length !== 6) { s.err = 'Codes have 6 characters.'; return renderSheet(); }
    if (code === data.settings.code) { s.err = "That's your own code."; return renderSheet(); }
    $('fGo').disabled = true;
    try {
      const f = await lookupCode(code);
      if (!f) { s.err = 'No one has that code. Check it and try again.'; s.found = null; }
      else if (f.uid === cloud.user.uid) { s.err = "That's your own code."; }
      else { s.found = f; s.err = ''; }
    } catch (e) { s.err = isPerm(e) ? 'Friends needs the new Firebase rules first.' : "Couldn't look that up. Check your connection."; }
    renderSheet();
  };
  $('fGo').onclick = async () => {
    if (!s.found) return find();
    $('fGo').disabled = true;
    try { await sendFriendRequest(s.found.uid, s.found.name, s.share); haptic('success'); closeSheet(); render(); }
    catch (e) { s.err = isPerm(e) ? 'Friends needs the new Firebase rules first.' : (e.message || e.code); renderSheet(); }
  };
  if (s.auto) { s.auto = false; find(); }
}

/* Sheet: accept a request (choose whether to share back) */
function sheetAcceptFriend(el) {
  const s = state.sheet, l = friends.links.find(x => x.id === s.id);
  if (!l) { closeSheet(); return; }
  if (s.share === undefined) s.share = true;
  const name = nameOf(l);
  el.innerHTML = sheetOpen('Accept', `${closeBtn('sCancel')}<b>Friend request</b><span></span>`, `
    <div class="group"><div class="profile"><span class="avatar">${esc(initialOf(name))}</span><div style="font-weight:600;font-size:18px">${esc(name)}</div></div>
      <label class="set-row"><span class="lbl">Share my training with ${esc(name)}</span><input type="checkbox" switch class="switch" id="aShare" ${s.share ? 'checked' : ''}></label></div>
    <div class="footnote">${l.share && l.share[l.from] ? `${esc(name)} is sharing their training with you.` : `${esc(name)} isn't sharing their training yet.`}</div>
    <div class="err" id="aErr">${esc(s.err || '')}</div>
    <button class="primary" id="aOk">Accept</button>`);
  $('aShare').onchange = e => { s.share = e.target.checked; };
  $('sCancel').onclick = () => closeSheet();
  $('aOk').onclick = async () => { $('aOk').disabled = true; try { await acceptFriend(l, s.share); haptic('success'); closeSheet(); render(); } catch (e) { s.err = isPerm(e) ? 'Friends needs the new Firebase rules first.' : (e.code || e.message); renderSheet(); } };
}

/* ================= Swipe down to close ================= */
// Pull a slid-up screen (or a sheet) down from the top to close it. It follows your finger,
// the screen underneath grows back into place, and letting go early springs it back.
let pullSync = () => {};
const PULL_BACK = { summary: 'day', log: 'day', picker: 'day', calendar: 'day', history: 1, dlog: 1, eDetail: 'eList', pView: 'wList', friend: 'friends', me: 'friends',
                    pWorkouts: 1, pWorkout: 1, fEx: 1, lib: 1 };   // 1 = depends on where you came from (backOf)
(function pullToClose() {
  let p = null;
  const ease = '.6s var(--ease-sheet)';
  document.addEventListener('touchstart', e => {
    if (p && p.axis === 'down') return;   // a second finger mid-pull doesn't restart it
    unhook(p); p = null;
    if (e.touches.length > 1) return;
    const t = e.target, touch = e.touches[0];
    if (t.closest('input, textarea, .wheel, .grip, .chart, #dock, .pdots, .ghost, #numpad, .asheet')) return;
    const base = { x: touch.clientX, y: touch.clientY, axis: null, dy: 0, ly: touch.clientY, lt: performance.now(), v: 0 };
    const sheetEl = t.closest('.sheet');
    if (sheetEl) { if (sheetEl.scrollTop <= 0) p = { ...base, kind: 'sheet', el: sheetEl }; return; }
    // A sheet screen closes from its top (or, like iOS, by dragging its top bar wherever you've scrolled to)
    if (state.sheet || !backOf(state.views[state.tab]) || (window.scrollY > 0 && !t.closest('header.nav'))) return;
    p = { ...base, kind: 'screen' };
    // The screen under your finger is swapped out as the pull starts. Touch events keep going to the element the finger
    // first touched, and once it's gone from the page they no longer reach the document, so the rest of the pull (and
    // letting go) would be lost. Listening on that element too keeps the gesture whole.
    p.tgt = t;
    t.addEventListener('touchmove', move, { passive: false });
    t.addEventListener('touchend', end); t.addEventListener('touchcancel', end);
  }, { passive: true });
  const unhook = q => { if (q && q.tgt) { q.tgt.removeEventListener('touchmove', move, { passive: false }); q.tgt.removeEventListener('touchend', end); q.tgt.removeEventListener('touchcancel', end); q.tgt = null; } };

  // This handler can cancel scrolling, so while it's attached iOS waits for it on every finger move. It's only attached
  // where pulling down can close something (deeper screens, open sheets); on the main tabs scrolling never waits for it.
  function move(e) {
    if (!p || e._pull) return;
    e._pull = true;   // the same event can reach both the touched element and the document: handle it once
    const t = e.touches[0];
    const dx = t.clientX - p.x, dy = t.clientY - p.y;
    if (!p.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      p.axis = dy > 0 && Math.abs(dy) > Math.abs(dx) ? 'down' : 'other';
      if (p.axis !== 'down') { p = null; return; }
      start();
    }
    e.preventDefault();
    const now = performance.now();
    p.v = (t.clientY - p.ly) / Math.max(1, now - p.lt); p.ly = t.clientY; p.lt = now;
    p.dy = Math.max(0, dy);
    // A tick as you pull past the point where letting go closes it (and again if you pull back above it)
    const past = p.dy > 110;
    if (past !== !!p.past) { p.past = past; haptic(past ? 'impact' : 'select'); }
    p.layer.style.transform = `translateY(${p.dy}px)`;
    const k = Math.min(1, p.dy / window.innerHeight);
    if (p.kind === 'screen') { const [tf, o] = underAt(k, p.toSheet); app.style.transform = tf; app.style.opacity = o; }
    else if (p.backdrop) p.backdrop.style.opacity = 1 - k * 1.5;
  }
  let attached = false;
  pullSync = () => {
    const need = !!state.sheet || !!backOf(state.views[state.tab]);
    if (need === attached || (!need && p)) return;   // never taken away in the middle of a pull
    if (need) document.addEventListener('touchmove', move, { passive: false }); else document.removeEventListener('touchmove', move, { passive: false });
    attached = need;
  };

  function start() {
    if (p.kind === 'sheet') {
      p.layer = p.el; p.backdrop = document.querySelector('#sheet .backdrop');
      p.layer.style.animation = 'none'; p.layer.style.transition = 'none';
      return;
    }
    // Put the screen underneath in place now, and keep a snapshot of this one on top to drag. The snapshot that stood in
    // for the screen underneath (#behind) hides meanwhile; it goes once the pull closes, and comes back if it doesn't.
    p.saved = { views: { ...state.views }, logExId: state.logExId, detailExId: state.detailExId, selected: state.selected, logG: state.logG, dlog: state.dlog };
    p.layer = ghost(true);
    p.layer.classList.add('sheetish');
    p.layer.style.transition = 'none';
    const back = backOf(state.views[state.tab]);
    p.toSheet = isSheetView(back);
    behindBusy = true;
    document.documentElement.classList.add('dock-hold');   // the tab bar comes back only if it closes
    leaveDlog(state.views[state.tab], back);
    state.views[state.tab] = back;
    state.pending = null;
    render();
    p.hid = [...behind.querySelectorAll(p.toSheet ? '.b-sheet' : '.ghost')];
    p.hid.forEach(x => { x.style.visibility = 'hidden'; });
    p.shown = p.toSheet ? [...behind.querySelectorAll('.b-root')] : [];
    p.shown.forEach(x => fadeTo(x, RECEDED[1]));
    behind.className = 'full';
    app.classList.remove('enter-up', 'under', 'under-sheet', 'tab-in');
    app.style.transition = 'none'; app.style.transformOrigin = '50% 0';
    const [tf, o] = underAt(0, p.toSheet);
    app.style.transform = tf; app.style.opacity = o;
  }

  function end(e) {
    if (e && e._pull) return;
    if (e) e._pull = true;
    // (the touched element may be gone by now, so the document never hears this touch end: count the fingers here too,
    // or background redraws would wait for the next touch)
    if (e && e.touches) touching = e.touches.length;
    unhook(p);
    if (!p || p.axis !== 'down') { p = null; pullSync(); return; }
    const q = p; p = null;
    setTimeout(pullSync, PULL_MS + 40);
    const flung = q.v > 0.5 && performance.now() - q.lt < 100;   // a finger that stopped before lifting isn't a flick
    const close = q.dy > 110 || (flung && q.dy > 40);
    q.layer.style.transition = `transform ${ease}`;
    if (q.kind === 'sheet') {
      if (q.backdrop) q.backdrop.style.transition = `opacity ${ease}`;
      if (close) { q.layer.style.transform = 'translateY(110%)'; if (q.backdrop) q.backdrop.style.opacity = 0; setTimeout(closeSheet, 440); }
      else { q.layer.style.transform = ''; if (q.backdrop) q.backdrop.style.opacity = ''; }
      return;
    }
    app.style.transition = `transform ${ease}, opacity ${ease}`;
    const done = () => { behindBusy = false; document.documentElement.classList.remove('dock-hold'); syncSheetMode(); };
    if (close) {
      q.layer.style.transform = 'translateY(100vh)';
      app.style.transform = ''; app.style.opacity = '';
      document.documentElement.classList.remove('dock-hold');
      setTimeout(() => { q.layer.remove(); q.hid.forEach(x => x.remove()); app.style.transition = app.style.transformOrigin = ''; done(); }, PULL_MS);
    } else {
      q.layer.style.transform = 'translateY(0)';
      const [tf, o] = underAt(0, q.toSheet);
      app.style.transform = tf; app.style.opacity = o;
      q.shown.forEach(x => fadeTo(x, 0));
      setTimeout(() => {
        const { views, ...rest } = q.saved;
        Object.assign(state, rest);
        state.views = q.saved.views;
        app.style.transition = app.style.transform = app.style.opacity = app.style.transformOrigin = '';
        render();
        q.layer.remove();
        q.hid.forEach(x => { x.style.visibility = ''; });
        done();
      }, PULL_MS);
    }
  };
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
})();

/* ================= Confirm (iOS action sheet) =================
   Deleting a workout or plan, ending a plan, removing a friend, deleting an exercise, erasing data or the account asks first,
   the way β does (its confirmationDialog): a card from the bottom with the question, the red action, and Cancel under it.
   Tapping outside cancels. (Replaces v0.34's "tap again".) */
function confirmAction({ title, message = '', action, onOk }) {
  haptic('warn');
  document.querySelectorAll('.asheet').forEach(x => x.remove());
  const el = document.createElement('div');
  el.className = 'asheet'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', title);
  el.innerHTML = `<div class="as-back"></div><div class="as-box">
    <div class="as-card"><div class="as-head"><b>${esc(title)}</b>${message ? `<span>${esc(message)}</span>` : ''}</div>
      <button class="as-btn danger" data-ok>${esc(action)}</button></div>
    <button class="as-btn as-cancel" data-no>Cancel</button></div>`;
  document.body.appendChild(el);
  void el.offsetWidth; el.classList.add('on');
  const close = ok => {
    if (el.classList.contains('out')) return;
    el.classList.remove('on'); el.classList.add('out');
    setTimeout(() => el.remove(), reduceMotion() ? 0 : 420);
    if (ok) { haptic('impact'); onOk(); } else haptic('select');
  };
  el.querySelector('[data-ok]').onclick = () => close(true);
  el.querySelector('[data-no]').onclick = el.querySelector('.as-back').onclick = () => close(false);
}

/* ================= Bottom sheets ================= */
// The page behind a sheet stays where it was: typing in a sheet can make iOS shift the page to make room for the keyboard,
// so its scroll position is put back when the keyboard goes away and when the sheet closes
let sheetScroll = null;
function openSheet(s) { if (!state.sheet) sheetScroll = window.scrollY; state.sheet = s; state.pending = null; renderSheet(); }
const restoreSheetScroll = () => { if (sheetScroll !== null && Math.abs(window.scrollY - sheetScroll) > 2) window.scrollTo(0, sheetScroll); };
function closeSheet() { state.sheet = null; state.pending = null; renderSheet(); }
function renderSheet() {
  const el = $('sheet');
  if (!state.sheet) {
    // The sheet slides away instead of vanishing (unless it was already pulled down by hand)
    const sh = el.querySelector('.sheet');
    if (!el.hidden && sh && !sh.style.transform && !reduceMotion()) {
      const g = document.createElement('div'); g.className = 'sheet-ghost'; g.setAttribute('aria-hidden', 'true'); g.inert = true;
      const top = sh.scrollTop, wheels = [...el.querySelectorAll('.wheel-scroll')].map(w => w.scrollTop);
      while (el.firstChild) g.appendChild(el.firstChild);              // the real nodes, so nothing visibly resets
      g.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
      document.body.appendChild(g);
      const gs = g.querySelector('.sheet'); if (gs) gs.scrollTop = top;
      g.querySelectorAll('.wheel-scroll').forEach((w, i) => { w.scrollTop = wheels[i]; });
      setTimeout(() => g.remove(), SHEET_OUT_MS);
    }
    el.hidden = true; el.innerHTML = ''; document.body.classList.remove('locked'); pullSync();
    restoreSheetScroll(); sheetScroll = null;
    return;
  }
  // A sheet that's already open is redrawn in place (a chip or switch tapped inside it): it doesn't slide up again or jump back
  // to its top. A different sheet replacing it starts at the top, also without sliding in again.
  const prev = el.hidden ? null : el.querySelector('.sheet'), same = prev && el.dataset.type === state.sheet.type, top = same ? prev.scrollTop : 0;
  el.hidden = false; document.body.classList.add('locked');
  pullSync();
  el.dataset.type = state.sheet.type;
  ({ exForm: sheetExForm, addToWorkout: sheetAddToWorkout, setCount: sheetSetCount, duration: sheetDuration, signin: sheetSignin,
     note: sheetNote, addEx: sheetAddEx, planDay: sheetPlanDay, planStart: sheetPlanStart, move: sheetMove, sendTo: sheetSendTo, sendPick: sheetSendPick, gift: sheetGift, signout: sheetSignOut, deleteAccount: sheetDeleteAccount,
     addFriend: sheetAddFriend, acceptFriend: sheetAcceptFriend })[state.sheet.type](el);
  if (prev) {
    const sh = el.querySelector('.sheet'), bd = el.querySelector('.backdrop');
    if (sh) { sh.classList.add('still'); sh.scrollTop = top; }
    if (bd) bd.classList.add('still');
  }
  animateSegs(el);
}
const sheetOpen = (label, head, body) => `<div class="backdrop"></div><div class="sheet" role="dialog" aria-label="${esc(label)}"><div class="sheet-head">${head}</div>${body}</div>`;

function sheetExForm(el) {
  const s = state.sheet;
  const ex = s.exId ? exById(s.exId) : null;
  if (s.instructions === undefined) {
    s.name = s.name || (ex ? ex.name : '');
    s.instructions = ex ? ex.instructions : '';
    s.note = ex ? ex.note || '' : '';
    s.video = ex ? ex.video : '';
    const own = ex && ex.lib && lib.shared.find(x => x.id === ex.lib);
    s.sharedOwn = !!(own && cloud.user && own.by === cloud.user.uid);
    s.share = s.sharedOwn;
  }
  const linked = ex && ex.lib ? libById(ex.lib) : null;                 // copied from the database
  const fromDb = linked && !s.sharedOwn;
  const dupe = !fromDb && s.name.trim() && libByName(s.name) && !(ex && ex.lib === libByName(s.name).id) ? libByName(s.name) : null;
  const setCount = ex ? exSets(ex.id).length : 0;
  const title = ex ? 'Edit Exercise' : 'New Exercise';
  el.innerHTML = sheetOpen(title,
    `${closeBtn('sCancel')}<b>${title}</b>${okBtn('sSave')}`,
    `<div class="group"><input class="field-input" id="fName" placeholder="Name" autocomplete="off" maxlength="60"></div>
     <div class="err" id="fErr"></div>
     <div class="section">Instructions <span class="opt">· optional</span></div>
     <div class="group"><textarea class="field-input" id="fInstr" rows="4" maxlength="2000" placeholder="Setup, cues, things to remember…"></textarea></div>
     <div class="section">Note <span class="opt">· shows when you log it</span></div>
     <div class="group"><textarea class="field-input" id="fNote" rows="2" maxlength="${NOTE_MAX}" placeholder="E.g. seat on 4"></textarea></div>
     <div class="section">Video <span class="opt">· optional</span></div>
     <div class="group"><input class="field-input" id="fVideo" inputmode="url" autocomplete="off" placeholder="YouTube link"></div>
     <div class="err" id="fErrV"></div>
     <div class="section">Exercise database</div>
     ${fromDb ? `<div class="group"><div class="empty">From the exercise database. Your notes, video and changes stay private to you.</div></div>`
      : cloud.user ? `<div class="group"><label class="set-row"><span class="lbl">${s.sharedOwn ? 'Shared in the database' : 'Add to the database'}</span>
          <input type="checkbox" switch class="switch" id="fShare" ${s.share ? 'checked' : ''} ${dupe && !s.sharedOwn ? 'disabled' : ''}></label></div>
        <div class="footnote" id="fShareNote">${dupe && !s.sharedOwn ? `“${esc(dupe.name)}” is already in the database. Pick it from there instead, or keep this one private.`
          : 'Everyone using the app can find and add it (your instructions, note and video stay private). Leave it off for your own variations, like “Bench press, 2 s pause”.'}</div>`
      : `<div class="group"><div class="empty">Sign in to share exercises with the database. This one stays private.</div></div>`}
     ${ex ? `<div class="group" style="margin-top:28px"><button class="cell destructive" id="sDel">Delete Exercise</button></div>` : ''}`);
  const fName = $('fName'), fInstr = $('fInstr'), fVideo = $('fVideo'), fNote = $('fNote');
  fName.value = s.name; fInstr.value = s.instructions; fVideo.value = s.video; fNote.value = s.note;
  fNote.oninput = () => s.note = fNote.value;
  fName.oninput = () => {
    const before = !!(s.name.trim() && libByName(s.name)), now = !!(fName.value.trim() && libByName(fName.value));
    s.name = fName.value; $('fErr').textContent = '';
    if (before !== now && !fromDb) { if (now) s.share = s.sharedOwn; renderSheet(); const f = $('fName'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
  };
  if ($('fShare')) $('fShare').onchange = e => { s.share = e.target.checked; };
  fInstr.oninput = () => s.instructions = fInstr.value;
  fVideo.oninput = () => { s.video = fVideo.value; $('fErrV').textContent = ''; };
  if (!ex && !s.name) setTimeout(() => fName.focus(), 50);

  $('sCancel').onclick = () => (s.back ? openSheet(s.back) : closeSheet());   // back to the sheet it was opened from
  $('sSave').onclick = () => {
    const name = s.name.trim();
    if (!name) return formError('fErr', 'Give the exercise a name.', fName);
    if (data.exercises.some(e => e.name.toLowerCase() === name.toLowerCase() && e.id !== s.exId)) return formError('fErr', 'An exercise with that name already exists.', fName);
    const video = s.video.trim();
    if (video && !ytId(video)) return formError('fErrV', "That doesn't look like a YouTube link.", fVideo);
    const track = ex ? cleanTrack(ex.track) : ['weight', 'reps'];   // weight × reps is the only kind for now
    const sharing = cloud.user && !fromDb && s.share && !(dupe && !s.sharedOwn);
    const old = s.exId && exById(s.exId);   // (as it is now: sync may have replaced it since the form was drawn)
    let id = old && s.exId;
    const fields = { name, track, instructions: s.instructions.trim(), video };   // muscle group and equipment stay as they are
    if (old) Object.assign(old, fields);
    else { id = uid(); data.exercises.push({ id, ...fields, muscle: '', equip: '' }); }
    const rec = exById(id), note = s.note.trim().slice(0, NOTE_MAX);
    if (note) rec.note = note; else delete rec.note;
    if (s.sharedOwn && !sharing) { const own = lib.shared.find(x => x.id === rec.lib); if (own) removeFromLib(own); delete rec.lib; }
    else if (s.sharedOwn && sharing) {
      const own = lib.shared.find(x => x.id === rec.lib);
      if (own) { Object.assign(own, { name, track }); cloud.fb.updateDoc(cloud.fb.doc(cloud.db, 'library', own.docId), { name, track, byName: myName(), u: Date.now() }).catch(() => {}); }
    } else if (sharing) shareToLib(rec);
    else if (!fromDb && rec.lib && dupe === null && !libById(rec.lib)) delete rec.lib;
    if (fromDb && normName(name) !== normName(linked.name)) delete rec.lib;   // renamed into your own variation
    save();
    const after = s.onSave;
    state.sheet = null;
    if (after) after(id); else render();
  };
  if ($('sDel')) $('sDel').onclick = () => confirmAction({ title: `Delete ${ex.name}${setCount ? ` and ${plural(setCount, 'logged set')}` : ''}?`, action: 'Delete Exercise', onOk: () => {
    data.exercises = data.exercises.filter(e => e.id !== ex.id);
    data.sets = data.sets.filter(x => x.exId !== ex.id);
    data.workouts.forEach(w => { w.items = w.items.filter(i => i.exId !== ex.id); });
    for (const k in data.days) {
      const d = data.days[k];
      if (!d.items.some(i => i.exId === ex.id)) continue;      // only days that had this exercise
      d.items = d.items.filter(i => i.exId !== ex.id);
      if (!d.items.length) clearEmptyDay(k);
    }
    if (rest && rest.exId === ex.id) stopRest();
    if (state.draft) state.draft.items = state.draft.items.filter(i => i.exId !== ex.id);
    save(); state.sheet = null; go('eList');
  } });
}

/* Sheet: an exercise's note ("seat on 4"), shown every time you log that exercise. Private: never sent to friends. */
const NOTE_MAX = 200;
function sheetNote(el) {
  const s = state.sheet, ex = exById(s.exId);
  if (!ex) { closeSheet(); return; }
  if (s.text === undefined) s.text = ex.note || '';
  el.innerHTML = sheetOpen('Note', `${closeBtn('sCancel')}<b class="one">${esc(ex.name)}</b>${okBtn('sSave', 'Save note')}`, `
    <div class="group"><textarea class="field-input" id="nText" rows="4" maxlength="${NOTE_MAX}" placeholder="e.g. seat on 4"></textarea></div>
    <div class="footnote">Only you can see this. It isn't sent with workouts or plans.</div>
    ${ex.note ? `<button class="btn-tinted" id="nDel" style="color:var(--red);background:var(--red-soft)">Delete note</button>` : ''}`);
  const t = $('nText');
  t.value = s.text;
  t.oninput = () => { s.text = t.value; };
  t.focus(); t.setSelectionRange(t.value.length, t.value.length);   // straight away, so the iPhone keyboard comes up
  const done = text => { const v = text.trim().slice(0, NOTE_MAX); const e = exById(s.exId); if (e) { if (v) e.note = v; else delete e.note; save(); } closeSheet(); render(); };
  $('sCancel').onclick = () => closeSheet();
  $('sSave').onclick = () => done(s.text);
  if ($('nDel')) $('nDel').onclick = () => done('');
}

const SET_OPTIONS = Array.from({ length: 10 }, (_, i) => ({ v: i + 1, label: `${i + 1}` }));
const setsStep = (title, backLabel, button) => sheetOpen(title,
  `${backLabel === 'Back' ? `<button class="circle glass" id="sBack" aria-label="Back">${ICON_BACK}</button>` : closeBtn('sBack')}<b>${esc(title)}</b><span></span>`,
  `<div class="section" style="text-align:center;margin-top:4px">Number of sets</div>
   <div class="group" style="max-width:200px;margin:0 auto"><div class="wheels">${wheelHTML('wSets', SET_OPTIONS)}</div></div>
   <button class="primary" id="sOk">${button}</button>`);

function sheetAddToWorkout(el) {
  const s = state.sheet;
  const dr = state.draft;
  if (s.step === 'sets') {
    const ex = exById(s.exId);
    el.innerHTML = setsStep(ex.name, 'Back', 'Add to Workout');
    initWheel('wSets', data.settings.defaultSets - 1); // default from Settings
    $('sBack').onclick = () => { s.step = 'pick'; renderSheet(); };
    $('sOk').onclick = () => { dr.items.push({ exId: ex.id, sets: SET_OPTIONS[wheelIndex('wSets')].v }); closeSheet(); render(); };
    return;
  }
  el.innerHTML = sheetOpen('Add Exercise',
    `${closeBtn('sCancel')}<b>Add Exercise</b><span></span>`,
    `${searchHTML('sq', 'Search exercises')}<div id="sres"></div>`);
  const q = $('sq');
  q.value = s.q;
  const inW = dr.items.map(i => i.exId);
  const draw = () => {
    s.q = q.value;
    const term = q.value.trim().toLowerCase();
    const list = data.exercises.filter(e => e.name.toLowerCase().includes(term)).sort(byName);
    $('sres').innerHTML = `<div class="group"><button class="cell action" data-new="1">${plusLead}New exercise${q.value.trim() ? ` “${esc(q.value.trim())}”` : ''}</button></div>
      ${list.length ? `<div class="group">${list.map(e => inW.includes(e.id)
        ? `<button class="cell" disabled><span class="main">${esc(e.name)}</span><span class="detail">Added</span></button>`
        : cell({ attrs: `data-id="${e.id}"`, main: esc(e.name) })).join('')}</div>` : ''}`;
    $('sres').querySelectorAll('[data-id]').forEach(b => b.onclick = () => { s.exId = b.dataset.id; s.step = 'sets'; renderSheet(); });
    $('sres').querySelector('[data-new]').onclick = () => openSheet({
      type: 'exForm', exId: null, name: q.value.trim(), back: s,
      onSave: id => { state.sheet = { type: 'addToWorkout', step: 'sets', exId: id, q: '' }; render(); },
    });
  };
  q.oninput = draw;
  draw();
  $('sCancel').onclick = () => closeSheet();
}
function sheetSetCount(el) {
  const it = state.draft.items[state.sheet.index];
  const ex = exById(it.exId);
  el.innerHTML = setsStep(ex ? ex.name : 'Exercise', 'Cancel', 'Save');
  initWheel('wSets', it.sets - 1);
  $('sBack').onclick = () => closeSheet();
  $('sOk').onclick = () => { it.sets = SET_OPTIONS[wheelIndex('wSets')].v; closeSheet(); render(); };
}

// Opening an invite link (…#add-ABC123) jumps to Friends and looks the code up once you're signed in
if (/^#add-/i.test(location.hash)) {
  state.inviteCode = cleanCode(location.hash.slice(5));
  state.tab = 'friends';
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
}
// A workout left running on an earlier day (forgot to press Finish) is closed at its last logged set,
// so it doesn't stay "In progress" forever. One that's still active (a set or a start in the last 3 hours, e.g. training
// past midnight) is left running.
const ACTIVE_MS = 3 * 3600e3;
// (β: a workout still active = running, with a set or its start in the last 3 hours)
const stillActive = k => Object.keys(sessions(k)).some(g => { const s = sessions(k)[g]; return s.end == null && Math.max(lastSetTs(k, g) || 0, s.start) > Date.now() - ACTIVE_MS; });
// Each workout on its own (β's closeStaleSessions): one left running closes at its last set, unless it was active lately
function closeStaleSessions() {
  const tk = todayKey(), now = Date.now(); let changed = false;
  for (const k of Object.keys(data.days)) {
    const d = data.days[k];
    if (k >= tk || !d.session || d.session.end != null) continue;
    const ss = sessions(k);
    for (const g of Object.keys(ss)) {
      const s = ss[g]; if (s.end != null) continue;
      const last = lastSetTs(k, g);
      if (Math.max(last || 0, s.start) > now - ACTIVE_MS) continue;
      setSession(k, g, { start: s.start, end: Math.max(last != null ? last : s.start, s.start) });
      clearPause(k, g); changed = true;
    }
  }
  if (changed) save();
  return changed;
}
closeStaleSessions();
// The app is often resumed rather than reopened (iPhone keeps it in memory), so it can wake up on a new day.
// Then "today" moves on: the day you were looking at follows to the new today. If you're still in the middle of
// last night's workout, you stay on it until it's finished (or has been idle for 3 hours).
// Checked when the app comes back to the foreground, and every minute while it's open.
let lastDay = todayKey(), heldDay = null;
function checkNewDay() {
  if (document.visibilityState === 'hidden') return;
  const tk = todayKey();
  let redraw = false;
  if (tk !== lastDay) {
    if (state.selected === lastDay) heldDay = lastDay;
    lastDay = tk; redraw = true;
    schedCache = null; sigMemo = null; pastWalk = null;
  } else if (!heldDay) return;
  if (closeStaleSessions()) redraw = true;
  if (rest && rest.date !== tk && !stillActive(rest.date)) stopRest();
  // Pauses of earlier days' workouts that are no longer running are forgotten
  const kept = Object.fromEntries(Object.entries(pausedAt).filter(([key]) => { const i = key.indexOf('|'), k = key.slice(0, i); return k >= tk || isRunning(k, key.slice(i + 1)); }));
  if (Object.keys(kept).length !== Object.keys(pausedAt).length) { pausedAt = kept; savePaused(); }
  if (heldDay && !stillActive(heldDay)) {
    if (state.selected === heldDay) {
      state.selected = tk; state.weekStart = startOfWeek(new Date()); redraw = true;
      // Screens that show the selected day's exercises go back to the day (a workout summary stays open)
      if (['log', 'dlog', 'picker'].includes(state.views.today) && !state.sheet) { padClose(); leaveDlog(state.views.today, 'day'); state.views.today = 'day'; }
    }
    heldDay = null;
  }
  if (redraw) bgRender();
}
setInterval(checkNewDay, 60000);
linkExistingToLib();
if (rest && rest.start && (rest.date === todayKey() || stillActive(rest.date)) && !isFinished(rest.date)) renderRest(); else if (rest) stopRest();
applyTheme();
render();
// Sign-in and sync load just after the first screen is on the glass, at a moment your finger isn't moving
// (starting them is a burst of work that would otherwise land on your first scroll or tap), and within 2 seconds at most
requestAnimationFrame(() => {
  const t0 = performance.now();
  const start = () => { if ((touching || performance.now() - lastScroll < 200) && performance.now() - t0 < 2000) return setTimeout(start, 150); initCloud(); };
  setTimeout(start, 120);
});
// When the app is put away: anything not yet written or sent goes now (iOS may close it without warning after this)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { checkNewDay(); if (cloud.retryT) resumeSync(); return; }
  if (cloud.timer) { clearTimeout(cloud.timer); cloud.timer = null; pushChanges(); }
  saveSyncNow();
});
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyTheme(); bgRender(); }); } catch (e) {}
/* The keyboard: while you type, the tab bar (and the rest pill and page dots) step away like in iPhone apps, instead of riding on
   top of the keyboard. Focus on a text field is the signal. When it goes away inside a sheet, the page behind is put back. */
const typingField = el => !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !el.readOnly && !['checkbox', 'radio', 'file', 'date', 'button'].includes(el.type)));
const setKb = on => { document.body.classList.toggle('kb-open', on); if (!on && state.sheet) restoreSheetScroll(); };
document.addEventListener('focusin', e => { if (typingField(e.target)) setKb(true); });
document.addEventListener('focusout', () => setTimeout(() => { if (!typingField(document.activeElement)) setKb(false); }, 80));

/* ================= Offline support ================= */
// The app opens from its own cache (instant, works offline). A new version installs in the background; if it's ready
// within the first seconds after opening, before you've touched anything, the app reloads into it right away.
// Otherwise it's used the next time the app is opened.
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker, hadController = !!sw.controller, opened = Date.now();
  let touched = false;
  const touch = () => { touched = true; };
  addEventListener('pointerdown', touch, { capture: true, once: true });
  addEventListener('keydown', touch, { capture: true, once: true });
  sw.addEventListener('controllerchange', () => {
    if (hadController && !touched && Date.now() - opened < 20000 && !state.sheet && !np) location.reload();
  });
  window.addEventListener('load', () => { sw.register('sw.js').catch(() => {}); });
  // Coming back to the app: check for a new version
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sw.getRegistration().then(r => r && r.update()).catch(() => {});
  });
}
