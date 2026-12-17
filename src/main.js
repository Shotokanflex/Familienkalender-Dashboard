import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, setDoc, deleteDoc, updateDoc, onSnapshot, arrayUnion } from 'firebase/firestore';
import { parseMessage } from './parse.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const col = s => /^#[0-9a-f]{3,8}$/i.test(s || '') ? s : '#8a9a9d';
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WD = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const pad = n => String(n).padStart(2, '0');
const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const addD = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const num = (v, u) => (Math.round(v * 10) / 10).toLocaleString('de-DE') + (u ? ' ' + u : '');
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const monday = d => addD(d, -((d.getDay() + 6) % 7));
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } } };
let now = new Date(), TODAY = key(now);

const DEF_MEMBERS = [{ id: 'm1', name: 'Felix', color: '#2a9d8f' }, { id: 'm2', name: 'Lara', color: '#d6336c' }, { id: 'm3', name: 'Lion', color: '#3a7bd5' }, { id: 'all', name: 'Familie', color: '#e9a03b' }];
const me = () => ls.get('fk-me', 'm1');
const DEF_CATS = [{ id: 'familie', name: 'Familie', color: '#e76f51' }, { id: 'freizeit', name: 'Freizeit', color: '#2a9d8f' }, { id: 'sport', name: 'Sport', color: '#3a7bd5' }, { id: 'arzt', name: 'Arzt', color: '#d62839' }, { id: 'geb', name: 'Geburtstag', color: '#b45ad6' }, { id: 'arbeit', name: 'Arbeit', color: '#6c757d' }, { id: 'sonst', name: 'Sonstiges', color: '#a0826d' }];
const PAL = ['#2a9d8f', '#e76f51', '#3a7bd5', '#d62839', '#b45ad6', '#e9a03b', '#43aa8b', '#6c757d', '#d6336c'];
// Hintergründe, solange keine eigenen Bilder hochgeladen sind
const DEF_BG = ['linear-gradient(135deg,#0f5560,#2a9d8f 45%,#e9c46a)', 'linear-gradient(160deg,#1d3557,#457b9d 50%,#a8dadc)', 'linear-gradient(135deg,#6d3b47,#e76f51 50%,#f4a261)', 'linear-gradient(150deg,#22313f,#3a7bd5 55%,#b45ad6)'];

let contacts = [];
let members = DEF_MEMBERS, cats = DEF_CATS, events = [], privEv = [], todos = [], notes = [], goals = [], logs = [], bgs = [], bgInt = 300, place = null;
const conEv = () => contacts.filter(c => c.bd && c.bd.d && c.bd.m).map(c => ({ id: 'c_' + c.id, contact: c.id, title: 'Geburtstag ' + c.name, born: c.bd.y || 0, date: (c.bd.y || 1900) + '-' + String(c.bd.m).padStart(2, '0') + '-' + String(c.bd.d).padStart(2, '0'), rep: 'y', allDay: true, cat: 'geb', who: 'all' }));
const allEv = () => (route() === 'kueche' ? events : events.concat(privEv)).concat(conEv());
let hidden = new Set(ls.get('fk-hidden', [])), whoF = '', view = new Date(now.getFullYear(), now.getMonth(), 1), sel = TODAY, editId = null, gEdit = null, lGoal = null, lastDeleted = null;
let mode = 'none'; // none | local | cloud
let fs = null, auth = null, user = null, HID = null, unsubs = [];

/* ---------- Speicher: lokal oder Firebase ---------- */
const LOCAL = {
  load() { const o = ls.get('fk-data', {}); contacts = o.contacts || []; if (o.members) o.members = o.members.map(m => ({ ...m, name: { Freundin: 'Lara', Sohn: 'Lion', Alle: 'Familie' }[m.name] || m.name })); members = o.members || DEF_MEMBERS; cats = o.cats || DEF_CATS; events = o.events || []; bgs = o.bgs || []; bgInt = o.bgInt ?? 300; place = o.place || null; const g = ls.get('fk-goals', {}); goals = g.goals || []; logs = g.logs || []; privEv = g.privEv || []; todos = g.todos || []; notes = g.notes || []; },
  save() { ls.set('fk-data', { members, cats, events, bgs, bgInt, place, contacts }); ls.set('fk-goals', { goals, logs, privEv, todos, notes }); }
};
const P = {
  ev: id => `households/${HID}/events/${id}`, con: id => `households/${HID}/contacts/${id}`, set: () => `households/${HID}/settings/family`, bg: id => `households/${HID}/backgrounds/${id}`,
  goal: id => `users/${user.uid}/goals/${id}`, log: id => `users/${user.uid}/logs/${id}`, pev: id => `users/${user.uid}/events/${id}`, todo: id => `users/${user.uid}/todos/${id}`, note: id => `users/${user.uid}/notes/${id}`
};
function put(path, obj) {
  if (mode !== 'cloud') { LOCAL.save(); return; }
  setDoc(doc(fs, path), obj).catch(e => toast(e.code === 'resource-exhausted' ? 'Speicher voll oder Tageslimit erreicht.' : 'Speichern fehlgeschlagen: ' + (e.code || e.message)));
}
function rm(path) {
  if (mode !== 'cloud') { LOCAL.save(); return; }
  deleteDoc(doc(fs, path)).catch(e => toast('Löschen fehlgeschlagen: ' + (e.code || e.message)));
}
function upsert(arr, o) { const i = arr.findIndex(x => x.id === o.id); if (i >= 0) arr[i] = o; else arr.push(o); }

/* ---------- Feiertage (bundesweit) ---------- */
const hc = {};
function holidays(y) {
  if (hc[y]) return hc[y];
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  const E = new Date(y, mo - 1, da), r = {};
  r[y + '-01-01'] = 'Neujahr'; r[key(addD(E, -2))] = 'Karfreitag'; r[key(E)] = 'Ostersonntag'; r[key(addD(E, 1))] = 'Ostermontag'; r[y + '-05-01'] = 'Tag der Arbeit';
  r[key(addD(E, 39))] = 'Christi Himmelfahrt'; r[key(addD(E, 49))] = 'Pfingstsonntag'; r[key(addD(E, 50))] = 'Pfingstmontag'; r[y + '-10-03'] = 'Tag der Deutschen Einheit';
  r[y + '-12-24'] = 'Heiligabend'; r[y + '-12-25'] = '1. Weihnachtstag'; r[y + '-12-26'] = '2. Weihnachtstag'; r[y + '-12-31'] = 'Silvester';
  return hc[y] = r;
}
const hol = k => holidays(+k.slice(0, 4))[k];

/* ---------- Termine ---------- */
function occurs(ev, k) {
  if (ev.date === k) return true; if (!ev.rep || k < ev.date) return false;
  const a = parse(ev.date), b = parse(k);
  if (ev.rep === 'w' || ev.rep === '2w') return Math.round((b - a) / 864e5) % (ev.rep === 'w' ? 7 : 14) === 0;
  if (ev.rep === 'm') return a.getDate() === b.getDate();
  if (ev.rep === 'y') return a.getDate() === b.getDate() && a.getMonth() === b.getMonth();
  return false;
}
const mem = id => members.find(m => m.id === id) || { name: '', color: '#8a9a9d' };
const cat = id => cats.find(c => c.id === id) || cats.find(c => c.id === 'sonst') || { id: 'sonst', name: 'Sonstiges', color: '#a0826d' };
const catId = e => cats.some(c => c.id === e.cat) ? e.cat : 'sonst';
const visible = e => !hidden.has(catId(e)) && (!whoF || e.who === whoF || e.who === 'all');
const sortT = (a, b) => (a.allDay ? '' : a.start || '').localeCompare(b.allDay ? '' : b.start || '');
const allOn = k => allEv().filter(e => occurs(e, k)).sort(sortT);
const onDay = k => allOn(k).filter(visible);
const timeTxt = e => e.allDay ? 'ganztags' : (e.start || '') + (e.stop ? '–' + e.stop : '');
const meta = e => [cat(e.cat).name, mem(e.who).name].filter(Boolean).join(' · ');

function itemHtml(e, k, showDate) {
  const c = cat(e.cat), d = parse(k);
  return `<li><button class="item" data-id="${esc(e.id)}" style="--c:${col(c.color)}"><span class="t">${showDate ? pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' : esc(e.allDay ? 'Ganzt.' : e.start)}</span><span><b>${esc(e.title)}${e.born && +k.slice(0, 4) > e.born ? ' (' + (+k.slice(0, 4) - e.born) + ')' : ''}${e.priv ? '<span class="lock">· privat</span>' : ''}</b><span class="m">${esc(meta(e))}${showDate ? ' · ' + esc(timeTxt(e)) : e.stop && !e.allDay ? ' · bis ' + esc(e.stop) : ''}${e.note ? ' · ' + esc(e.note.slice(0, 120)) : ''}</span></span></button></li>`;
}

/* ---------- Kopfzeile ---------- */
function renderFilters() {
  const v = route();
  $('filters').innerHTML = (v === 'kalender' ? cats.map(c => `<button class="chip" data-cf="${esc(c.id)}" aria-pressed="${!hidden.has(c.id)}" style="--c:${col(c.color)}"><i></i>${esc(c.name)}</button>`).join('') +
    `<span class="seg" role="group" aria-label="Wessen Kalender">${[{ id: '', name: 'Alle', color: '#e9a03b' }].concat(members.filter(m => m.id !== 'all')).map(m => `<button data-wf="${esc(m.id)}" aria-pressed="${whoF === m.id}" style="--c:${col(m.color)}"><i></i>${esc(m.name)}</button>`).join('')}</span>` : '') +
    `<button class="chip" id="openS" style="border-style:dashed">Einstellungen</button><span class="status">${mode === 'cloud' ? (navigator.onLine ? 'Synchronisiert' : 'Offline, wird später übertragen') : 'Nur auf diesem Gerät'}</span>`;
}

/* ---------- Monatsansicht ---------- */
function renderCal() {
  $('mon').textContent = MON[view.getMonth()] + ' ' + view.getFullYear();
  const start = monday(new Date(view.getFullYear(), view.getMonth(), 1));
  let h = '';
  for (let i = 0; i < 42; i++) {
    const d = addD(start, i), k = key(d); if (i === 35 && d.getMonth() !== view.getMonth()) break;
    const evs = onDay(k), hn = hol(k), out = d.getMonth() !== view.getMonth();
    h += `<button class="day${out ? ' out' : ''}${k === TODAY ? ' today' : ''}${k === sel ? ' sel' : ''}${hn ? ' hol' : ''}" data-k="${k}" aria-label="${d.getDate()}. ${MON[d.getMonth()]}${evs.length ? ', ' + evs.length + ' Termine' : ''}"><span class="n">${d.getDate()}</span>${hn ? `<span class="h">${esc(hn)}</span>` : ''}${evs.slice(0, 3).map(e => `<span class="ev" style="--c:${col(cat(e.cat).color)}">${!whoF && e.who && e.who !== 'all' ? `<span class="who">${esc((mem(e.who).name || '')[0] || '')}</span> ` : ''}${e.allDay ? '' : esc(e.start) + ' '}${esc(e.title)}</span>`).join('')}${evs.length > 3 ? `<span class="more">+${evs.length - 3} weitere</span>` : ''}<span class="dots">${evs.slice(0, 4).map(e => `<i style="--c:${col(cat(e.cat).color)}"></i>`).join('')}</span></button>`;
  }
  $('grid').innerHTML = h;
  const d = parse(sel);
  $('dayT').textContent = sel === TODAY ? 'Heute' : WD[d.getDay()] + ', ' + d.getDate() + '. ' + MON[d.getMonth()];
  $('dayS').textContent = (sel === TODAY ? WD[d.getDay()] + ', ' + d.getDate() + '. ' + MON[d.getMonth()] + ' ' : '') + d.getFullYear() + (hol(sel) ? ' · ' + hol(sel) : '');
  const evs = onDay(sel);
  $('dayL').innerHTML = evs.length ? evs.map(e => itemHtml(e, sel, false)).join('') : `<li class="empty">Nichts eingetragen. <button data-addon="${sel}">Termin hinzufügen</button></li>`;
  const q = $('q').value.trim().toLowerCase(), up = [];
  for (let i = 0; i < (q ? 366 : 60) && up.length < 12; i++) { const k = key(addD(now, i)); for (const e of onDay(k)) if (!q || (e.title + ' ' + (e.note || '') + ' ' + meta(e)).toLowerCase().includes(q)) up.push([e, k]); }
  $('upL').innerHTML = up.length ? up.slice(0, 12).map(([e, k]) => itemHtml(e, k, true)).join('') : `<li class="empty">${q ? 'Kein Treffer im nächsten Jahr.' : 'In den nächsten 60 Tagen steht nichts an.'}</li>`;
}

/* ---------- Übersicht ---------- */
function renderDash() {
  $('dNum').textContent = now.getDate(); $('dWd').textContent = WD[now.getDay()];
  $('dMo').textContent = MON[now.getMonth()] + ' ' + now.getFullYear() + (hol(TODAY) ? ' · ' + hol(TODAY) : '');
  tickClock();
  const t = allOn(TODAY);
  $('dToday').innerHTML = t.length ? t.map(e => itemHtml(e, TODAY, false)).join('') : `<li class="empty">Heute ist nichts eingetragen. <button data-addon="${TODAY}">Termin hinzufügen</button></li>`;
  let w = '';
  for (let i = 1; i <= 7; i++) {
    const d = addD(now, i), k = key(d), evs = allOn(k), hn = hol(k);
    w += `<button class="wrow" data-k="${k}"><span class="d">${WD[d.getDay()].slice(0, 2)} ${d.getDate()}.<span>${i === 1 ? 'morgen' : MON[d.getMonth()].slice(0, 3)}</span></span><span class="es">${hn ? `<span class="pill" style="--c:var(--hol)"><i></i>${esc(hn)}</span>` : ''}${evs.map(e => `<span class="pill" style="--c:${col(cat(e.cat).color)}"><i></i>${e.allDay ? '' : esc(e.start) + ' '}${esc(e.title)}</span>`).join('')}${!evs.length && !hn ? '<span class="no">frei</span>' : ''}</span></button>`;
  }
  $('dWeek').innerHTML = w;
  const cnt = {}, y = now.getFullYear(), m = now.getMonth(), dim = new Date(y, m + 1, 0).getDate();
  for (let i = 1; i <= dim; i++) for (const e of allOn(key(new Date(y, m, i)))) { const c = catId(e); cnt[c] = (cnt[c] || 0) + 1; }
  const max = Math.max(1, ...Object.values(cnt)), rows = cats.filter(c => cnt[c.id]);
  $('dCats').innerHTML = rows.length ? rows.sort((a, b) => cnt[b.id] - cnt[a.id]).map(c => `<div class="brow" style="--c:${col(c.color)}"><span>${esc(c.name)}</span><span><span class="b" style="width:${cnt[c.id] / max * 100}%"></span></span><span>${cnt[c.id]}</span></div>`).join('') : `<p class="empty">Im ${MON[m]} sind noch keine Termine eingetragen.</p>`;
  const bd = [];
  for (let i = 0; i < 366 && bd.length < 5; i++) { const k = key(addD(now, i)); for (const e of allEv()) if (catId(e) === 'geb' && occurs(e, k)) bd.push([e, i, k]); }
  $('dBday').innerHTML = bd.length ? bd.slice(0, 5).map(([e, i, k]) => { const d = parse(k); return `<div class="bday"><span><b>${esc(e.title)}${e.born ? ' (wird ' + (d.getFullYear() - e.born) + ')' : ''}</b><br><span class="note">${d.getDate()}. ${MON[d.getMonth()]}</span></span><span>${i === 0 ? 'heute' : i === 1 ? 'morgen' : 'in ' + i + ' Tagen'}</span></div>`; }).join('') : `<p class="empty">Noch keine Geburtstage. Lege einen Termin mit Kategorie „Geburtstag“ und „Jedes Jahr“ an.</p>`;
  renderGoals();
  renderWx();
}
function tickClock() { const d = new Date(); $('dClock').textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()); }

/* ---------- Ziele ---------- */
function weekCount(g, off) {
  const s = addD(monday(now), off * 7); let n = 0;
  for (let i = 0; i < 7; i++) { const k = key(addD(s, i)); for (const e of allEv()) if (occurs(e, k) && catId(e) === g.cat && (!g.who || e.who === g.who || e.who === 'all')) n++; }
  return n;
}
function kw(d) { const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3 - ((d.getDay() + 6) % 7)); const w1 = new Date(t.getFullYear(), 0, 4); return 1 + Math.round(((t - w1) / 864e5 - 3 + ((w1.getDay() + 6) % 7)) / 7); }
const glogs = g => logs.filter(l => l.goal === g.id).sort((a, b) => a.date.localeCompare(b.date));
function renderGoals(tid = 'dGoals') {
  if (!goals.length) { $(tid).innerHTML = `<div class="goal"><b>Noch keine Ziele</b><p class="note" style="margin:6px 0 10px">Zum Beispiel „Training 3× pro Woche“ (zählt deine Sport-Termine) oder „Gewicht von 92 auf 85 kg“ mit Verlauf.</p><div class="ga"><button class="pri" data-newgoal="1">Erstes Ziel anlegen</button></div></div>`; return; }
  $(tid).innerHTML = goals.map(g => {
    if (g.kind === 'freq') {
      const c = cat(g.cat), n = weekCount(g, 0), p = Math.min(1, n / g.per), past = [-3, -2, -1, 0].map(o => [o, weekCount(g, o)]), mx = Math.max(g.per, ...past.map(x => x[1]));
      return `<div class="goal" style="--c:${col(c.color)}"><div class="gh"><b>${esc(g.name)}</b><button data-gedit="${esc(g.id)}">Bearbeiten</button></div>
      <div class="gv">${n} von ${g.per} <small>diese Woche${n >= g.per ? ' · geschafft' : ''}</small></div><div class="track"><i style="width:${p * 100}%"></i></div>
      <div class="mini">${past.map(([o, v]) => `<div class="${v >= g.per ? 'ok' : ''}"><i style="height:${v / mx * 40}px"></i>${o === 0 ? 'jetzt' : 'KW ' + kw(addD(monday(now), o * 7))}</div>`).join('')}</div>
      <p class="note" style="margin:6px 0 0">Zählt Termine der Kategorie ${esc(c.name)}${g.who ? ' für ' + esc(mem(g.who).name) : ''}.</p></div>`;
    }
    const L = glogs(g), cur = L.length ? L[L.length - 1].value : g.start, span = g.start - g.target, p = span ? Math.max(0, Math.min(1, (g.start - cur) / span)) : 0, left = cur - g.target;
    const done = Math.abs(left) < 0.05 || Math.sign(left) !== Math.sign(span);
    return `<div class="goal" style="--c:var(--acc)"><div class="gh"><b>${esc(g.name)}</b><button data-gedit="${esc(g.id)}">Bearbeiten</button></div>
    <div class="gv">${num(cur, esc(g.unit))} <small>${done ? 'Ziel erreicht' : 'noch ' + num(Math.abs(left), esc(g.unit)) + ' bis ' + num(g.target, esc(g.unit))}${g.until ? ' · bis ' + parse(g.until).toLocaleDateString('de-DE') : ''}</small></div>
    <div class="track"><i style="width:${p * 100}%"></i></div>
    ${L.length > 1 ? `<svg data-chart="${esc(g.id)}" role="img" aria-label="Verlauf ${esc(g.name)}"></svg>` : `<p class="note" style="margin:4px 0">Trage Werte ein, dann erscheint hier der Verlauf.</p>`}
    <div class="ga"><button class="pri" data-glog="${esc(g.id)}">+ Wert eintragen</button></div></div>`;
  }).join('');
  drawCharts();
}
function drawCharts() {
  for (const svg of document.querySelectorAll('svg[data-chart]')) {
    const g = goals.find(x => x.id === svg.dataset.chart); if (!g) continue;
    const L = glogs(g), W = svg.clientWidth || 300, H = 120, pl = 38, pr = 10, pt = 10, pb = 22;
    const xs = L.map(l => parse(l.date).getTime()), vs = L.map(l => l.value).concat([g.target]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), v0 = Math.min(...vs), v1 = Math.max(...vs), vr = (v1 - v0) || 1;
    const X = t => pl + (x1 === x0 ? 0.5 : (t - x0) / (x1 - x0)) * (W - pl - pr), Y = v => pt + (1 - (v - v0) / vr) * (H - pt - pb);
    const pts = L.map(l => X(parse(l.date).getTime()).toFixed(1) + ',' + Y(l.value).toFixed(1)).join(' ');
    const f = t => { const d = new Date(t); return d.getDate() + '.' + (d.getMonth() + 1) + '.'; };
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = `<line x1="${pl}" x2="${W - pr}" y1="${Y(g.target)}" y2="${Y(g.target)}" stroke="#ffc845" stroke-width="2" stroke-dasharray="5 4"/><text x="${pl - 5}" y="${Y(g.target) + 4}" text-anchor="end" font-size="12" fill="currentColor">${num(g.target)}</text>${v1 === g.target ? '' : `<text x="${pl - 5}" y="${Y(v1) + 4}" text-anchor="end" font-size="12" fill="currentColor">${num(v1)}</text>`}<polyline points="${pts}" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>${L.map(l => `<circle cx="${X(parse(l.date).getTime())}" cy="${Y(l.value)}" r="3.5" fill="#fff"/>`).join('')}<text x="${pl}" y="${H - 4}" font-size="12" fill="currentColor">${f(x0)}</text><text x="${W - pr}" y="${H - 4}" font-size="12" fill="currentColor" text-anchor="end">${f(x1)}</text>`;
  }
}
const chartRO = new ResizeObserver(() => drawCharts()); chartRO.observe($('dGoals')); chartRO.observe($('meGoals'));

/* ---------- Hintergründe ---------- */
let bgIdx = Math.floor(Math.random() * 1000), bgLayer = 0, bgTimer = null, bgShown = '';
function bgList() { return bgs.length ? bgs.map(b => `url("${b.data}")`) : DEF_BG; }
function showBg(force) {
  const list = bgList(); const v = list[bgIdx % list.length];
  if (v === bgShown && !force) return; bgShown = v;
  const layers = $('bg').children; bgLayer = 1 - bgLayer;
  layers[bgLayer].style.backgroundImage = v; layers[bgLayer].classList.add('on'); layers[1 - bgLayer].classList.remove('on');
}
function startBg() {
  clearInterval(bgTimer); showBg();
  if (bgInt > 0) bgTimer = setInterval(() => { if (!document.hidden) { bgIdx++; showBg(); } }, bgInt * 1000);
}
function compress(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const s = Math.min(1, 1920 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      let q = 0.8, out = c.toDataURL('image/jpeg', q);
      while (out.length > 700000 && q > 0.35) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      if (out.length > 900000) { const c2 = document.createElement('canvas'); c2.width = c.width / 2; c2.height = c.height / 2; c2.getContext('2d').drawImage(c, 0, 0, c2.width, c2.height); out = c2.toDataURL('image/jpeg', 0.7); }
      res(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Bild konnte nicht gelesen werden')); };
    img.src = url;
  });
}

/* ---------- Routing und Küchen-Modus ---------- */
const kioskDev = () => ls.get('fk-kiosk', false);
const route = () => ({ '#kalender': 'kalender', '#kueche': 'kueche', '#persoenlich': 'persoenlich', '#kontakte': 'kontakte' })[location.hash] || 'uebersicht';
function render() {
  const v = route();
  document.body.classList.add('photo');
  document.body.classList.toggle('kiosk', v === 'kueche');
  $('vDash').hidden = v !== 'uebersicht' && v !== 'kueche'; $('vCal').hidden = v !== 'kalender'; $('vMe').hidden = v !== 'persoenlich'; $('vCon').hidden = v !== 'kontakte';
  $('htitle').textContent = { kalender: 'Kalender', persoenlich: 'Persönlich', kontakte: 'Kontakte' }[v] || 'Übersicht';
  const tab = { kalender: 'tCal', persoenlich: 'tMe', kontakte: 'tCon' }[v] || 'tDash';
  for (const t of ['tDash', 'tCal', 'tMe', 'tCon']) if (t === tab) $(t).setAttribute('aria-current', 'page'); else $(t).removeAttribute('aria-current');
  renderFilters();
  if (v === 'kalender') renderCal(); else if (v === 'persoenlich') renderMe(); else if (v === 'kontakte') renderCon(); else renderDash();
}
addEventListener('hashchange', () => { render(); idle(); });
let wakeLock = null;
async function keepAwake() { try { if (route() === 'kueche' && 'wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { } }
let idleT = null;
function idle() {
  $('dim').classList.remove('on'); clearTimeout(idleT);
  if (!kioskDev()) return;
  keepAwake();
  idleT = setTimeout(() => {
    if (document.querySelector('dialog[open]')) { idle(); return; }
    if (route() !== 'kueche') { location.hash = 'kueche'; idle(); return; } // nach dem Bedienen zurück zum Dashboard
    const d = +ls.get('fk-dim', 300); if (d) idleT = setTimeout(() => $('dim').classList.add('on'), d * 1000);
  }, 120000);
}
['pointerdown', 'keydown'].forEach(t => addEventListener(t, idle, { passive: true }));
$('dim').addEventListener('pointerdown', e => { e.preventDefault(); idle(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { wakeLock = null; keepAwake(); } });
setInterval(() => { tickClock(); const n = new Date(); if (key(n) !== TODAY) { const wasSel = sel === TODAY; now = n; TODAY = key(n); if (wasSel) sel = TODAY; render(); } else now = n; }, 20000);

/* ---------- Bearbeiten ---------- */
function saveEvent(e) {
  const [mine, other] = e.priv ? [privEv, events] : [events, privEv];
  const wasOther = other.some(x => x.id === e.id);
  if (wasOther) { other.splice(other.findIndex(x => x.id === e.id), 1); if (mode === 'cloud') rm(e.priv ? P.ev(e.id) : P.pev(e.id)); }
  upsert(mine, e); render(); put(mode === 'cloud' ? (e.priv ? P.pev(e.id) : P.ev(e.id)) : '', e);
}
function delEvent(id) { const e = allEv().find(x => x.id === id) || privEv.find(x => x.id === id); if (!e) return; events = events.filter(x => x.id !== id); privEv = privEv.filter(x => x.id !== id); lastDeleted = e; render(); toast('„' + e.title + '“ gelöscht', true); rm(mode === 'cloud' ? (e.priv ? P.pev(id) : P.ev(id)) : ''); }
let tt; function toast(msg, undo) { $('tMsg').textContent = msg; $('tUndo').hidden = !undo; $('toast').style.display = 'flex'; clearTimeout(tt); tt = setTimeout(() => $('toast').style.display = 'none', 6000); }
const opts = (arr, v, blank) => (blank ? `<option value="">${blank}</option>` : '') + arr.map(x => `<option value="${esc(x.id)}"${x.id === v ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
function openForm(ev, date, isNew) {
  editId = ev && !isNew ? ev.id : null; $('fT').textContent = editId ? 'Termin bearbeiten' : 'Neuer Termin'; $('fDel').hidden = !editId;
  $('fCat').innerHTML = opts(cats, ev?.cat || 'sonst'); $('fWho').innerHTML = opts(members, ev?.who || (whoF && route() === 'kalender' ? whoF : me()));
  $('fTitle').value = ev?.title || ''; $('fDate').value = ev?.date || date || sel; $('fAll').checked = !!ev?.allDay;
  $('fStart').value = ev?.start || '09:00'; $('fStop').value = ev?.stop || '10:00'; $('fRep').value = ev?.rep || ''; $('fNote').value = ev?.note || ''; $('fPriv').checked = !!ev?.priv;
  $('fTimes').hidden = $('fAll').checked; $('dlg').showModal(); if (!ev) $('fTitle').focus();
}
$('f').onsubmit = e => {
  e.preventDefault(); const old = events.concat(privEv).find(x => x.id === editId);
  const ev = { id: editId || uid('e'), title: $('fTitle').value.trim(), date: $('fDate').value, cat: $('fCat').value, who: $('fWho').value, allDay: $('fAll').checked, start: $('fAll').checked ? '' : $('fStart').value, stop: $('fAll').checked ? '' : $('fStop').value, rep: $('fRep').value, note: $('fNote').value.trim(), priv: $('fPriv').checked, created: old?.created || new Date().toISOString(), updated: new Date().toISOString(), by: user?.uid || '' };
  if (!ev.title || !ev.date) return;
  $('dlg').close(); sel = ev.date; const d = parse(ev.date); view = new Date(d.getFullYear(), d.getMonth(), 1); saveEvent(ev);
  if (pendingFound) { pendingFound.saved = true; pendingFound = null; renderFound(); $('pdlg').showModal(); }
};
$('fAll').onchange = () => { $('fTimes').hidden = $('fAll').checked; };
$('fDel').onclick = () => { $('dlg').close(); delEvent(editId); };
$('tUndo').onclick = () => { if (lastDeleted) { saveEvent(lastDeleted); lastDeleted = null; } $('toast').style.display = 'none'; };

/* ---------- Aus Nachricht ---------- */
let found = [], pendingFound = null;
function renderFound() {
  $('pFound').innerHTML = found.map((x, i) => { const d = parse(x.date); return `<div class="fitem" style="--c:${col(cat(x.cat).color)}"><span><b>${esc(x.title)}</b><br><span class="m">${WD[d.getDay()].slice(0, 2)}, ${d.getDate()}. ${MON[d.getMonth()]} ${d.getFullYear()} · ${esc(timeTxt(x))} · ${esc(cat(x.cat).name)}${x.rep ? ' · wiederholt' : ''}${x.saved ? ' · gespeichert' : ''}</span></span>${x.saved ? '' : `<button type="button" data-fi="${i}">Prüfen</button>`}</div>`; }).join('');
  $('pAllW').hidden = !found.some(x => !x.saved);
}
function runParse() {
  const txt = $('pText').value.trim(); if (!txt) return;
  found = parseMessage(txt, new Date()).map(x => ({ ...x, cat: cats.some(c => c.id === x.cat) ? x.cat : 'sonst', who: me() }));
  $('pMsg').textContent = found.length ? (found.length === 1 ? '1 Termin gefunden. Prüfe ihn kurz und speichere.' : found.length + ' Termine gefunden. Prüfe sie kurz.') : 'Kein Datum erkannt. Lege den Termin bitte von Hand an.';
  renderFound();
}
$('pf').onsubmit = e => { e.preventDefault(); runParse(); };
$('pAll').onclick = () => { for (const x of found) if (!x.saved) { const { saved, ...ev } = x; ev.id = uid('e'); ev.created = ev.updated = new Date().toISOString(); ev.by = user?.uid || ''; x.saved = true; saveEvent(ev); } renderFound(); toast('Termine gespeichert'); };
function openPaste(text) { $('pText').value = text || ''; $('pMsg').textContent = ''; found = []; renderFound(); $('pdlg').showModal(); if (text) runParse(); else $('pText').focus(); }

/* ---------- Einstellungen ---------- */
let dCats = [], dMem = [];
function rowsHtml(arr, list) { return arr.map((m, i) => `<div class="mem"><input type="color" value="${col(m.color)}" data-l="${list}" data-i="${i}" data-f="color" aria-label="Farbe"><input value="${esc(m.name)}" data-l="${list}" data-i="${i}" data-f="name" maxlength="30" aria-label="Name"><button type="button" data-rml="${list}" data-rm="${i}" aria-label="Entfernen">✕</button></div>`).join(''); }
function renderS() {
  $('slCat').innerHTML = rowsHtml(dCats, 'cats'); $('slMem').innerHTML = rowsHtml(dMem, 'members');
  $('bgList').innerHTML = bgs.length ? bgs.map(b => `<div style="background-image:url('${b.data}')"><button type="button" data-bgdel="${esc(b.id)}" aria-label="Bild entfernen">✕</button></div>`).join('') : '<p class="note" style="margin:0;grid-column:1/-1">Noch keine eigenen Bilder: es laufen Farbverläufe.</p>';
  $('bgInt').value = String(bgInt); $('meSel').innerHTML = opts(members.filter(m => m.id !== 'all'), me()); $('wxRes').innerHTML = ''; $('wxQ').value = ''; $('wxCur').textContent = place ? 'Aktuell: ' + place.name : 'Noch kein Ort gewählt.'; $('kioskChk').checked = kioskDev(); $('dimAfter').value = String(ls.get('fk-dim', 300));
  const link = location.origin + location.pathname + '?join=' + HID;
  $('acct').innerHTML = mode === 'cloud'
    ? `<b>Familie und Konto</b><p style="margin:0">Einladungscode für deine Freundin und deinen Sohn:</p><div><span class="code">${esc(HID)}</span></div>
       <div class="acts" style="justify-content:flex-start"><button type="button" id="shareInv">Einladung senden</button><button type="button" id="logout">Abmelden</button></div>
       <p class="note" style="margin:0">Angemeldet als ${esc(user?.email)}. Wer den Code hat, kann nach der Registrierung beitreten.</p>`
    : `<b>Konto</b><p class="note" style="margin:0">Du nutzt die App ohne Konto. Die Termine liegen nur auf diesem Gerät.</p><div class="acts" style="justify-content:flex-start"><button type="button" id="toLogin">Anmelden oder registrieren</button></div>`;
  const si = $('shareInv'); if (si) si.onclick = async () => { const text = 'Tritt unserem Familienkalender bei: ' + link + ' (Code ' + HID + ')'; try { if (navigator.share) await navigator.share({ title: 'Familienkalender', text }); else { await navigator.clipboard.writeText(text); toast('Einladung kopiert'); } } catch (e) { } };
  const lo = $('logout'); if (lo) lo.onclick = async () => { $('sdlg').close(); await signOut(auth); };
  const tl = $('toLogin'); if (tl) tl.onclick = () => { $('sdlg').close(); ls.set('fk-demo', false); showAuth(); };
}
$('sdlg').addEventListener('input', e => { const t = e.target; if (t.dataset.l) (t.dataset.l === 'cats' ? dCats : dMem)[+t.dataset.i][t.dataset.f] = t.value; });
$('sf').onsubmit = e => {
  e.preventDefault();
  const fx = a => a.filter(m => m.name.trim()).map(m => ({ id: m.id, name: m.name.trim(), color: col(m.color) }));
  const c = fx(dCats), m = fx(dMem); if (!c.length || !m.length) { toast('Mindestens eine Kategorie und eine Person.'); return; }
  cats = c; members = m; bgInt = +$('bgInt').value;
  if ($('meSel').value && $('meSel').value !== me()) { ls.set('fk-me', $('meSel').value); if (mode === 'cloud') updateDoc(doc(fs, 'users', user.uid), { person: $('meSel').value }).catch(() => { }); }
  ls.set('fk-kiosk', $('kioskChk').checked); ls.set('fk-dim', +$('dimAfter').value);
  $('sdlg').close(); render(); startBg(); idle();
  if (mode === 'cloud') put(P.set(), { members, cats, bgInt, place }); else LOCAL.save();
  loadWx(true);
  if ($('kioskChk').checked && route() !== 'kueche') location.hash = 'kueche';
};
$('bgFile').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
  $('bgMsg').textContent = 'Bilder werden verkleinert …';
  for (const f of files) {
    try { const data = await compress(f); const b = { id: uid('b'), data, created: new Date().toISOString() }; bgs.push(b); if (mode === 'cloud') put(P.bg(b.id), b); else LOCAL.save(); }
    catch (err) { toast(f.name + ': ' + err.message); }
  }
  $('bgMsg').textContent = files.length + (files.length === 1 ? ' Bild hinzugefügt.' : ' Bilder hinzugefügt.');
  bgIdx = bgs.length - 1; showBg(true); renderS();
};

/* ---------- Ziele bearbeiten ---------- */
function openGoal(g) {
  gEdit = g ? g.id : null; $('gT').textContent = g ? 'Ziel bearbeiten' : 'Neues Ziel'; $('gDel').hidden = !g;
  $('gCat').innerHTML = opts(cats, g?.cat || 'sport'); $('gWho').innerHTML = opts(members.filter(m => m.id !== 'all'), g?.who ?? me(), 'Alle');
  $('gKind').value = g?.kind || 'freq'; $('gName').value = g?.name || ''; $('gPer').value = g?.per || 3; $('gUnit').value = g?.unit || 'kg';
  $('gStart').value = g?.start ?? ''; $('gTarget').value = g?.target ?? ''; $('gUntil').value = g?.until || '';
  kindUI(); $('gdlg').showModal();
}
function kindUI() { const v = $('gKind').value === 'value'; $('gFreq').hidden = v; $('gVal').hidden = !v; $('gName').placeholder = v ? 'z. B. Gewicht' : 'z. B. Training'; }
$('gKind').onchange = kindUI;
$('gf').onsubmit = e => {
  e.preventDefault(); const k = $('gKind').value;
  const g = { id: gEdit || uid('g'), kind: k, name: $('gName').value.trim(), created: goals.find(x => x.id === gEdit)?.created || new Date().toISOString() };
  if (k === 'freq') { g.cat = $('gCat').value; g.per = Math.max(1, +$('gPer').value || 1); g.who = $('gWho').value; }
  else { g.unit = $('gUnit').value.trim(); g.start = parseFloat($('gStart').value); g.target = parseFloat($('gTarget').value); g.until = $('gUntil').value; if (isNaN(g.start) || isNaN(g.target)) { toast('Bitte Start- und Zielwert eintragen.'); return; } }
  if (!g.name) return;
  $('gdlg').close(); upsert(goals, g); render(); put(mode === 'cloud' ? P.goal(g.id) : '', g);
};
$('gDel').onclick = () => {
  const id = gEdit; goals = goals.filter(g => g.id !== id); const gone = logs.filter(l => l.goal === id); logs = logs.filter(l => l.goal !== id);
  $('gdlg').close(); render(); if (mode === 'cloud') { rm(P.goal(id)); gone.forEach(l => rm(P.log(l.id))); } else LOCAL.save();
};
function openLog(g) { lGoal = g.id; $('lT').textContent = g.name + ' eintragen'; $('lLab').textContent = 'Wert in ' + (g.unit || ''); $('lDate').value = TODAY; $('lVal').value = ''; renderLog(); $('ldlg').showModal(); $('lVal').focus(); }
function renderLog() { const g = goals.find(x => x.id === lGoal); if (!g) return; const L = glogs(g).slice(-12).reverse(); $('lList').innerHTML = L.map(l => `<div><span>${parse(l.date).toLocaleDateString('de-DE')}</span><b>${num(l.value, esc(g.unit))}</b><button type="button" data-ldel="${esc(l.id)}" aria-label="Eintrag löschen">✕</button></div>`).join(''); }
$('lf').onsubmit = e => {
  e.preventDefault(); const v = parseFloat(String($('lVal').value).replace(',', '.')); if (isNaN(v) || !$('lDate').value) return;
  const l = { id: uid('l'), goal: lGoal, date: $('lDate').value, value: v, created: new Date().toISOString() };
  logs.push(l); $('lVal').value = ''; renderLog(); render(); put(mode === 'cloud' ? P.log(l.id) : '', l); toast('Eingetragen');
};

/* ---------- Persönlich ---------- */
function renderMe() {
  const up = [];
  const mine = e => e.priv || e.who === me() || e.who === 'all';
  for (let i = 0; i < 120 && up.length < 15; i++) { const k = key(addD(now, i)); for (const e of allOn(k)) if (mine(e)) up.push([e, k]); }
  $('meEvT').firstChild.textContent = 'Kalender von ' + (mem(me()).name || 'mir') + ' ';
  $('meEv').innerHTML = up.length ? up.map(([e, k]) => itemHtml(e, k, true)).join('') : '<li class="empty">In den nächsten Monaten steht für dich nichts an.</li>';
  const ts = [...todos].sort((a, b) => (a.done - b.done) || (a.created || '').localeCompare(b.created || ''));
  $('meTodo').innerHTML = ts.length ? ts.map(t => `<li class="${t.done ? 'done' : ''}"><button class="ck" data-tdck="${esc(t.id)}" aria-label="${t.done ? 'Wieder öffnen' : 'Erledigt'}">${t.done ? '✓' : ''}</button><span>${esc(t.text)}</span><button data-tddel="${esc(t.id)}" aria-label="Aufgabe löschen">✕</button></li>`).join('') : '<li class="empty" style="display:block">Keine offenen Aufgaben.</li>';
  const ns = [...notes].sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  $('meNotes').innerHTML = ns.length ? ns.map(n => `<button data-note="${esc(n.id)}"><b>${esc(n.title || 'Ohne Titel')}</b><span>${esc(n.text)}</span></button>`).join('') : '<p class="empty" style="grid-column:1/-1">Noch keine Notizen.</p>';
  renderGoals('meGoals');
}
$('meCal').onclick = () => { whoF = me(); location.hash = 'kalender'; };
$('tdF').onsubmit = e => { e.preventDefault(); const text = $('tdIn').value.trim(); if (!text) return; const t = { id: uid('t'), text, done: false, created: new Date().toISOString() }; todos.push(t); $('tdIn').value = ''; renderMe(); put(mode === 'cloud' ? P.todo(t.id) : '', t); };
let nEdit = null;
function openNote(n) { nEdit = n?.id || null; $('nTitle').value = n?.title || ''; $('nText').value = n?.text || ''; $('nDel').hidden = !n; $('ndlg').showModal(); (n ? $('nText') : $('nTitle')).focus(); }
$('addNote').onclick = () => openNote(null);
$('nf').onsubmit = e => { e.preventDefault(); const n = { id: nEdit || uid('n'), title: $('nTitle').value.trim(), text: $('nText').value, updated: new Date().toISOString() }; if (!n.title && !n.text.trim()) { $('ndlg').close(); return; } upsert(notes, n); $('ndlg').close(); renderMe(); put(mode === 'cloud' ? P.note(n.id) : '', n); };
$('nDel').onclick = () => { const id = nEdit; notes = notes.filter(n => n.id !== id); $('ndlg').close(); renderMe(); rm(mode === 'cloud' ? P.note(id) : ''); };

/* ---------- Kontakte ---------- */
const MONS = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
function nextBday(c) { if (!c.bd?.d || !c.bd?.m) return null; let d = new Date(now.getFullYear(), c.bd.m - 1, c.bd.d); if (key(d) < TODAY) d = new Date(now.getFullYear() + 1, c.bd.m - 1, c.bd.d); return d; }
function renderCon() {
  const q = $('cq').value.trim().toLowerCase();
  const list = contacts.filter(c => !q || [c.name, c.tel, c.mail, c.adr, c.note, c.grp].join(' ').toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  if (!list.length) { $('conL').innerHTML = `<p class="empty" style="grid-column:1/-1">${q ? 'Kein Kontakt gefunden.' : 'Noch keine Kontakte. Leg den ersten mit „+ Kontakt“ an.'}</p>`; return; }
  let h = '', last = '';
  for (const c of list) {
    const L = (c.name[0] || '#').toUpperCase(); if (L !== last) { h += `<h4>${esc(L)}</h4>`; last = L; }
    const nb = nextBday(c), days = nb ? Math.round((nb - parse(TODAY)) / 864e5) : null;
    const ini = c.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
    h += `<button class="con" data-con="${esc(c.id)}"><span class="av">${esc(ini)}</span><span><b>${esc(c.name)}</b><span class="m">${esc([c.grp, c.tel].filter(Boolean).join(' · '))}</span>${nb ? `<span class="m bd">${c.bd.d}. ${MONS[c.bd.m - 1]}${c.bd.y ? ' ' + c.bd.y : ''} · ${days === 0 ? 'heute Geburtstag' : days === 1 ? 'morgen Geburtstag' : 'in ' + days + ' Tagen'}${c.bd.y ? ', wird ' + (nb.getFullYear() - c.bd.y) : ''}</span>` : ''}</span></button>`;
  }
  $('conL').innerHTML = h;
}
$('cq').oninput = renderCon;
$('cD').innerHTML = '<option value="">–</option>' + Array.from({ length: 31 }, (_, i) => `<option>${i + 1}</option>`).join('');
$('cM').innerHTML = '<option value="">–</option>' + MON.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
let cEdit = null;
function openCon(c) {
  cEdit = c?.id || null; $('cT').textContent = c ? 'Kontakt bearbeiten' : 'Neuer Kontakt'; $('cDel').hidden = !c;
  $('cName').value = c?.name || ''; $('cTel').value = c?.tel || ''; $('cMail').value = c?.mail || ''; $('cAdr').value = c?.adr || '';
  $('cD').value = c?.bd?.d || ''; $('cM').value = c?.bd?.m || ''; $('cY').value = c?.bd?.y || ''; $('cG').value = c?.grp || 'Familie'; $('cNote').value = c?.note || '';
  $('cdlg').showModal(); if (!c) $('cName').focus();
}
$('addCon').onclick = () => openCon(null);
$('cf').onsubmit = e => {
  e.preventDefault(); const name = $('cName').value.trim(); if (!name) return;
  const d = +$('cD').value, m = +$('cM').value, y = +$('cY').value;
  if ((d && !m) || (m && !d)) { toast('Für den Geburtstag bitte Tag und Monat wählen.'); return; }
  if (d && new Date(2000, m - 1, d).getMonth() !== m - 1) { toast('Diesen Tag gibt es in dem Monat nicht.'); return; }
  const c = { id: cEdit || uid('k'), name, tel: $('cTel').value.trim(), mail: $('cMail').value.trim(), adr: $('cAdr').value.trim(), grp: $('cG').value, note: $('cNote').value.trim(), bd: d ? { d, m, y: y >= 1900 && y <= now.getFullYear() ? y : 0 } : null, updated: new Date().toISOString() };
  upsert(contacts, c); $('cdlg').close(); render(); put(mode === 'cloud' ? P.con(c.id) : '', c);
};
$('cDel').onclick = () => { const id = cEdit; contacts = contacts.filter(c => c.id !== id); $('cdlg').close(); render(); rm(mode === 'cloud' ? P.con(id) : ''); toast('Kontakt gelöscht'); };

/* ---------- Wetter (Open-Meteo, ohne Schlüssel) ---------- */
let wx = ls.get('fk-wx', null), wxResults = [];
const WXN = c => c === 0 ? ['Klar', 'sun'] : c <= 2 ? ['Heiter', 'part'] : c === 3 ? ['Bedeckt', 'cloud'] : c <= 48 ? ['Nebel', 'fog'] : c <= 57 ? ['Niesel', 'rain'] : c <= 67 ? ['Regen', 'rain'] : c <= 77 ? ['Schnee', 'snow'] : c <= 82 ? ['Schauer', 'rain'] : c <= 86 ? ['Schneeschauer', 'snow'] : ['Gewitter', 'storm'];
function wxIcon(kind) {
  const sun = '<circle cx="24" cy="22" r="9" fill="#ffc845"/><g stroke="#ffc845" stroke-width="3" stroke-linecap="round"><path d="M24 5v4M24 35v4M7 22h4M37 22h4M12 10l3 3M33 31l3 3M12 34l3-3M33 13l3-3"/></g>';
  const cloud = (x = 0, y = 0, f = '#f4f7f8') => `<path transform="translate(${x} ${y})" d="M14 40h22a9 9 0 0 0 0-18 12 12 0 0 0-23 3 8 8 0 0 0 1 15z" fill="${f}"/>`;
  const drops = '<g stroke="#8fd3ff" stroke-width="3" stroke-linecap="round"><path d="M16 43l-2 4M25 43l-2 4M34 43l-2 4"/></g>';
  const flakes = '<g fill="#fff"><circle cx="15" cy="45" r="2.2"/><circle cx="25" cy="46" r="2.2"/><circle cx="35" cy="45" r="2.2"/></g>';
  const body = { sun, part: '<g transform="translate(-4 -6) scale(.8)">' + sun + '</g>' + cloud(2, 2), cloud: cloud(0, 0, '#dfe6e9'), fog: cloud(0, -4, '#dfe6e9') + '<g stroke="#fff" stroke-width="3" stroke-linecap="round"><path d="M8 42h32M12 47h26"/></g>', rain: cloud(0, -4, '#dfe6e9') + drops, snow: cloud(0, -4) + flakes, storm: cloud(0, -4, '#b8c4c9') + '<path d="M25 36l-5 8h5l-3 7 8-10h-5l3-5z" fill="#ffc845"/>' }[kind];
  return `<svg viewBox="0 0 48 50" aria-hidden="true">${body}</svg>`;
}
function renderWx() {
  const el = $('dWx'); if (!el) return;
  $('wxPlace').textContent = place?.name || '';
  if (!place) { el.innerHTML = '<p class="empty">Trage in den <button id="wxSet">Einstellungen</button> deinen Ort ein, dann erscheint hier das Wetter.</p>'; $('wxSet').onclick = () => $('openS').click(); return; }
  if (!wx || wx.place !== place.name) { el.innerHTML = `<p class="note" style="margin:0">${wxErr ? 'Wetter gerade nicht erreichbar.' : 'Lade Wetter …'}</p>`; return; }
  const c = wx.data.current, d = wx.data.daily, [txt, kind] = WXN(c.weather_code);
  el.innerHTML = `<div class="wxnow">${wxIcon(kind)}<div><div class="wxt">${Math.round(c.temperature_2m)}°</div><div><b>${txt}</b> · ${Math.round(d.temperature_2m_min[0])}° bis ${Math.round(d.temperature_2m_max[0])}° · Regen ${d.precipitation_probability_max[0] ?? 0}% · Wind ${Math.round(c.wind_speed_10m)} km/h</div></div></div>
  <div class="wxd">${d.time.slice(1, 6).map((t, i) => { const dd = parse(t), k = WXN(d.weather_code[i + 1]); return `<div><b>${i === 0 ? 'Morgen' : WD[dd.getDay()].slice(0, 2)}</b>${wxIcon(k[1])}<b>${Math.round(d.temperature_2m_max[i + 1])}°</b><small>${Math.round(d.temperature_2m_min[i + 1])}° · ${d.precipitation_probability_max[i + 1] ?? 0}%</small></div>`; }).join('')}</div>`;
}
let wxErr = false;
async function loadWx(force) {
  if (!place) { renderWx(); return; }
  if (!force && wx && wx.place === place.name && Date.now() - wx.at < 30 * 60000) { renderWx(); return; }
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=6`;
    const r = await fetch(u); if (!r.ok) throw new Error(r.status);
    wx = { place: place.name, at: Date.now(), data: await r.json() }; wxErr = false; ls.set('fk-wx', wx);
  } catch (e) { wxErr = true; }
  renderWx();
}
setInterval(() => loadWx(), 15 * 60000);
$('wxFind').onclick = async () => {
  const q = $('wxQ').value.trim(); if (!q) return; $('wxRes').textContent = 'Suche …';
  try {
    const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=6&language=de&name=' + encodeURIComponent(q)); const j = await r.json();
    wxResults = j.results || [];
    $('wxRes').innerHTML = wxResults.length ? wxResults.map((x, i) => `<button type="button" class="btn" style="text-align:left" data-wxpick="${i}">${esc(x.name)}${x.admin1 ? ', ' + esc(x.admin1) : ''}${x.country ? ' (' + esc(x.country) + ')' : ''}</button>`).join('') : 'Kein Ort gefunden.';
  } catch (e) { $('wxRes').textContent = 'Ortssuche nicht erreichbar. In der Vorschau in Claude ist das Internet gesperrt, in der installierten App geht es.'; }
};
$('wxQ').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('wxFind').click(); } });

/* ---------- Klicks ---------- */
document.addEventListener('click', ev => {
  const t = ev.target.closest('button'); if (!t) return; const d = t.dataset;
  if (d.close !== undefined) { t.closest('dialog').close(); return; }
  if (d.k) { sel = d.k; const x = parse(sel); view = new Date(x.getFullYear(), x.getMonth(), 1); if (route() !== 'kalender') location.hash = 'kalender'; else { render(); if (innerWidth <= 900) $('dayT').scrollIntoView({ block: 'start' }); } return; }
  if (d.cf) { hidden.has(d.cf) ? hidden.delete(d.cf) : hidden.add(d.cf); ls.set('fk-hidden', [...hidden]); render(); return; }
  if (d.id && d.id.startsWith('c_')) { openCon(contacts.find(c => c.id === d.id.slice(2))); return; }
  if (d.con) { openCon(contacts.find(c => c.id === d.con)); return; }
  if (d.id) { openForm(events.concat(privEv).find(x => x.id === d.id)); return; }
  if (d.addmine) { openForm({ date: TODAY, who: me(), cat: 'sonst' }, null, true); return; }
  if (d.wf !== undefined) { whoF = d.wf; render(); return; }
  if (d.tdck) { const t2 = todos.find(x => x.id === d.tdck); if (t2) { t2.done = !t2.done; t2.updated = new Date().toISOString(); renderMe(); put(mode === 'cloud' ? P.todo(t2.id) : '', t2); } return; }
  if (d.tddel) { const id = d.tddel; todos = todos.filter(x => x.id !== id); renderMe(); rm(mode === 'cloud' ? P.todo(id) : ''); return; }
  if (d.note) { openNote(notes.find(n => n.id === d.note)); return; }
  if (d.wxpick) { const r = wxResults[+d.wxpick]; place = { name: r.name + (r.admin1 ? ', ' + r.admin1 : ''), lat: r.latitude, lon: r.longitude }; $('wxRes').innerHTML = ''; $('wxCur').textContent = 'Gewählt: ' + place.name + ' (wird beim Speichern übernommen)'; return; }
  if (d.addon) { openForm(null, d.addon); return; }
  if (d.fi) { pendingFound = found[+d.fi]; $('pdlg').close(); openForm(pendingFound, null, true); return; }
  if (d.rm) { (d.rml === 'cats' ? dCats : dMem).splice(+d.rm, 1); renderS(); return; }
  if (d.addto) { const a = d.addto === 'cats' ? dCats : dMem; a.push({ id: (d.addto === 'cats' ? 'c' : 'm') + Date.now().toString(36), name: '', color: PAL[a.length % PAL.length] }); renderS(); $(d.addto === 'cats' ? 'slCat' : 'slMem').querySelector('.mem:last-child input[data-f=name]').focus(); return; }
  if (d.bgdel) { const id = d.bgdel; bgs = bgs.filter(b => b.id !== id); if (mode === 'cloud') rm(P.bg(id)); else LOCAL.save(); renderS(); showBg(true); return; }
  if (d.gedit) { openGoal(goals.find(g => g.id === d.gedit)); return; }
  if (d.glog) { openLog(goals.find(g => g.id === d.glog)); return; }
  if (d.ldel) { const id = d.ldel; logs = logs.filter(l => l.id !== id); renderLog(); render(); if (mode === 'cloud') rm(P.log(id)); else LOCAL.save(); return; }
  if (d.newgoal) { openGoal(null); return; }
  if (t.id === 'openS') { dCats = cats.map(c => ({ ...c })); dMem = members.map(m => ({ ...m })); renderS(); $('sdlg').showModal(); return; }
});
$('dlg').addEventListener('close', () => { if (pendingFound && !pendingFound.saved) { pendingFound = null; $('pdlg').showModal(); } });
$('prev').onclick = () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); render(); };
$('next').onclick = () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); render(); };
$('today').onclick = () => { view = new Date(now.getFullYear(), now.getMonth(), 1); sel = TODAY; render(); };
$('add').onclick = () => openForm(null, route() === 'kalender' ? sel : TODAY);
$('kAdd').onclick = () => openForm(null, TODAY);
$('kCal').onclick = () => { location.hash = 'kalender'; };
$('kFull').onclick = () => { const el = document.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => { }); };
$('addGoal').onclick = () => openGoal(null);
$('paste').onclick = () => openPaste('');
$('q').oninput = renderCal;
addEventListener('online', renderFilters); addEventListener('offline', renderFilters);
document.addEventListener('keydown', e => { if (document.querySelector('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || route() !== 'kalender') return; if (e.key === 'ArrowLeft') $('prev').click(); if (e.key === 'ArrowRight') $('next').click(); });

/* ---------- Anmeldung ---------- */
const AUTHERR = { 'auth/invalid-credential': 'E-Mail oder Passwort stimmt nicht.', 'auth/wrong-password': 'E-Mail oder Passwort stimmt nicht.', 'auth/user-not-found': 'Kein Konto mit dieser E-Mail.', 'auth/email-already-in-use': 'Diese E-Mail ist schon registriert. Bitte anmelden.', 'auth/weak-password': 'Das Passwort braucht mindestens 6 Zeichen.', 'auth/invalid-email': 'Die E-Mail-Adresse ist ungültig.', 'auth/network-request-failed': 'Keine Internetverbindung.', 'auth/too-many-requests': 'Zu viele Versuche. Bitte kurz warten.', 'auth/operation-not-allowed': 'In Firebase ist die Anmeldung per E-Mail noch nicht eingeschaltet.' };
const amsg = (t) => { $('aMsg').textContent = t || ''; };
const aerr = e => amsg(AUTHERR[e.code] || ('Fehler: ' + (e.code || e.message)));
function showAuth() { $('auth').hidden = false; $('aLogin').hidden = !!user || !auth; $('aHome').hidden = !user; $('aSetup').hidden = !!auth; if (user) $('aWho').textContent = user.email; }
function hideAuth() { $('auth').hidden = true; amsg(''); }
$('af').onsubmit = async e => { e.preventDefault(); if (!auth || user) return; amsg('Anmelden …'); try { await signInWithEmailAndPassword(auth, $('aMail').value.trim(), $('aPw').value); } catch (err) { aerr(err); } };
$('aReg').onclick = async () => { if (!auth) return; if (!$('aMail').checkValidity() || $('aPw').value.length < 6) { amsg('Bitte E-Mail und ein Passwort mit mindestens 6 Zeichen eingeben.'); return; } amsg('Konto wird angelegt …'); try { await createUserWithEmailAndPassword(auth, $('aMail').value.trim(), $('aPw').value); } catch (err) { aerr(err); } };
$('aReset').onclick = async () => { if (!auth) return; const m = $('aMail').value.trim(); if (!m) { amsg('Bitte zuerst die E-Mail eingeben.'); return; } try { await sendPasswordResetEmail(auth, m); amsg('E-Mail zum Zurücksetzen ist unterwegs.'); } catch (err) { aerr(err); } };
$('aOut').onclick = () => signOut(auth);
$('aDemo').onclick = () => { ls.set('fk-demo', true); startLocal(); };
const CODECH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => CODECH[b % CODECH.length]).join('');
$('hNew').onclick = async () => {
  const person = $('hName').value, name = $('hName').selectedOptions[0].textContent; ls.set('fk-me', person); amsg('Kalender wird angelegt …');
  for (let tries = 0; tries < 3; tries++) {
    const code = newCode();
    try {
      await setDoc(doc(fs, 'households', code), { members: [user.uid], created: new Date().toISOString() });
      const mm = DEF_MEMBERS.map(m => ({ ...m }));
      // Testdaten, die vorher ohne Konto angelegt wurden, mitnehmen
      const local = ls.get('fk-data', null);
      await setDoc(doc(fs, `households/${code}/settings/family`), { members: local?.members || mm, cats: local?.cats || DEF_CATS, bgInt: local?.bgInt ?? 300 });
      await setDoc(doc(fs, 'users', user.uid), { household: code, person, email: user.email });
      if (local?.events?.length) for (const ev of local.events) setDoc(doc(fs, `households/${code}/events/${ev.id}`), ev);
      return;
    } catch (err) { if (tries === 2) aerr(err); }
  }
};
$('hJoin').onclick = async () => {
  const code = $('hCode').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''); if (code.length < 6) { amsg('Bitte den Einladungscode eingeben.'); return; }
  amsg('Trete bei …');
  try {
    await updateDoc(doc(fs, 'households', code), { members: arrayUnion(user.uid) });
    ls.set('fk-me', $('hName').value); await setDoc(doc(fs, 'users', user.uid), { household: code, person: $('hName').value, email: user.email });
    sessionStorage.removeItem('fk-join');
  } catch (err) { amsg(err.code === 'permission-denied' || err.code === 'not-found' ? 'Diesen Einladungscode gibt es nicht.' : 'Fehler: ' + (err.code || err.message)); }
};

/* ---------- Start ---------- */
function stopSubs() { unsubs.forEach(u => u()); unsubs = []; }
function startLocal() { stopSubs(); mode = 'local'; LOCAL.load(); hideAuth(); render(); startBg(); loadWx(); }
function startCloud(hid) {
  stopSubs(); mode = 'cloud'; HID = hid; events = []; contacts = []; privEv = []; todos = []; notes = []; goals = []; logs = []; bgs = []; hideAuth(); render();
  const err = e => toast('Verbindung zur Datenbank: ' + (e.code || e.message));
  unsubs.push(onSnapshot(collection(fs, `households/${hid}/events`), s => { events = s.docs.map(d => ({ ...d.data(), id: d.id })); render(); }, err));
  unsubs.push(onSnapshot(doc(fs, `households/${hid}/settings/family`), s => { if (s.exists()) { const x = s.data(); if (x.members?.length) members = x.members; if (x.cats?.length) cats = x.cats; if (x.bgInt != null && x.bgInt !== bgInt) { bgInt = x.bgInt; startBg(); } if (x.place && x.place.name !== place?.name) { place = x.place; loadWx(true); } render(); } }, err));
  unsubs.push(onSnapshot(collection(fs, `households/${hid}/backgrounds`), s => { bgs = s.docs.map(d => ({ ...d.data(), id: d.id })).sort((a, b) => (a.created || '').localeCompare(b.created || '')); showBg(); if ($('sdlg').open) renderS(); }, err));
  unsubs.push(onSnapshot(collection(fs, `users/${user.uid}/goals`), s => { goals = s.docs.map(d => ({ ...d.data(), id: d.id })); render(); }, err));
  unsubs.push(onSnapshot(collection(fs, `households/${hid}/contacts`), s => { contacts = s.docs.map(d => ({ ...d.data(), id: d.id })); render(); }, err));
  unsubs.push(onSnapshot(collection(fs, `users/${user.uid}/events`), s => { privEv = s.docs.map(d => ({ ...d.data(), id: d.id, priv: true })); render(); }, err));
  unsubs.push(onSnapshot(collection(fs, `users/${user.uid}/todos`), s => { todos = s.docs.map(d => ({ ...d.data(), id: d.id })); render(); }, err));
  unsubs.push(onSnapshot(collection(fs, `users/${user.uid}/notes`), s => { notes = s.docs.map(d => ({ ...d.data(), id: d.id })); render(); }, err));
  unsubs.push(onSnapshot(collection(fs, `users/${user.uid}/logs`), s => { logs = s.docs.map(d => ({ ...d.data(), id: d.id })); render(); }, err));
}

const params = new URLSearchParams(location.search);
if (params.get('join')) sessionStorage.setItem('fk-join', params.get('join'));
const shared = [params.get('title'), params.get('text'), params.get('url')].filter(Boolean).join('\n');
if (params.has('join') || params.has('text') || params.has('title') || params.has('neu')) history.replaceState(null, '', location.pathname + location.hash);
if (kioskDev() && !location.hash) location.hash = 'kueche';

render(); startBg(); idle();
const cfg = window.FK_CONFIG || {};
if (cfg.apiKey && cfg.projectId) {
  const app = initializeApp(cfg);
  auth = getAuth(app);
  fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  let userUnsub = null;
  onAuthStateChanged(auth, u => {
    user = u; if (userUnsub) { userUnsub(); userUnsub = null; } stopSubs();
    if (!u) { if (ls.get('fk-demo', false)) startLocal(); else { mode = 'none'; showAuth(); } return; }
    ls.set('fk-demo', false);
    $('hCode').value = sessionStorage.getItem('fk-join') || '';
    userUnsub = onSnapshot(doc(fs, 'users', u.uid), s => {
      const hid = s.exists() && s.data().household; if (s.exists() && s.data().person) ls.set('fk-me', s.data().person);
      if (hid) { if (hid !== HID || mode !== 'cloud') startCloud(hid); }
      else if (!s.metadata.fromCache) { mode = 'none'; showAuth(); }
    }, e => { amsg('Fehler: ' + (e.code || e.message)); showAuth(); });
  });
} else startLocal(); // noch keine Firebase-Werte: direkt ohne Konto starten

if (shared) setTimeout(() => openPaste(shared), 300);
if (params.has('neu')) setTimeout(() => openForm(null, TODAY), 300);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
