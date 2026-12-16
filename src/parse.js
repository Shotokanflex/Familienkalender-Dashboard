// Erkennt Termine in deutschem Nachrichtentext (WhatsApp, E-Mail) ohne Internet.
const pad = n => String(n).padStart(2, '0');
export const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const addD = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const WDN = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];
const MONRE = '(jan(?:uar)?|feb(?:ruar)?|m(?:ä|ae|a)rz?|apr(?:il)?|mai|juni?|juli?|aug(?:ust)?|sept?(?:ember)?|okt(?:ober)?|nov(?:ember)?|dez(?:ember)?)';
const monIdx = s => ['jan', 'feb', 'm', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'].findIndex(p => p === 'm' ? /^m(ä|ae|a)r/.test(s) : s.startsWith(p));
const L = '(?<![a-zäöüß])', R = '(?![a-zäöüß])';

const KINDS = [
  [/zahnarzt/, 'Zahnarzt', 'arzt'], [/frauenarzt|gynäkolog/, 'Frauenarzt', 'arzt'], [/kinderarzt/, 'Kinderarzt', 'arzt'],
  [/physio/, 'Physiotherapie', 'arzt'], [/impfung|impfen/, 'Impfung', 'arzt'], [/augenarzt|optiker/, 'Augenarzt', 'arzt'],
  [/hausarzt|arzttermin|\barzt\b|praxis|\bdr\.|klinik|krankenhaus|untersuchung|blutabnahme/, 'Arzttermin', 'arzt'],
  [/geburtstag|b-?day/, 'Geburtstag', 'geb'],
  [/karate|kampfsport|dojo|kumite|kata\b/, 'Karate', 'sport'], [/yoga/, 'Yoga', 'sport'], [/schwimm/, 'Schwimmen', 'sport'],
  [/fußball|fussball/, 'Fußball', 'sport'], [/joggen|laufen|lauftreff|marathon/, 'Laufen', 'sport'],
  [/training|fitness|gym\b|sport\b|turnier|wettkampf/, 'Training', 'sport'],
  [/elternabend/, 'Elternabend', 'familie'], [/elterngespräch|schule|kita|kindergarten/, 'Schule/Kita', 'familie'],
  [/hochzeit/, 'Hochzeit', 'familie'], [/taufe/, 'Taufe', 'familie'], [/oma|opa|eltern|schwieger|familie|besuch/, 'Familienbesuch', 'familie'],
  [/abendessen|essen gehen|brunch|frühstück|grillen/, 'Essen', 'freizeit'], [/kino/, 'Kino', 'freizeit'], [/konzert/, 'Konzert', 'freizeit'],
  [/theater/, 'Theater', 'freizeit'], [/party|feier|fete/, 'Feier', 'freizeit'], [/urlaub|reise|flug\b/, 'Urlaub', 'freizeit'],
  [/ausflug|wandern|festival|restaurant|treffen|date\b/, 'Treffen', 'freizeit'],
  [/meeting|besprechung|termin mit|\bcall\b|schicht|büro|arbeit/, 'Arbeit', 'arbeit'],
  [/friseur/, 'Friseur', 'sonst'], [/werkstatt|tüv|reifenwechsel/, 'Werkstatt', 'sonst'], [/amt\b|behörde|bürgerbüro/, 'Behörde', 'sonst'],
  [/handwerker|reparatur|lieferung|paket/, 'Handwerker/Lieferung', 'sonst']
];

function nextDate(dd, mm, y, today) {
  if (y != null) return new Date(y, mm - 1, dd);
  let d = new Date(today.getFullYear(), mm - 1, dd);
  if (key(d) < key(today)) d = new Date(today.getFullYear() + 1, mm - 1, dd);
  return d;
}

function findDates(low, today) {
  const hits = [];
  const add = (i, len, d, rep) => { if (d && !isNaN(d) && d.getFullYear() > 2000) hits.push({ i, len, d, rep }); };
  let m;
  for (m of low.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) add(m.index, m[0].length, new Date(+m[1], +m[2] - 1, +m[3]));
  for (m of low.matchAll(/\b(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}|\d{2})(?![\d:.]))?/g)) {
    const dd = +m[1], mm = +m[2]; if (mm < 1 || mm > 12 || dd < 1 || dd > 31) continue;
    let y = m[3] ? +m[3] : null; if (y != null && y < 100) y += 2000;
    add(m.index, m[0].length, nextDate(dd, mm, y, today));
  }
  for (m of low.matchAll(new RegExp('\\b(\\d{1,2})\\.?\\s*' + MONRE + R + '\\.?(?:\\s+(\\d{4}))?', 'g'))) {
    const mi = monIdx(m[2]); if (mi < 0) continue;
    add(m.index, m[0].length, nextDate(+m[1], mi + 1, m[3] ? +m[3] : null, today));
  }
  for (m of low.matchAll(new RegExp(L + '(heute|übermorgen|morgen)' + R, 'g'))) {
    if (m[1] === 'morgen' && /guten\s*$/.test(low.slice(Math.max(0, m.index - 7), m.index))) continue;
    add(m.index, m[0].length, addD(today, { heute: 0, morgen: 1, übermorgen: 2 }[m[1]]));
  }
  for (m of low.matchAll(/\bin\s+(\d{1,2}|einer|einem|zwei|drei|vier)\s+(tag|tagen|woche|wochen)\b/g)) {
    const n = { einer: 1, einem: 1, zwei: 2, drei: 3, vier: 4 }[m[1]] || +m[1];
    add(m.index, m[0].length, addD(today, m[2].startsWith('woche') ? n * 7 : n));
  }
  const wre = new RegExp(L + '(jeden\\s+|nächste[nm]?\\s+|kommende[nm]?\\s+|diese[nm]?\\s+)?(nächste woche\\s+|übernächste woche\\s+)?(' + WDN.join('|') + ')(s)?' + R, 'g');
  for (m of low.matchAll(wre)) {
    const wd = WDN.indexOf(m[3]); const pre = (m[1] || '').trim(), wk = (m[2] || '').trim();
    let d;
    if (wk) { const mon = addD(today, -((today.getDay() + 6) % 7) + (wk.startsWith('über') ? 14 : 7)); d = addD(mon, (wd + 6) % 7); }
    else {
      let diff = (wd - today.getDay() + 7) % 7;
      if (diff === 0 && !pre.startsWith('dies')) diff = 7;
      d = addD(today, diff);
    }
    add(m.index, m[0].length, d, pre.startsWith('jeden') || m[4] ? 'w' : '');
  }
  hits.sort((a, b) => a.i - b.i || b.len - a.len);
  const out = [];
  for (const h of hits) {
    const prev = out[out.length - 1];
    if (prev && h.i < prev.i + prev.len) continue;            // überlappend
    if (prev && h.i - (prev.i + prev.len) < 6 && key(prev.d) === key(h.d)) { prev.len = h.i + h.len - prev.i; continue; } // „Freitag, 18.12.“
    // Wochentag direkt vor einem genauen Datum: Datum gewinnt
    if (prev && h.i - (prev.i + prev.len) < 4 && /^(mon|die|mit|don|fre|sam|son)/.test(low.slice(prev.i, prev.i + 3).replace(/^(jeden|nächst\w*|kommend\w*|dies\w*)\s+/, ''))) { out[out.length - 1] = { ...h, i: prev.i, len: h.i + h.len - prev.i }; continue; }
    out.push({ ...h });
  }
  return out;
}

const T1 = '(\\d{1,2})(?:[:.](\\d{2}))?';
function findTime(seg) {
  let m = new RegExp('(?:von\\s+)?' + T1 + '\\s*(?:uhr)?\\s*(?:-|–|bis)\\s*' + T1 + '\\s*uhr').exec(seg)
    || new RegExp('(?:von\\s+)?(\\d{1,2})[:.](\\d{2})\\s*(?:uhr)?\\s*(?:-|–|bis)\\s*(\\d{1,2})[:.](\\d{2})').exec(seg);
  if (m) return fix(seg, +m[1], +(m[2] || 0), +m[3], +(m[4] || 0));
  m = /(?<![\d.])(\d{1,2})[:.](\d{2})(?![\d.])/.exec(seg) || /(?<![\d.])(\d{1,2})\s*uhr/.exec(seg) || /\bum\s+(\d{1,2})(?![\d.:])/.exec(seg);
  if (m) return fix(seg, +m[1], +(m[2] || 0));
  m = /\bhalb\s+(\d{1,2})\b/.exec(seg);
  if (m) return fix(seg, +m[1] - 1, 30);
  return null;
}
function fix(seg, h, mi, h2, mi2) {
  const pm = /abend|nachmittag|\bpm\b/.test(seg);
  if (pm && h < 12) { h += 12; if (h2 != null && h2 < 12) h2 += 12; }
  if (h > 23 || mi > 59) return null;
  const s = pad(h) + ':' + pad(mi);
  let e = h2 != null && h2 <= 23 ? pad(h2) + ':' + pad(mi2 || 0) : pad((h + 1) % 24) + ':' + pad(mi);
  return { start: s, stop: e };
}

function titleFrom(txt, low) {
  for (const [re, name, cat] of KINDS) {
    if (re.test(low)) {
      const who = /\b(?:bei|mit|von)\s+((?:Dr\.\s*|Frau\s+|Herrn?\s+)?[A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/.exec(txt);
      let sfx = '';
      const poss = cat === 'geb' && /([A-ZÄÖÜ][a-zäöüß]+?)(?:s|'s|’s)\s+(?:\d+\.\s+)?Geburtstag/.exec(txt);
      if (poss) return { title: 'Geburtstag ' + poss[1], cat };
      if (who && !/^(Uns|Dir|Euch|Ihnen|Mir|Dem|Der|Den|Freitag|Montag|Dienstag|Mittwoch|Donnerstag|Samstag|Sonntag)\b/.test(who[1]))
        sfx = cat === 'geb' ? ' ' + who[1] : (cat === 'arzt' || cat === 'sonst' ? ' bei ' : ' mit ') + who[1];
      return { title: name + sfx, cat };
    }
  }
  let first = txt.split(/\n|(?<=[.!?])\s/).map(s => s.trim()).find(s => s && !/^(hi|hallo|hey|moin|servus|liebe|lieber|sehr geehrte|guten)\b/i.test(s)) || txt.trim();
  first = first.replace(/\s+/g, ' ');
  if (first.length > 50) first = first.slice(0, 50).replace(/\s+\S*$/, '') + ' …';
  return { title: first, cat: 'sonst' };
}

export function parseMessage(txt, today = new Date()) {
  txt = String(txt || '').slice(0, 8000);
  const low = txt.toLowerCase();
  const dates = findDates(low, today);
  if (!dates.length) return [];
  // Bereiche der Datumsangaben ausblenden, damit „05.03.“ nicht als Uhrzeit gilt
  let masked = low;
  for (const d of dates) masked = masked.slice(0, d.i) + ' '.repeat(d.len) + masked.slice(d.i + d.len);
  const whole = titleFrom(txt, low);
  const note = txt.trim().replace(/\s+\n/g, '\n').slice(0, 400);
  const globalTime = findTime(masked);
  return dates.slice(0, 8).map((d, n) => {
    const end = n + 1 < dates.length ? dates[n + 1].i : masked.length;
    const startSeg = Math.max(0, d.i - 40);
    let t = findTime(masked.slice(d.i, Math.min(end, d.i + d.len + 80)));
    if (!t) { const sent = masked.slice(startSeg, d.i); t = findTime(sent.slice(sent.search(/[^.!?\n]*$/))); }
    if (!t && dates.length === 1) t = globalTime;
    // Titel aus dem Satz, in dem das Datum steht; sonst aus der ganzen Nachricht
    const a = Math.max(txt.lastIndexOf('.', d.i - 2), txt.lastIndexOf('\n', d.i), txt.lastIndexOf('!', d.i), txt.lastIndexOf('?', d.i), (n ? dates[n - 1].i + dates[n - 1].len : 0) - 1) + 1;
    const zEnd = Math.min(...['.', '\n', '!', '?'].map(c => { const j = txt.indexOf(c, d.i + d.len); return j < 0 ? txt.length : j; }), end);
    const own = titleFrom(txt.slice(a, zEnd), low.slice(a, zEnd));
    const { title, cat } = own.cat === 'sonst' || own.cat === whole.cat ? whole : own;
    const rep = cat === 'geb' ? 'y' : d.rep || '';
    return { title, cat, date: key(d.d), allDay: !t, start: t ? t.start : '', stop: t ? t.stop : '', note, rep };
  });
}
