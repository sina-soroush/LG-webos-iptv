'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const stage = $('#stage'), view = $('#view'), layer = $('#layer'), player = $('#player'), tabs = $('#tabs'), filterBar = $('#filters');

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) e.setAttribute(k, v);
  }
  e.append(...kids.filter((k) => k !== null && k !== undefined));
  return e;
}
const btn = (cls, label, onclick, props = {}) => el('button', { class: cls, type: 'button', 'data-f': '', onclick, ...props }, label);

// ---- State -------------------------------------------------------------
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const state = {
  tab: 'live', sat: store.get('sat', 'hotbird'), lang: [], type: [], sort: 'Name', filmSort: 'Newest first', mineSort: 'Last added',
  last: store.get('lastChannel', ''), list: store.get('myList', []), back: null,
};
const TABS = [['live', 'Live TV'], ['farsi', 'Farsi'], ...(Films.available ? [['films', 'Films']] : []), ['mine', 'My list'], ['search', 'Search'], ['settings', 'Settings']];
const byId = new Map();
const regions = new Intl.DisplayNames(['en'], { type: 'region' });
const country = (c) => (c.c ? regions.of(c.c === 'UK' ? 'GB' : c.c) : 'Other');
const tongue = new Intl.DisplayNames(['en'], { type: 'language' });

// ---- Settings ----------------------------------------------------------
const VERSION = '0.5.1';
const BUILT = [...CHANNELS]; // empty in the store version
const PREFS = { // key: label, default, [value, name] pairs
  glass: ['Glass effect', 'balanced', [['clear', 'Clear'], ['balanced', 'Balanced'], ['solid', 'Solid']]],
  sky: ['Background', 'satellite', [['satellite', 'By satellite'], ['night', 'Night'], ['sunset', 'Sunset']]],
  tiles: ['Channel tiles', 'normal', [['large', 'Large'], ['normal', 'Normal'], ['small', 'Small']]],
  names: ['Farsi channel names', 'own', [['own', 'Persian'], ['latin', 'English']]],
  motion: ['Motion', 'full', [['full', 'Full'], ['less', 'Reduced']]],
  clock: ['Clock', '24', [['24', '24 hours'], ['12', '12 hours'], ['off', 'Hidden']]],
  quality: ['Picture quality', 'auto', [['auto', 'Auto'], ['best', 'Highest'], ['1080', 'Up to 1080p'], ['720', 'Up to 720p'], ['480', 'Up to 480p']]],
  subs: ['Channel subtitles', 'off', [['off', 'Off']]], // the languages come with the channel list
  filmSubs: ['Film subtitles', 'en', [['off', 'Off'], ['en', 'English, automatic'], ['fa', 'Persian, automatic']]],
  subSize: ['Subtitle size', 'normal', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']]],
  subBox: ['Subtitle background', 'none', [['none', 'None'], ['dark', 'Dark']]],
  barTime: ['Controls stay for', '5', [['3', '3 seconds'], ['5', '5 seconds'], ['10', '10 seconds']]],
  upKey: ['Up arrow', 'next', [['next', 'Next channel'], ['previous', 'Previous channel']]],
  start: ['Open the app with', 'live', [...TABS.filter(([k]) => k !== 'search' && k !== 'settings'), ['last', 'Last channel']]],
  home: ['First satellite', 'last', [['last', 'Last used'], ...SATS.map((x) => [x.id, x.name])]],
  source: ['Channel list', BUILT.length ? 'built' : 'off', [BUILT.length ? ['built', 'Built in'] : ['off', 'None'], ...(Lists.auto ? [['auto', 'Auto']] : []), ['own', 'My own list']]],
};
const prefs = {};
for (const [k, [, first, options]] of Object.entries(PREFS)) { const v = store.get(k, first); prefs[k] = options.some(([o]) => o === v) ? v : first; }
const prefName = (k) => PREFS[k][2].find(([v]) => v === prefs[k])[1];
function setPref(k, v) { prefs[k] = v; store.set(k, v); applyPref(k); }
function applyPref(k) {
  if (['glass', 'tiles', 'motion', 'subSize', 'subBox'].includes(k)) stage.dataset[k] = prefs[k];
  else if (k === 'clock') tick();
  else if (k === 'sky') paintSky();
}
const own = (c) => (prefs.names === 'own' ? c.own : undefined);
const lively = () => prefs.motion === 'full' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
if (prefs.home !== 'last') state.sat = prefs.home;

// ---- Channel list ------------------------------------------------------
// The channels are built in (the owner's version), or they come from the public list (Auto) or from an address that the viewer types.
const address = () => (prefs.source === 'auto' ? Lists.auto : prefs.source === 'own' ? store.get('ownList', '') : '');
const keptList = () => { const k = store.get('channelList', null); return k && k.url === address() ? k : null; }; // works without internet too
const keepList = (url, got) => store.set('channelList', { url, at: Date.now(), total: got.total, channels: got.channels });
const plain = () => !CHANNELS.some((c) => c.s.length); // a list that names no satellites
let fresh = null, listNote = ''; // a newer list waits for the next page, so nothing changes while somebody watches
function takeList(list) {
  fresh = null;
  CHANNELS.splice(0, CHANNELS.length, ...list);
  byId.clear(); for (const c of CHANNELS) byId.set(c.id, c);
  const codes = uniq(CHANNELS.flatMap((c) => c.sub || [])).sort((a, b) => (b === 'en') - (a === 'en') || tongue.of(a).localeCompare(tongue.of(b))), want = store.get('subs', 'off');
  PREFS.subs[2] = [['off', 'Off'], ...codes.map((k) => [k, tongue.of(k)])];
  prefs.subs = codes.includes(want) ? want : 'off';
}
function useList(mode, list) { // the viewer chose another list
  setPref('source', mode); takeList(list); listNote = '';
  if (state.tab === 'settings') { go('settings', 'source'); return; }
  go(state.tab); ($(`[data-sat="${state.sat}"]`, view) || $('[data-f]', view) || $('[aria-current]', tabs)).focus({ preventScroll: true });
}
async function updateList(must) { // true when the list loaded; otherwise the old one stays
  const url = address(), kept = keptList();
  if (!url || (!must && kept && Date.now() - kept.at < 6 * 3600000)) return true;
  listNote = '';
  let got; try { got = await Lists.load(url); } catch (e) {
    listNote = e.message;
    if (address() === url && !CHANNELS.length && ['live', 'farsi'].includes(state.tab) && layer.hidden) { go(state.tab); $('.act', view).focus({ preventScroll: true }); }
    return false;
  }
  if (address() !== url) return true; // another list was chosen in the meantime
  keepList(url, got);
  if (JSON.stringify(got.channels) !== JSON.stringify(CHANNELS)) { fresh = got.channels; settle(); }
  return true;
}
function settle() { // shows the newer list now if that disturbs nobody, otherwise go() does it later
  if (now || film || !layer.hidden || ['search', 'settings'].includes(state.tab)) return;
  const at = document.activeElement;
  go(state.tab, view.contains(at) ? at.dataset.key : null);
  if (!document.activeElement || document.activeElement === document.body) $('[aria-current]', tabs).focus({ preventScroll: true }); else reveal(document.activeElement);
}

// ---- Small parts -------------------------------------------------------
const satIcon = () => {
  const t = document.createElement('template');
  t.innerHTML = '<svg viewBox="0 0 60 60" aria-hidden="true"><g transform="rotate(-24 30 30)"><rect x="2" y="23" width="17" height="14" rx="3" fill="#BFD6EA"/><rect x="41" y="23" width="17" height="14" rx="3" fill="#BFD6EA"/><path d="M19 30h22" stroke="#fff" stroke-width="3"/><rect x="23" y="19" width="14" height="22" rx="5" fill="#fff"/></g></svg>';
  return t.content.firstChild;
};
const NAME_ROOM = { large: 320, normal: 286, small: 257 }; // width inside a card, in units of its own size
const pen = document.createElement('canvas').getContext('2d'), widths = new Map();
function wide(text, fa) { // the real width of a name at 31 px
  if (!widths.has(text)) { pen.font = `650 31px ${fa ? 'Vazirmatn' : '"Instrument Sans"'}, "Vazirmatn", sans-serif`; widths.set(text, pen.measureText(text).width - (fa ? 0 : text.length * 0.37)); }
  return widths.get(text);
}
function nameSize(name, fa, room) { // one line if it fits, otherwise two lines that break at the best place
  if (wide(name, fa) <= room) return 31;
  const w = name.split(' '), line = Math.min(...w.map((_, i) => Math.max(wide(w.slice(0, i + 1).join(' '), fa), wide(w.slice(i + 1).join(' '), fa))));
  return Math.max(23, Math.min(27, (31 * room) / line));
}
function tile(c, big) { // the name on the left, what the channel offers on the right
  const fa = own(c), name = fa || c.n, kept = state.tab !== 'mine' && state.list.includes(c.id), hd = c.q >= 720 ? 'HD' : '';
  const marks = [hd && el('i', { class: 'mark' }, hd), c.sub && el('i', { class: 'mark' }, 'CC'), kept && savedIcon()].filter(Boolean);
  const stack = !big && marks.length > 1, across = Math.ceil(marks.length / 2); // two marks stand on each other, so the name keeps its room
  const fs = big ? 40 : nameSize(name, fa, NAME_ROOM[prefs.tiles] - (across ? 6 + across * 50 : 0));
  const about = [c.n, c.l, c.g, hd, c.sub && 'subtitles', kept && 'in my list', big && 'last watched'].filter(Boolean).join(', ');
  return btn('tile' + (big ? ' big' : ''), '', () => openPlayer(c), { 'data-t': c.g, 'data-key': c.id, 'data-kept': String(kept), 'aria-label': about }).also((b) => b.append(
    el('span', { class: 'name', style: `--fs:${fs.toFixed(1)}px`, dir: fa ? 'rtl' : 'ltr' }, name),
    ...(marks.length || big ? [el('span', { class: 'marks' + (stack ? ' stack' : '') }, big ? el('span', { class: 'last' }, 'Last watched') : null, ...marks)] : [])));
}
const savedIcon = () => { const t = document.createElement('template'); t.innerHTML = '<svg class="kept" viewBox="0 0 32 32" aria-hidden="true"><path d="M10 3h12a3 3 0 0 1 3 3v23l-9-6.500L7 29V6a3 3 0 0 1 3-3z" fill="currentColor"/></svg>'; return t.content.firstChild; };
Element.prototype.also = function (f) { f(this); return this; };
const uniq = (a) => [...new Set(a)].sort();
const inOrder = new Intl.Collator('en', { numeric: true }).compare, byName = (a, b) => inOrder(a.n, b.n); // 2 comes before 10
const SORTS = { Name: byName, Language: (a, b) => a.l.localeCompare(b.l) || byName(a, b), Country: (a, b) => country(a).localeCompare(country(b)) || byName(a, b) };
const plural = (n) => `${n} ${prefs.source === 'own' ? '' : 'free '}${n === 1 ? 'channel' : 'channels'}`;
function sections(list, farsiFirst, first) { // one heading and one grid per group; "first" limits the tiles that are built at once
  const groups = new Map([...(farsiFirst ? ['Farsi'] : []), ...(state.sort === 'Name' ? GROUPS : [])].map((g) => [g, []]));
  const of = { Name: (c) => c.g, Language: (c) => c.l, Country: country }[state.sort];
  for (const c of [...list].sort(SORTS[state.sort])) { const g = farsiFirst && c.l === 'Farsi' ? 'Farsi' : of(c); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(c); }
  let room = first;
  const later = [], shown = [], order = [];
  for (const [g, all] of groups) {
    if (!all.length) continue;
    const big = all.find((c) => c.id === state.last), cs = big ? [big, ...all.filter((c) => c !== big)] : all;
    order.push(...cs.map((c) => c.id));
    const make = (some) => some.map((c) => tile(c, c === big));
    const grid = el('div', { class: 'grid' }), group = el('section', { class: 'group' }, el('h2', {}, g, el('small', {}, String(cs.length))), grid);
    const start = Math.max(0, room); room -= cs.length;
    grid.append(...make(cs.slice(0, start)));
    if (start) shown.push(group);
    for (let i = start; i < cs.length; i += 60) later.push(() => { grid.append(...make(cs.slice(i, i + 60))); return [group, Math.min(60, cs.length - i)]; });
  }
  shown.order = order;
  shown.more = () => { const groups = []; for (let n = 0; later.length && n < 60;) { const [g, k] = later.shift()(); groups.push(g); n += k; } return groups; }; // about 60 tiles more
  return shown;
}
let restTimer, more = null; // the tiles below the screen follow in small steps, so long lists don't stop the TV
function fill(box, list, farsiFirst, quick) {
  clearTimeout(restTimer);
  const parts = sections(list, farsiFirst, quick ? { large: 20, normal: 30, small: 42 }[prefs.tiles] : 180);
  box.replaceChildren(...(list.length ? parts : [noMatch()]));
  const add = () => { const groups = parts.more(); for (const g of groups) if (!g.isConnected) box.append(g); if (!groups.length) more = null; return groups.length; };
  const rest = () => { if (add()) restTimer = setTimeout(rest, 30); };
  more = { add, all: () => { clearTimeout(restTimer); while (add()); }, order: parts.order };
  restTimer = setTimeout(rest, quick ? 800 : 30);
}

// The filters of the open page sit on the right of the top bar.
const GROUP_BY = [['Name', 'Group by type'], ['Language', 'Group by language'], ['Country', 'Group by country']];
const SHORT = { Name: 'By type', Language: 'By language', Country: 'By country' };
function pill(key, options, short = {}) { // one choice; the first option is the normal one
  return btn('pill', el('span', {}, short[state[key]] || state[key]), (e) => openMenu(e.currentTarget, options, state[key], (o) => { state[key] = o; refresh(); $(`[data-key="${key}"]`, filterBar)?.focus({ preventScroll: true }); }), { 'data-key': key, 'data-on': String(state[key] !== options[0][0]), 'aria-haspopup': 'menu' });
}
const CHOICES = { lang: ['Language', 'All languages', (c) => c.l], type: ['Type', 'All types', (c) => c.g] };
const chosen = (key, list) => { const there = new Set(list.map(CHOICES[key][2])); return state[key].filter((v) => there.has(v)); }; // a choice that this satellite doesn't have waits for the next one
const sift = (list, keys) => keys.reduce((some, k) => { const want = chosen(k, list); return want.length ? some.filter((c) => want.includes(CHOICES[k][2](c))) : some; }, list);
function choicePill(key, list, keys) { // several choices at once
  const [name, , of] = CHOICES[key], want = chosen(key, list), values = uniq(list.map(of)); if (key === 'type') values.sort((a, b) => (GROUPS.indexOf(a) + 1 || 99) - (GROUPS.indexOf(b) + 1 || 99));
  return btn('pill', el('span', {}, want.length === 1 ? want[0] : name), (e) => openChoices(e.currentTarget, key, list, keys, values), { 'data-key': key, 'data-on': String(want.length > 0), 'aria-haspopup': 'menu', 'aria-label': `${name}: ${want.join(', ') || 'all'}` })
    .also((b) => { if (want.length > 1) b.append(el('b', {}, String(want.length))); });
}
function openChoices(from, key, list, keys, values) {
  const [, all, of] = CHOICES[key], rest = sift(list, keys.filter((k) => k !== key));
  const set = (next) => { state[key] = next.sort(); refresh(true); show(); };
  const row = (value, label, n) => btn('choice', el('i', { class: 'box' }), () => set(!value ? [] : state[key].includes(value) ? state[key].filter((v) => v !== value) : [...state[key], value]), { role: 'menuitemcheckbox', 'data-value': value })
    .also((b) => b.append(el('span', {}, label), el('small', {}, String(n))));
  const done = btn('act done', '', back);
  const menu = el('div', { class: 'menu glass choices', role: 'menu' }, columns([row('', all, rest.length), ...values.map((v) => row(v, v, rest.filter((c) => of(c) === v).length))]), done);
  function show() {
    const want = chosen(key, list), n = sift(list, keys).length;
    for (const b of $$('.choice', menu)) b.setAttribute('aria-checked', String(b.dataset.value ? want.includes(b.dataset.value) : !want.length));
    done.textContent = n ? `Show ${n} ${n === 1 ? 'channel' : 'channels'}` : 'No channels match';
  }
  show(); showMenu(menu, from);
}
const clearFilters = () => { state.lang = []; state.type = []; refresh(); ($('.tile', view) || $('[data-f]', view))?.focus({ preventScroll: true }); };
const noMatch = () => el('div', { class: 'none' }, el('p', {}, 'No channels match these filters.'), btn('act', 'Show all channels', clearFilters, { 'data-key': 'clear' }));
function setFilters(...parts) { filterBar.replaceChildren(...parts.filter(Boolean)); filterBar.hidden = !filterBar.childElementCount; }
function refresh(quick) {
  if (state.tab === 'live' && CHANNELS.length && !plain()) fillLive(quick); else { view.replaceChildren(); PAGES[state.tab](quick); }
  view.scrollTop = 0;
}
const head = (title, lead) => el('div', { class: 'head' }, el('h1', {}, title), lead);
const lead = (text) => el('p', { class: 'lead' }, text);

// ---- Live TV -----------------------------------------------------------
const ARC = (x) => 186 + (x * x) / 8000;
const spot = (deg) => {
  const d = deg - SATS.find((s) => s.id === state.sat).deg;
  const x = Math.sign(d) * 71 * Math.pow(Math.abs(d), 0.689);
  return { x, y: ARC(x) };
};
const onSat = () => CHANNELS.filter((c) => c.s.includes(state.sat));
function emptyArc() {
  const line = document.createElement('template');
  line.innerHTML = '<svg class="line" viewBox="0 0 1920 420" aria-hidden="true"><path d="M-40 311Q960 61 1960 311" fill="none" stroke="#fff" stroke-opacity=".42" stroke-width="2.5"/></svg>';
  return el('div', { class: 'arc' }, line.content.firstChild, el('div', { class: 'beam' }), el('i', { class: 'ring' }));
}
function noList() { // the store version starts here
  const arc = emptyArc(), url = address();
  arc.append(el('div', { class: 'sat lone' }, satIcon()), el('div', { class: 'here' }, el('h1', {}, url ? 'Channel list' : 'No channels yet'),
    el('p', {}, url ? listNote || 'Loading the channel list' : 'This app is a player and comes without channels. Choose a channel list to start.')));
  view.append(arc, el('div', { class: 'acts begin' }, ...(!url ? [Lists.auto && btn('act', 'Use the public list', () => listSheet('auto'), { 'data-key': 'auto' }), btn('act', 'Add my own list', () => listSheet('own'), { 'data-key': 'own' })]
    : listNote ? [btn('act', 'Try again', () => { listNote = ''; go(state.tab); $('[aria-current]', tabs).focus(); updateList(true); }, { 'data-key': 'again' }), btn('act', 'Choose another list', () => go('settings', 'source'), { 'data-key': 'other' })] : []).filter(Boolean)));
}
function live(quick) {
  if (!CHANNELS.length) { noList(); return; }
  if (plain()) {
    const keys = ['lang', 'type'], list = sift(CHANNELS, keys), box = el('div', { class: 'groups' });
    setFilters(choicePill('lang', CHANNELS, keys), choicePill('type', CHANNELS, keys), pill('sort', GROUP_BY, SHORT));
    view.append(el('div', { class: 'page over' }, head('Live TV', lead(plural(list.length)))), box);
    fill(box, list, true, quick); return;
  }
  const arc = emptyArc();
  for (let d = -45; d <= 80; d += 5) arc.append(el('i', { class: 'dot', 'data-deg': d }));
  for (const s of SATS) {
    const b = btn('sat', '', () => pickSat(s.id), { 'data-sat': s.id, 'data-key': s.id, 'aria-label': `${s.name}, ${s.place}` });
    b.append(satIcon(), el('span', {}, s.name, el('small', {}, s.place)));
    b.addEventListener('focus', () => pickSat(s.id, true));
    arc.append(b);
  }
  arc.append(el('div', { class: 'here' }, el('h1'), el('p')));
  view.append(el('div', { class: 'live' }, arc, el('div', { class: 'groups' })));
  layArc(); fillLive();
}
function satSpots() { // like spot(), but neighbours keep room for their names
  const out = {}, at = SATS.findIndex((s) => s.id === state.sat);
  for (const step of [1, -1]) {
    let last = 0;
    for (let i = at + step; SATS[i]; i += step) {
      last = Math.max(last + (last ? 178 : 250), Math.abs(spot(SATS[i].deg).x));
      out[SATS[i].id] = { x: step * last, y: ARC(last) };
    }
  }
  out[state.sat] = { x: 0, y: ARC(0) };
  return out;
}
function layArc() {
  const sats = satSpots();
  for (const n of $$('.dot, .sat', view)) {
    const p = n.dataset.sat ? sats[n.dataset.sat] : spot(Number(n.dataset.deg));
    n.style.transform = `translate(${p.x}px, ${p.y}px)`;
    if (n.dataset.sat) n.setAttribute('aria-pressed', String(n.dataset.sat === state.sat));
    n.style.opacity = Math.abs(p.x) > 900 ? 0.35 : 1;
  }
}
function fillLive(quick) {
  const s = SATS.find((x) => x.id === state.sat), here = onSat(), keys = ['lang', 'type'], list = sift(here, keys);
  $('.here h1', view).textContent = s.name;
  $('.here p', view).textContent = `${s.place}, ${plural(list.length)}`;
  setFilters(satPill(s), choicePill('lang', here, keys), choicePill('type', here, keys), pill('sort', GROUP_BY, SHORT));
  fill($('.groups', view), list, true, quick);
  paintSky();
}
const satPill = (s) => btn('pill satpill', el('span', {}, s.name), (e) => openMenu(e.currentTarget, SATS.map((x) => [x.id, `${x.name}, ${x.place}`]), state.sat, (id) => { // shown when the arc is out of sight
  view.scrollTop = 0; $(`[data-sat="${id}"]`, view).focus({ preventScroll: true });
}), { 'data-key': 'sat', 'data-on': 'true', 'aria-haspopup': 'menu' });
// Changing the satellite: the beam swings over and locks on, and the new channels come in from that side.
// The channels move as one piece, because many moving parts made the TV drop frames.
let satTimer;
const EASE = 'cubic-bezier(.23, 1, .32, 1)';
function pickSat(id) {
  if (state.sat === id) return;
  const at = (x) => SATS.findIndex((s) => s.id === x), dir = Math.sign(at(id) - at(state.sat));
  state.sat = id; store.set('sat', id); layArc();
  clearTimeout(satTimer);
  if (lively()) {
    const beam = $('.beam', view), ring = $('.ring', view);
    for (const e of [beam, ring]) e.getAnimations().forEach((a) => a.cancel());
    beam.animate([{ transform: 'none' }, { transform: `rotate(${dir * -16}deg) scaleX(.12)`, offset: 0.35 }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.4, 0, .2, 1)' });
    ring.animate([{ transform: 'scale(.5)', opacity: 0.8 }, { transform: 'scale(3)', opacity: 0 }], { duration: 460, delay: 300, easing: 'ease-out' });
  }
  satTimer = setTimeout(() => { fillLive(true); arrive(dir); }, lively() ? 130 : 60);
}
function arrive(dir) {
  if (!lively()) return;
  $('.here', view).animate([{ transform: `translateX(${dir * 120}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: EASE });
  $('.groups', view).animate([{ transform: `translateX(${dir * 150}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: EASE });
}
const SKIES = { night: ['#050B1F', '#0B1938', '#1A3560'], sunset: ['#1B1B4A', '#5B3A74', '#B8654F'] };
let front = null, painted = '';
function paintSky() {
  const [top, mid, low] = SKIES[prefs.sky] || SATS.find((x) => x.id === state.sat).sky;
  const look = `linear-gradient(${top} 0%, ${mid} 58%, ${low} 112%)`;
  if (look === painted) return;
  const next = front === $('#skyA') ? $('#skyB') : $('#skyA');
  next.style.background = painted = look;
  stage.style.setProperty('--top', top);
  next.classList.add('show'); front?.classList.remove('show'); front = next;
}

// ---- Other pages -------------------------------------------------------
function farsi(quick) {
  if (!CHANNELS.length) { noList(); return; }
  const all = CHANNELS.filter((c) => c.l === 'Farsi'), list = sift(all, ['type']), box = el('div', { class: 'groups' });
  if (!all.length) { view.append(el('div', { class: 'page' }, head('Farsi', lead('Your channel list names no Farsi channels.')))); return; }
  setFilters(choicePill('type', all, ['type']), pill('sort', GROUP_BY.filter(([k]) => k !== 'Language'), SHORT));
  view.append(el('div', { class: 'page over' }, head('Farsi', lead(plural(list.length) + (plain() ? '' : ', from satellites and from the internet')))), box);
  fill(box, list, false, quick);
}
function mine() {
  const list = state.list.map((id) => byId.get(id)).filter(Boolean);
  setFilters(list.length > 1 && pill('mineSort', [['Last added', 'Last added'], ['A to Z', 'A to Z']]));
  if (state.mineSort === 'A to Z') list.sort(byName); else list.reverse();
  view.append(el('div', { class: 'page' }, head('My list', lead(list.length ? `${list.length} saved ${list.length === 1 ? 'channel' : 'channels'}` : 'Nothing saved yet. Open a channel and choose Add to my list.')),
    el('div', { class: 'grid' }, ...list.map((c) => tile(c)))));
}
const FILM_SORTS = { 'Newest first': (a, b) => b.date.localeCompare(a.date), 'Most watched': (a, b) => b.views - a.views, 'A to Z': (a, b) => (a.en || a.fa).localeCompare(b.en || b.fa) };
function filmCard(f) {
  const seen = store.get('places', {})[f.id];
  return btn('film', '', () => openFilm(f), { 'data-key': f.id, 'aria-label': f.en || f.fa }).also((b) => b.append(
    el('span', { class: 'shot' }, el('img', { src: `https://i.ytimg.com/vi/${f.id}/hqdefault.jpg`, alt: '', loading: 'lazy' }), seen ? el('i', { style: `width:${Math.min(100, (seen.at / seen.of) * 100)}%` }) : null),
    el('span', { class: 'name', dir: f.fa ? 'rtl' : 'ltr' }, f.fa || f.en), el('span', { class: 'meta' }, f.fa ? f.en : '')));
}
function films() {
  const note = lead('Loading the films'), grid = el('div', { class: 'filmgrid' });
  setFilters(pill('filmSort', Object.keys(FILM_SORTS).map((k) => [k, k])));
  view.append(el('div', { class: 'page' }, head('Films', note), grid));
  Films.load().then((all) => {
    const list = [...all].sort(FILM_SORTS[state.filmSort]);
    note.textContent = `${list.length} free Iranian films from IMVBox on YouTube`;
    grid.replaceChildren(...list.map(filmCard));
  }, () => { note.textContent = 'The film list didn’t load. Check the internet connection and open this page again.'; });
}
const words = (c) => [c.n, c.own, c.l, c.l === 'Farsi' ? 'Persian فارسی' : '', c.g, c.sub ? 'subtitles cc' : '', c.q >= 720 ? 'hd' : '', country(c), ...SATS.filter((s) => c.s.includes(s.id)).map((s) => s.name)].join(' ').toLowerCase();
function search() {
  const HINT = CHANNELS.length ? 'Type a channel, a language, a country or a type.' : 'There are no channels yet. Choose a channel list in Settings.';
  const out = el('div', { class: 'grid' }), note = lead(HINT);
  const run = (q) => {
    const hit = q ? CHANNELS.filter((c) => q.split(/\s+/).every((w) => words(c).includes(w))) : [];
    out.replaceChildren(...hit.slice(0, 60).map((c) => tile(c)));
    note.textContent = !q ? HINT : hit.length ? `${hit.length} ${hit.length === 1 ? 'channel' : 'channels'}` : 'Nothing found. Try a language, a country or part of a name.';
  };
  setFilters(el('input', { class: 'field', 'data-f': '', 'data-key': 'field', placeholder: 'Search channels', 'aria-label': 'Search', oninput: (e) => run(e.target.value.trim().toLowerCase()) }));
  view.append(el('div', { class: 'page' }, head('Search', note), out));
}
function settings() {
  const row = (key, label, value, onclick) => btn('row', el('span', {}, label), onclick, { 'data-key': key }).also((b) => b.append(el('span', { class: 'value' }, value)));
  const option = (k) => row(k, PREFS[k][0], prefName(k), (e) => {
    const b = e.currentTarget;
    openMenu(b, PREFS[k][2], prefs[k], (v) => { setPref(k, v); $('.value', b).textContent = prefName(k); });
  });
  const panel = (title, ...rows) => el('section', { class: 'panel glass' }, el('h2', {}, title), ...rows);
  const tell = (key, text) => { $(`[data-key="${key}"] .value`, view).textContent = text; };
  const source = () => row('source', PREFS.source[0], prefName('source'), (e) => openMenu(e.currentTarget, PREFS.source[2], prefs.source, (v) => {
    if (v === 'own' || (v === 'auto' && prefs.source !== 'auto')) listSheet(v); else if (v !== prefs.source) useList(v, v === 'built' ? BUILT : []);
  }));
  const update = () => row('update', 'Update the list', keptList() ? when(keptList().at) : 'Now', () => {
    tell('update', 'Loading');
    updateList(true).then((ok) => { if (state.tab !== 'settings' || !$('[data-key="update"]', view)) return; if (!ok) tell('update', 'Didn’t load'); else if (layer.hidden) go('settings', document.activeElement?.dataset.key); });
  });
  const total = keptList()?.total || 0, cut = total > CHANNELS.length ? ` It shows the first ${CHANNELS.length.toLocaleString('en')} of ${total.toLocaleString('en')}.` : '';
  const origin = { built: ' Channel addresses come from iptv-org.', auto: ' The public list is on GitHub, its addresses come from iptv-org.', own: ` Your list is on ${prefs.source === 'own' ? new URL(address()).hostname : ''}.${cut}`, off: '' }[prefs.source];
  view.append(el('div', { class: 'page' }, head('Settings'), el('div', { class: 'panels' },
    panel('Look', ...['glass', 'sky', 'tiles', 'names', 'motion', 'clock'].map(option)),
    panel('Watching', ...['quality', 'subs', ...(Films.available ? ['filmSubs'] : []), 'subSize', 'subBox', 'barTime', 'upKey'].map(option)),
    panel('Start and data', source(), ...(address() ? [update()] : []), option('start'), ...(plain() ? [] : [option('home')]),
      row('history', 'Watch history', 'Clear', () => ask('Clear the watch history?', 'The app forgets the last channel and where you stopped in films.', 'Keep it', 'Clear', () => {
        state.last = ''; store.set('lastChannel', ''); store.set('places', {}); tell('history', 'Cleared');
      })),
      row('list', 'My list', `${state.list.length} saved`, () => ask('Empty my list?', 'This removes every saved channel from the list.', 'Keep it', 'Empty', () => {
        state.list = []; store.set('myList', []); tell('list', '0 saved');
      })))),
  el('div', { class: 'foot' }, el('p', { class: 'about' }, `Version ${VERSION} with ${CHANNELS.length || 'no'} channels.${origin}${Films.available ? ' Films come from IMVBox on YouTube.' : ''}`), btn('act', 'Privacy', privacySheet, { 'data-key': 'privacy' }))));
}
const PAGES = { live, farsi, films, mine, search, settings };
function go(tab, keep) {
  clearTimeout(satTimer); clearTimeout(restTimer); more = null;
  if (fresh) takeList(fresh);
  if (tab === 'farsi' && state.sort === 'Language') state.sort = 'Name';
  state.tab = tab; view.replaceChildren(); view.scrollTop = 0; setFilters(); PAGES[tab]();
  $$('button', tabs).forEach((b) => b.dataset.key === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (keep && !$(`[data-key="${CSS.escape(keep)}"]`, view)) more?.all();
  if (keep) ($(`[data-key="${CSS.escape(keep)}"]`, view) || $(`[data-sat="${state.sat}"]`, view) || $('[data-f]', view) || $('[aria-current]', tabs))?.focus({ preventScroll: true });
}

// ---- Layers ------------------------------------------------------------
function openMenu(from, options, current, pick, note) { // options are [value, label] pairs
  showMenu(el('div', { class: 'menu glass', role: 'menu' }, columns(options.map(([value, label]) => btn('', label, () => { closeLayer(); from.focus({ preventScroll: true }); pick(value); }, { role: 'menuitemradio', 'aria-checked': String(current === value) }))), note ? el('p', { class: 'why' }, note) : null), from);
}
const columns = (rows) => el('div', { class: 'rows', style: rows.length > 7 ? `grid-template-rows:repeat(${Math.ceil(rows.length / 2)},auto);grid-auto-flow:column` : null }, ...rows); // a long menu gets two columns, so nothing is out of sight
function showMenu(menu, from) {
  const s = stage.getBoundingClientRect(), r = from.getBoundingClientRect(), k = s.width / 1920;
  state.back = from; layer.className = ''; layer.replaceChildren(menu); layer.hidden = false;
  const w = menu.offsetWidth, h = menu.offsetHeight, below = (r.bottom - s.top) / k + 18, above = (r.top - s.top) / k - 24 - h;
  const x = Math.max(40, Math.min(from.classList.contains('row') ? (r.right - s.left) / k - w : (r.left - s.left) / k, 1840 - w)), under = below + h <= 1040;
  menu.style.left = `${x}px`; menu.style.top = `${under ? below : above >= 40 ? above : 1040 - h}px`;
  menu.style.transformOrigin = `${((r.left + r.right) / 2 - s.left) / k - x}px ${under ? 0 : 100}%`; // it grows out of its button
  ($('[aria-checked="true"]', menu) || $('button', menu)).focus();
}
function saveButton(id) {
  const text = () => (state.list.includes(id) ? 'Remove from my list' : 'Add to my list');
  return btn('act', text(), (e) => {
    state.list = state.list.includes(id) ? state.list.filter((x) => x !== id) : [...state.list, id];
    store.set('myList', state.list); e.currentTarget.textContent = text();
  }, { 'data-key': 'save' });
}
function ask(title, text, no, yes, fn) {
  state.back = document.activeElement; layer.className = 'dim';
  layer.replaceChildren(el('div', { class: 'sheet small glass', role: 'dialog', 'aria-label': title }, el('h2', {}, title), text ? el('p', {}, text) : null,
    el('div', { class: 'acts' }, btn('act', no, back), btn('act', yes, () => { back(); fn(); }))));
  layer.hidden = false; $('.act', layer).focus();
}
function listSheet(mode) { // explains the list or asks for its address, and stays open while it loads
  const auto = mode === 'auto', title = auto ? 'Use the public list?' : 'Your channel list';
  const field = auto ? null : el('input', { class: 'field', type: 'url', 'data-f': '', 'data-key': 'address', value: store.get('ownList', ''), placeholder: 'example.com/channels.m3u', 'aria-label': 'Address of the list', autocomplete: 'off', spellcheck: 'false', onkeydown: (e) => { if (e.key === 'Enter' && field.value.trim()) { e.preventDefault(); run(); } } });
  const note = el('p', { class: 'note', role: 'status' });
  let busy = false;
  async function run() {
    if (busy) return;
    busy = true; note.textContent = 'Loading the list';
    try {
      const url = auto ? Lists.auto : Lists.tidy(field.value), got = await Lists.load(url);
      if (!note.isConnected) return; // closed in the meantime
      if (!auto) store.set('ownList', url);
      keepList(url, got); closeLayer(); useList(mode, got.channels);
    } catch (e) { note.textContent = e.message; } finally { busy = false; }
  }
  state.back = document.activeElement; layer.className = 'dim';
  layer.replaceChildren(el('div', { class: 'sheet small list glass', role: 'dialog', 'aria-label': title }, el('h2', {}, title),
    el('p', {}, auto ? 'The app downloads a list of links to free channels from GitHub and looks for a newer one when it starts. GitHub then sees this TV’s internet address. The channels belong to their broadcasters, who didn’t make this list. Some don’t play in every country.' : 'Type the web address of an M3U list. The app keeps it on this TV and looks for a newer one when it starts.'),
    field, note, el('div', { class: 'acts' }, btn('act', auto ? 'Not now' : 'Cancel', back), btn('act', auto ? 'Turn on Auto' : 'Load the list', run, { 'data-key': 'load' }))));
  layer.hidden = false; (field || $('.act', layer)).focus();
}
function privacySheet() {
  const from = document.activeElement, films = Films.available, part = (title, text) => [el('h3', {}, title), el('p', {}, text)];
  state.back = from; layer.className = 'dim';
  layer.replaceChildren(el('div', { class: 'sheet small policy glass', role: 'dialog', 'aria-label': 'Privacy' }, el('h2', {}, 'Privacy'),
    ...part('What the maker of this app gets', 'Nothing. There is no account, no advertising and no tracking.'),
    ...part('What stays on this TV', `Your settings, your saved channels, the last channel and your channel list${films ? ', and where you stopped in films' : ''}. The app keeps them until you delete them.`),
    ...part('Who sees this TV’s internet address', `The server of each channel you open, as with any website. With Auto also GitHub in the USA, where the public list is kept. With your own list also the server you chose.${films ? ' With films also YouTube.' : ''}`),
    ...part('Questions', 'github.com/sina-soroush/LG-webos-iptv'),
    el('div', { class: 'acts' }, btn('act', 'Close', back), btn('act', 'Delete all data', () => {
      back();
      ask('Delete all data?', 'The app forgets your settings, your saved channels and your channel list, and starts as new.', 'Keep it', 'Delete', () => { try { localStorage.clear(); } catch { /* private mode */ } location.reload(); });
    }, { 'data-key': 'erase' }))));
  layer.hidden = false; $('.act', layer).focus();
}
const askToClose = () => ask('Close the app?', '', 'Keep watching', 'Close', () => window.close());
function closeLayer() { layer.hidden = true; layer.replaceChildren(); }

// ---- Player ------------------------------------------------------------
// The TV plays HLS itself, so there is no player library.
const START_LIMIT = 20000, barTime = () => Number(prefs.barTime) * 1000;
let now = null; // the open channel, its video element, its neighbours and its timers
function openPlayer(c) {
  const order = uniqueIds(more?.order || $$('.tile', view).map((t) => t.dataset.key)); // channel up and down go through the whole page
  const video = el('video', { playsinline: '', autoplay: '' });
  now = { c, order, video, tries: 0, sub: 'off' };
  video.addEventListener('playing', () => { clearTimeout(now?.limit); say(''); });
  video.addEventListener('waiting', () => say('Loading'));
  video.addEventListener('error', () => { if (now?.video === video && video.getAttribute('src')) failed(); });
  player.replaceChildren(video, el('div', { class: 'subs' }), el('p', { class: 'stand', role: 'status' }), el('div', { class: 'bar glass' }));
  player.hidden = false; stage.classList.add('watching');
  tune(c);
}
const uniqueIds = (ids) => [...new Set(ids)];
const say = (text) => { const p = $('.stand', player); if (p) p.textContent = text; };
function tune(c, again) {
  if (!again) now.tries = 0;
  now.text?.stop(); now.text = null;
  const want = prefs.subs;
  now.c = c; now.sub = c.sub?.includes(want) ? want : 'off'; state.last = c.id; store.set('lastChannel', c.id);
  clearTimeout(now.limit); clearTimeout(now.retry);
  $('.subs', player).textContent = '';
  now.sizes = []; now.apart = false; now.size = 'auto';
  say('Loading'); fillBar(); showBar();
  const first = again ? 'auto' : prefs.quality, turn = now.turn = {}; // after a failure the TV chooses the size itself
  if (first === 'auto') play(c.u); else now.video.pause();
  Quality.read(c.u).catch(() => ({ sizes: [], apart: false })).then(({ sizes, apart }) => { // without a readable list the TV chooses
    if (now?.turn !== turn) return; // another channel is open by now
    now.sizes = sizes; now.apart = apart;
    if (first !== 'auto') { if (sizes.length && !apart) setSize(String(Quality.pick(sizes, first).height)); else play(c.u); }
    if (!$('[data-key="again"]', player)) { $('.bar .acts', player).prepend(...[qualityButton()].filter(Boolean)); fitName(); }
  });
}
function play(url) {
  now.video.src = url; now.video.load();
  now.video.play()?.catch(() => { /* the error event or the time limit reports it */ });
  clearTimeout(now.limit); now.limit = setTimeout(failed, START_LIMIT);
  if (now.sub !== 'off') setSubtitles(now.sub); // the clock of the picture starts again
}
function setSize(k) { // 'auto' or a height
  now.size = k; say('Loading');
  play(k === 'auto' ? now.c.u : Quality.pick(now.sizes, k).url);
}
const sizeName = (k) => (k === 'auto' ? 'Auto' : `${k}p`);
function qualityButton() { // for the open channel only; the setting is for all channels
  if (!now.sizes.length) return null;
  const menu = (e) => {
    openMenu(e.currentTarget, ['auto', ...(now.apart ? [] : now.sizes.map((x) => String(x.height)))].map((k) => [k, sizeName(k)]), now.size, (k) => {
      if (k !== now.size) setSize(k);
      $('.bar [data-key="quality"]', player).textContent = `Quality: ${sizeName(k)}`; showBar();
    }, now.apart && 'This channel sends its sound separately, so only the TV can change the quality.');
  };
  return btn('act', `Quality: ${sizeName(now.size)}`, menu, { 'data-key': 'quality', 'aria-haspopup': 'menu' });
}
function failed() {
  if (!now) return;
  clearTimeout(now.limit);
  if (now.tries++ < 1) { now.retry = setTimeout(() => now && tune(now.c, true), 1500); return; }
  say('This channel didn’t start. It may be off air or closed in your country. Press up or down for another channel.');
  fillBar(true); showBar(true);
}
function fillBar(stopped) {
  const { c } = now, saved = document.activeElement?.dataset.key;
  const step = (d, label) => btn('act round ' + (d > 0 ? 'next' : 'prev'), '', () => zap(d), { 'aria-label': label, 'data-key': label });
  $('.bar', player).replaceChildren(
    el('div', { class: 'who' }, el('h2', { dir: 'auto' }, own(c) || c.n), el('div', { class: 'now' }, stopped ? null : el('i'), [stopped ? 'Not playing' : 'Live', c.l !== 'Other' && c.l, c.g].filter(Boolean).join(', '))),
    el('div', { class: 'acts' }, stopped ? btn('act', 'Try again', () => tune(now.c), { 'data-key': 'again' }) : null, stopped ? null : qualityButton(), stopped ? null : subtitleButton(c),
      saveButton(c.id), btn('act', 'All channels', back, { 'data-key': 'all' }), step(1, 'Next channel'), step(-1, 'Previous channel')));
  ($(stopped ? '.bar [data-key="again"]' : `.bar [data-key="${saved}"]`, player) || $('.bar .next', player)).focus({ preventScroll: true });
  fitName();
}
function fitName() { const h = $('.bar h2', player); h.classList.remove('long'); h.classList.toggle('long', h.scrollWidth > h.clientWidth + 1); } // a long name takes two smaller lines
function subtitleButton(c) {
  if (!c.sub) return null;
  const codes = ['off', ...[...c.sub].sort((a, b) => (b === 'en') - (a === 'en'))], name = (k) => (k === 'off' ? 'Off' : tongue.of(k));
  return btn('act', `Subtitles: ${name(now.sub)}`, (e) => openMenu(e.currentTarget, codes.map((k) => [k, name(k)]), now.sub, (k) => {
    setPref('subs', k); setSubtitles(k);
    $('.bar [data-key="subs"]', player).textContent = `Subtitles: ${name(k)}`; showBar();
  }), { 'data-key': 'subs', 'aria-haspopup': 'menu' });
}
function setSubtitles(code) {
  now.text?.stop(); now.text = null; now.sub = code;
  const box = $('.subs', player), video = now.video;
  if (code === 'off') return;
  now.text = Subtitles.start(video, now.c.u, code, (t) => { box.textContent = t; }, () => {
    if (now?.video !== video) return;
    box.textContent = 'The subtitles didn’t load.'; setTimeout(() => { if (box.textContent.startsWith('The subtitles')) box.textContent = ''; }, 5000);
  });
}
const barAway = () => $('.bar', player)?.classList.contains('away');
function showBar(stay) {
  const bar = $('.bar', player); if (!bar) return;
  const was = barAway(); bar.classList.remove('away'); player.classList.add('up'); // subtitles move above the bar
  if (was || !bar.contains(document.activeElement)) ($('[data-key="again"]', bar) || $('.next', bar)).focus({ preventScroll: true });
  clearTimeout(now.bar);
  if (!stay) now.bar = setTimeout(() => { if (now && layer.hidden && !now.video.paused) { bar.classList.add('away'); player.classList.remove('up'); document.activeElement?.blur(); } else if (now) showBar(); }, barTime());
}
function zap(step) {
  const { order, c } = now, i = order.indexOf(c.id);
  tune(byId.get(order[(i + step + order.length) % order.length]));
}
function closePlayer() {
  const { video } = now;
  now.text?.stop();
  for (const t of ['limit', 'retry', 'bar']) clearTimeout(now[t]);
  now = null; video.pause(); video.removeAttribute('src'); video.load();
  player.hidden = true; player.replaceChildren(); stage.classList.remove('watching');
  if (state.tab !== 'search') go(state.tab, state.last);
  else { // keeps the words that were typed
    for (const t of $$('.tile', view)) if (t.dataset.kept !== String(state.list.includes(t.dataset.key))) t.replaceWith(tile(byId.get(t.dataset.key)));
    $(`[data-key="${CSS.escape(state.last)}"]`, view)?.focus({ preventScroll: true });
  }
  reveal(document.activeElement);
}
// ---- Film player -------------------------------------------------------
// YouTube's player stays uncovered: while the bar is open, the picture moves up to make room.
let film = null;
const filmSay = (func, ...args) => film?.frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
const hms = (s) => { const p = [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s) % 60]; return (p[0] ? p : p.slice(1)).map((n, i) => (i ? String(n).padStart(2, '0') : n)).join(':'); };
function openFilm(f) {
  const from = store.get('places', {})[f.id]?.at || 0;
  const frame = el('iframe', { src: Films.address(f.id, from), allow: 'autoplay; encrypted-media; fullscreen', tabindex: '-1', title: f.en || f.fa });
  film = { f, frame, at: from, of: 0, playing: false, note: 'Loading' };
  const act = (key, label, fn) => btn('act', label, () => { fn(); filmBar(); }, { 'data-key': key });
  player.replaceChildren(frame, el('div', { class: 'bar glass' }, el('div', { class: 'who' }, el('h2', { dir: 'auto' }, f.fa || f.en), el('div', { class: 'now' })),
    el('div', { class: 'acts' }, act('play', 'Pause', filmToggle), act('back30', 'Back 30 s', () => filmJump(-30)), act('on30', 'Forward 30 s', () => filmJump(30)), filmSubButton(), btn('act', 'All films', back, { 'data-key': 'all' }))));
  player.hidden = false; player.classList.add('cinema'); stage.classList.add('watching');
  $('.act', player).focus({ preventScroll: true }); filmTime(); filmBar();
  film.limit = setTimeout(() => { if (film && !film.of) { film.note = 'This film didn’t start. Check the internet connection'; filmTime(); filmBar(true); } }, START_LIMIT);
}
// YouTube writes these subtitles itself: it listens to the Persian sound and translates the text.
const FILM_SUBS = { off: 'Off', en: 'English', fa: 'Persian' };
function filmSubButton() {
  return btn('act', `Subtitles: ${FILM_SUBS[prefs.filmSubs]}`, (e) => openMenu(e.currentTarget, PREFS.filmSubs[2], prefs.filmSubs, (k) => {
    setPref('filmSubs', k); filmSubs(); $('[data-key="filmSubs"]', player).textContent = `Subtitles: ${FILM_SUBS[k]}`; filmBar();
  }), { 'data-key': 'filmSubs', 'aria-haspopup': 'menu' });
}
function filmSubs() {
  const k = prefs.filmSubs;
  if (!film.captions) { if (k !== 'off') filmSay('loadModule', 'captions'); return; } // continues when YouTube reports that its subtitles are ready
  filmSay('setOption', 'captions', 'track', k === 'off' ? {} : { languageCode: 'fa', kind: 'asr', ...(k === 'en' ? { translationLanguage: { languageCode: 'en', languageName: 'English' } } : {}) });
}
function filmTime() {
  const line = $('.bar .now', player); if (!line) return;
  line.textContent = film.note || `${hms(film.at)} of ${hms(film.of)}`;
  $('[data-key="play"]', player).textContent = film.playing ? 'Pause' : 'Play';
}
function filmToggle() { filmSay(film.playing ? 'pauseVideo' : 'playVideo'); }
function filmJump(s) { film.at = Math.max(0, Math.min(film.of || Infinity, film.at + s)); filmSay('seekTo', film.at, true); filmTime(); }
function filmBar(stay) {
  const was = !player.classList.contains('withbar'); player.classList.add('withbar');
  if (was || !player.contains(document.activeElement)) $('.act', player).focus({ preventScroll: true });
  clearTimeout(film.bar);
  if (!stay) film.bar = setTimeout(() => { if (film?.playing && layer.hidden) { player.classList.remove('withbar'); document.activeElement?.blur(); } else if (film) filmBar(); }, barTime());
}
function filmSave() {
  if (!film?.of) return;
  const places = store.get('places', {});
  if (film.at > 60 && film.at < film.of - 240) places[film.f.id] = { at: Math.floor(film.at), of: Math.floor(film.of) }; else delete places[film.f.id];
  store.set('places', places);
}
function closeFilm() {
  const { f, limit, bar } = film; filmSave(); clearTimeout(limit); clearTimeout(bar); film = null;
  player.hidden = true; player.classList.remove('cinema', 'withbar'); player.replaceChildren(); stage.classList.remove('watching');
  const card = $(`[data-key="${CSS.escape(f.id)}"]`, view); card?.replaceWith(filmCard(f));
  const again = $(`[data-key="${CSS.escape(f.id)}"]`, view); again?.focus({ preventScroll: true }); if (again) reveal(again);
}
addEventListener('message', (e) => {
  if (!film || e.source !== film.frame.contentWindow) return;
  let d; try { d = JSON.parse(e.data); } catch { return; }
  if (d.event === 'onError') { film.note = [101, 150].includes(d.info) ? 'The owner doesn’t allow this film outside YouTube' : 'This film can’t be played now'; film.of ||= 1; filmTime(); filmBar(true); return; }
  const i = d.info; if (!i || typeof i !== 'object') return;
  if (i.namespaces?.includes('captions') && !film.captions) { film.captions = true; filmSubs(); }
  if (i.duration) film.of = i.duration;
  if (typeof i.playerState === 'number') { film.playing = i.playerState === 1 || i.playerState === 3; if (i.playerState === 1) { film.note = ''; if (!film.started) { film.started = true; filmSubs(); } } if (i.playerState === 0) { film.at = film.of; back(); return; } }
  if (typeof i.currentTime === 'number') { film.at = i.currentTime; if (Math.abs(film.at - (film.saved || 0)) > 20) { film.saved = film.at; filmSave(); } }
  filmTime();
});
addEventListener('blur', () => { if (film) setTimeout(() => { if (film && document.activeElement === film.frame) { film.frame.blur(); focus(); filmBar(); } }, 50); }); // keeps the remote's keys in the app
function filmKey(e) { // true when the film player used the key
  const shown = player.classList.contains('withbar');
  if (e.keyCode === 415) filmSay('playVideo'); else if (e.keyCode === 19) filmSay('pauseVideo');
  else if (e.keyCode === 413 || e.keyCode === 461 || e.key === 'Escape' || e.key === 'Backspace') { back(); return true; }
  else if (e.keyCode === 412) filmJump(-30); else if (e.keyCode === 417) filmJump(30); // rewind and fast forward
  else if (!shown && e.key === 'Enter') filmToggle();
  else if (!shown && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) filmJump(e.key === 'ArrowLeft' ? -10 : 10);
  else if (shown && (e.key === 'Enter' || KEYS[e.key])) { filmBar(); return false; }
  else if (!KEYS[e.key]) return false;
  filmBar(); return true;
}

document.addEventListener('visibilitychange', () => { // the TV gives its video decoder to the next app
  if (film && document.hidden) { filmSay('pauseVideo'); filmSave(); }
  if (!document.hidden) updateList();
  if (!now) return;
  if (document.hidden) { now.text?.stop(); clearTimeout(now.limit); now.video.pause(); now.video.removeAttribute('src'); now.video.load(); } else tune(now.c);
});
function back() {
  if (!layer.hidden) { const b = state.back; closeLayer(); (b?.isConnected ? b : $(`[data-key="${b?.dataset.key}"]`, now ? player : filterBar))?.focus({ preventScroll: true }); return; } // a filter button is new after each choice
  if (now) { closePlayer(); return; }
  if (film) { closeFilm(); return; }
  if (!tabs.contains(document.activeElement)) { $('[aria-current]', tabs).focus(); return; }
  if (state.tab !== 'live') { go('live'); $('[aria-current]', tabs).focus(); return; }
  askToClose();
}

// ---- Remote control ----------------------------------------------------
const scope = () => (!layer.hidden ? [layer] : !player.hidden ? [player] : [tabs, filterBar, view]);
function reveal(e) {
  if (!view.contains(e)) return;
  if (e.closest('.arc')) { view.scrollTop = 0; return; }
  const v = view.getBoundingClientRect(), r = e.getBoundingClientRect(), k = v.width / 1920;
  const top = (r.top - v.top) / k, bottom = (r.bottom - v.top) / k;
  if (bottom > 1020) view.scrollTop += bottom - 1000;
  else if (top < 230) { const to = view.scrollTop + top - 250; view.scrollTop = to < 120 ? 0 : to; } // keeps the group's name in view
}
function move(dir) {
  if (dir === 'down') more?.add();
  if (now && layer.hidden) {
    if (dir === 'up' || dir === 'down') { zap((dir === 'up') === (prefs.upKey === 'next') ? 1 : -1); return; }
    if (barAway()) { showBar(); return; }
    showBar();
  }
  const from = document.activeElement;
  const all = scope().flatMap((s) => $$('[data-f]', s)).filter((e) => e.getClientRects().length);
  if (!all.includes(from)) { all[0]?.focus({ preventScroll: true }); return; }
  if (from.dataset.sat && (dir === 'left' || dir === 'right')) {
    const i = SATS.findIndex((s) => s.id === from.dataset.sat) + (dir === 'right' ? 1 : -1);
    if (SATS[i]) $(`[data-sat="${SATS[i].id}"]`, view).focus({ preventScroll: true });
    return;
  }
  if (from.dataset.sat && dir === 'up' && filterBar.childElementCount) { all.find((e) => filterBar.contains(e)).focus({ preventScroll: true }); return; }
  const a = from.getBoundingClientRect(), columns = from.closest('.panels, .foot'); // in Settings, up and down stay in their column
  let best = null, score = Infinity;
  for (const e of all) {
    if (e === from) continue;
    if (e.dataset.sat && e.dataset.sat !== state.sat) continue; // enter the arc at the chosen satellite
    const b = e.getBoundingClientRect();
    const across = dir === 'left' || dir === 'right';
    const gap = dir === 'right' ? b.left - a.right : dir === 'left' ? a.left - b.right : dir === 'down' ? b.top - a.bottom : a.top - b.bottom;
    if (gap < -4) continue;
    const off = across ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
    if (across && off > 0) continue;
    const mid = across ? Math.abs(b.top + b.height / 2 - a.top - a.height / 2) : Math.abs(b.left + b.width / 2 - a.left - a.width / 2);
    const v = gap * 3 + off * 2 + mid * 0.4 + (columns && !across && off > 0 ? 1e4 : 0);
    if (v < score) { score = v; best = e; }
  }
  if (best && tabs.contains(best) && !tabs.contains(from)) best = $('[aria-current]', tabs);
  if (best) { best.focus({ preventScroll: true }); reveal(best); if (layer.contains(best)) best.scrollIntoView({ block: 'nearest' }); }
}
function page(step) { // the channel keys change the channel, or jump to the next group in a list
  if (now) { zap(step); return; }
  if (film) return;
  more?.all();
  const groups = $$('.group', view), i = groups.findIndex((g) => g.contains(document.activeElement));
  const next = $('.tile', groups[Math.max(0, i - step)] || view);
  if (layer.hidden && next) { next.focus({ preventScroll: true }); reveal(next); }
}
const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
document.addEventListener('keydown', (e) => {
  const typing = e.target.matches?.('input') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Backspace') && e.target.value;
  if (typing) return;
  if (film && layer.hidden && filmKey(e)) { e.preventDefault(); return; }
  if (KEYS[e.key]) { e.preventDefault(); move(KEYS[e.key]); }
  else if (e.key === 'Escape' || e.key === 'Backspace' || e.keyCode === 461) { e.preventDefault(); back(); } // 461 is Back on LG's remote
  else if (e.keyCode === 33 || e.keyCode === 34) { e.preventDefault(); page(e.keyCode === 33 ? 1 : -1); } // channel up and down
  else if (now && (e.keyCode === 415 || e.keyCode === 19)) { e.preventDefault(); if (e.keyCode === 19) now.video.pause(); else now.video.play(); showBar(); }
  else if (now && e.keyCode === 413) { e.preventDefault(); back(); }
  else if (now && e.key === 'Enter' && barAway()) { e.preventDefault(); showBar(); }
});
stage.addEventListener('mousemove', (e) => { // LG's pointer moves the focus too
  if (now && layer.hidden) showBar();
  if (film) filmBar();
  const f = e.target.closest('[data-f]');
  if (f && f !== document.activeElement && !f.dataset.sat && !document.activeElement.matches('input')) f.focus({ preventScroll: true });
});
view.addEventListener('wheel', (e) => { view.scrollTop += Math.sign(e.deltaY) * 200; }, { passive: true });
view.addEventListener('scroll', () => { stage.classList.toggle('scrolled', view.scrollTop > 4); stage.classList.toggle('deep', view.scrollTop > 180); }, { passive: true });
layer.addEventListener('click', (e) => { if (e.target === layer) back(); });

// ---- Start -------------------------------------------------------------
function fit() {
  const k = Math.min(innerWidth / 1920, innerHeight / 1080);
  stage.style.transform = `scale(${k}) translate(-50%, -50%)`;
}
function hour(d) { return d.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit', hour12: prefs.clock === '12' }); }
function when(t) { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? `Today, ${hour(d)}` : d.toLocaleDateString('en', { day: 'numeric', month: 'long' }); }
function tick() { $('#clock').textContent = prefs.clock === 'off' ? '' : hour(new Date()); }
const ICONS = {
  live: '<rect x="3" y="6" width="26" height="17" rx="4"/><path d="M11 28h10"/>',
  films: '<rect x="3" y="6" width="26" height="20" rx="4"/><path d="M13.5 11.8v8.4l6.8-4.2z" fill="currentColor"/>',
  mine: '<path d="M10 4h12a2.500 2.500 0 0 1 2.500 2.500V28L16 22l-8.500 6V6.500A2.500 2.500 0 0 1 10 4z"/>',
  search: '<circle cx="14" cy="14" r="9.500"/><path d="M21 21l7 7"/>',
  settings: '<path d="M4 10h24M4 22h24"/><circle cx="20.500" cy="10" r="4" fill="currentColor"/><circle cx="11.500" cy="22" r="4" fill="currentColor"/>',
};
for (const [k, label] of TABS) {
  const b = btn('', '', () => { go(k); $('.field', filterBar)?.focus(); }, { 'data-key': k, 'aria-label': label });
  b.innerHTML = (k === 'farsi' ? '<span class="letters" aria-hidden="true">Fa</span>' : `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`) + `<span class="label">${label}</span>`;
  tabs.append(b);
}
takeList(address() ? keptList()?.channels || [] : BUILT);
Object.keys(PREFS).forEach(applyPref);
Promise.all([document.fonts.load('650 31px "Instrument Sans"'), document.fonts.load('650 31px Vazirmatn', 'فا')]).then(() => { widths.clear(); if (state.tab === 'live' && $('.groups', view) && !now && !$('.groups', view).contains(document.activeElement)) refresh(); }, () => {}); // the names are measured again with the real letters
addEventListener('resize', fit); fit(); tick(); setInterval(tick, 10000);
go(PAGES[prefs.start] ? prefs.start : 'live'); ($(`[data-sat="${state.sat}"]`, view) || $('.begin .act', view) || $('[aria-current]', tabs)).focus({ preventScroll: true });
if (prefs.start === 'last' && byId.has(state.last)) openPlayer(byId.get(state.last));
updateList();
