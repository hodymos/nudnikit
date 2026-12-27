// Hebrew free-text note parser.
// parseNote("תזכירי לטוהר להוריד את הפח ב-12:00", { people:[{id,name}], selfId, now })
//   -> { recipientId|null, self:boolean, task:string, due:Date|null, hadTime:boolean }

const DAY_NAMES = [
  ['ראשון', "א'", 'א׳'], ['שני', "ב'", 'ב׳'], ['שלישי', "ג'", 'ג׳'], ['רביעי', "ד'", 'ד׳'],
  ['חמישי', "ה'", 'ה׳'], ['שישי', "ו'", 'ו׳'], ['שבת'],
];
const NUM_WORDS = {
  'אחת': 1, 'אחד': 1, 'שתיים': 2, 'שניים': 2, 'שתי': 2, 'שני': 2, 'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4,
  'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6, 'שבע': 7, 'שבעה': 7, 'שמונה': 8, 'תשע': 9, 'תשעה': 9,
  'עשר': 10, 'עשרה': 10, 'אחת עשרה': 11, 'שתים עשרה': 12, 'רבע': 15, 'עשרים': 20, 'שלושים': 30, 'ארבעים': 40,
};
const PART_OF_DAY = {
  'בבוקר': 'am', 'בצהריים': 'noon', 'בצהרים': 'noon', 'אחר הצהריים': 'pm', 'אחרי הצהריים': 'pm', 'אחה"צ': 'pm', 'אחה״צ': 'pm',
  'בערב': 'eve', 'בלילה': 'night',
};
// QA: "בערב"/"הערב" without a clock used to default to 17:00 (that's אחה"צ); evening is 19:00.
const PART_DEFAULT_HOUR = { am: 8, noon: 13, pm: 17, eve: 19, night: 22 };

function num(s) {
  if (s == null) return null;
  s = String(s).trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  return NUM_WORDS[s] ?? null;
}

function cleanSpaces(s) {
  return s.replace(/\s+/g, ' ').replace(/\s+([.,!?])/g, '$1').trim();
}

// Remove a regex match from text, returning [match, rest]
function take(text, re) {
  const m = text.match(re);
  if (!m) return [null, text];
  return [m, ' ' + cleanSpaces(text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)) + ' '];
}

function atTime(base, h, min) {
  const d = new Date(base);
  d.setHours(h, min || 0, 0, 0);
  return d;
}

function resolveHour(h, part, explicit24) {
  if (explicit24 || h > 12) return h;
  if (part === 'am') return h === 12 ? 0 : h;
  if (part === 'noon') return h < 6 ? h + 12 : (h === 12 ? 12 : h);
  if (part === 'pm' || part === 'eve') return h === 12 ? 12 : h + 12;
  // QA: "ב-1 בלילה" is 01:00 (was 13:00), "ב-12 בלילה" is midnight (was noon)
  if (part === 'night') return h === 12 ? 0 : h <= 5 ? h : h + 12;
  return null; // ambiguous
}

export function parseTime(text, now = new Date()) {
  let t = ' ' + text + ' ';
  let dayOffset = null; // days from today
  let dateFixed = null;
  let hour = null, minute = 0, part = null, explicit24 = false;
  let relativeMs = null;
  let found = false;

  // "בעוד ..." / "עוד ..."
  const relRe = /\s(?:ב?עוד)\s+(?:(חצי|רבע)\s+שעה|שעה\s+וחצי|שעתיים|שעה|דקה|יומיים|יום|שבועיים|שבוע|חודש|(\d+|[א-ת]+)\s+(דקות|דק'|שעות|ימים|שבועות|חודשים))(?=[\s.,!?])/;
  let m;
  [m, t] = take(t, relRe);
  if (m) {
    found = true;
    const w = m[0];
    const MIN = 60000, H = 3600000, D = 86400000;
    if (m[1] === 'חצי') relativeMs = 30 * MIN;
    else if (m[1] === 'רבע') relativeMs = 15 * MIN;
    else if (/שעה\s+וחצי/.test(w)) relativeMs = 90 * MIN;
    else if (/שעתיים/.test(w)) relativeMs = 2 * H;
    else if (/יומיים/.test(w)) relativeMs = 2 * D;
    else if (/שבועיים/.test(w)) relativeMs = 14 * D;
    else if (m[2]) {
      const n = num(m[2]) ?? 1;
      const unit = m[3];
      relativeMs = n * (unit.startsWith('דק') ? MIN : unit === 'שעות' ? H : unit === 'ימים' ? D : unit === 'שבועות' ? 7 * D : 30 * D);
    } else if (/דקה/.test(w)) relativeMs = MIN;
    else if (/שעה/.test(w)) relativeMs = H;
    else if (/יום/.test(w)) relativeMs = D;
    else if (/שבוע/.test(w)) relativeMs = 7 * D;
    else if (/חודש/.test(w)) relativeMs = 30 * D;
  }

  // day words
  [m, t] = take(t, /\s(מחרתיים|מחר|היום|הערב|הלילה)(?=[\s.,!?])/);
  if (m) {
    found = true;
    const w = m[1];
    if (w === 'מחרתיים') dayOffset = 2;
    else if (w === 'מחר') dayOffset = 1;
    else if (w === 'היום') dayOffset = 0;
    else if (w === 'הערב') { dayOffset = 0; part = 'eve'; }
    else if (w === 'הלילה') { dayOffset = 0; part = 'night'; }
  }

  // weekday
  for (let i = 0; i < DAY_NAMES.length && dayOffset == null && !dateFixed; i++) {
    for (const name of DAY_NAMES[i]) {
      const esc = name.replace(/['׳]/g, "['׳]");
      const re = i === 6
        ? new RegExp(`\\s(?:ביום\\s+|ב)(?:${esc})(?=[\\s.,!?])`)
        : new RegExp(`\\s(?:ביום\\s+)(?:${esc})(?=[\\s.,!?])`);
      const r = take(t, re);
      if (r[0]) {
        t = r[1]; found = true;
        let diff = (i - now.getDay() + 7) % 7;
        if (diff === 0) diff = 7; // "ביום ראשון" said on Sunday = next week
        dayOffset = diff;
        break;
      }
    }
  }

  // date dd/mm or dd.mm
  const dateRe = /\s(?:ב\s?[-־]?\s?)?(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?=[\s.,!?])/;
  m = t.match(dateRe);
  if (m) {
    const dd = +m[1], mm = +m[2];
    let yy = m[3] ? +m[3] : now.getFullYear();
    if (yy < 100) yy += 2000;
    const cand = new Date(yy, mm - 1, dd);
    // QA: reject impossible dates (31.2 used to roll over to 3.3) and only consume valid ones
    if (dd >= 1 && mm >= 1 && mm <= 12 && cand.getMonth() === mm - 1 && cand.getDate() === dd) {
      [m, t] = take(t, dateRe);
      found = true;
      dateFixed = cand;
      if (!m[3] && dateFixed < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
        dateFixed = new Date(yy + 1, mm - 1, dd);
        if (dateFixed.getMonth() !== mm - 1) dateFixed = new Date(yy + 1, mm, 0); // 29.2 -> 28.2 next year
      }
    }
  }

  // part of day words (before clock so "ב-7 בערב" works either order)
  for (const [w, p] of Object.entries(PART_OF_DAY)) {
    const r = take(t, new RegExp(`\\s${w.replace(/"/g, '["״]')}(?=[\\s.,!?])`));
    if (r[0]) { t = r[1]; part = p; found = true; break; }
  }

  // clock: ב-12:00 / ב12 / בשעה 7 / ב-7 וחצי / בשבע
  // QA: also accept "ב 12:00" / "ב- 16:45" (space after ב / dash, common on phone keyboards)
  [m, t] = take(t, /\s(?:בשעה\s+|ב\s?[-־]\s?|ב\s|ב)(\d{1,2})(?::(\d{2}))?(\s+וחצי|\s+ורבע)?(?=[\s.,!?])/);
  if (!m) [m, t] = take(t, /\s(?:בשעה\s+|ב)(אחת|שתיים|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר|אחת עשרה|שתים עשרה)(\s+וחצי|\s+ורבע)?(?=[\s.,!?])/);
  if (m) {
    const h = num(m[1]);
    if (h != null && h <= 23) {
      found = true;
      hour = h;
      if (m[2] && /^\d{2}$/.test(m[2])) { minute = +m[2]; if (m[1].startsWith('0') || h >= 7) explicit24 = true; }
      const half = (m[3] || m[2] || '');
      if (/וחצי/.test(half)) minute = 30;
      if (/ורבע/.test(half)) minute = 15;
      if (h === 0) explicit24 = true;
    }
  }

  if (!found) return { due: null, rest: cleanSpaces(text), found: false };

  let due;
  // QA: day-scale offsets use calendar days, so "בעוד יומיים" across a DST change keeps the wall-clock time
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const relDays = relativeMs != null && relativeMs >= 86400000 && relativeMs % 86400000 === 0 ? relativeMs / 86400000 : null;
  if (relativeMs != null && hour == null && dayOffset == null && !dateFixed) {
    due = relDays != null ? addDays(now, relDays) : new Date(now.getTime() + relativeMs);
  } else {
    let base = dateFixed ? new Date(dateFixed) : new Date(now);
    if (!dateFixed && dayOffset != null) base.setDate(base.getDate() + dayOffset);
    if (!dateFixed && relativeMs != null && relativeMs >= 86400000) base = relDays != null ? addDays(now, relDays) : new Date(now.getTime() + relativeMs);
    // QA: an explicit date that is today ("ב-27.12" said on 27.12) behaves like "today" (was: due in the past)
    const dateIsToday = dateFixed && dateFixed.toDateString() === now.toDateString();
    const sameDay = (dateIsToday || (!dateFixed && (dayOffset == null || dayOffset === 0))) && !(relativeMs >= 86400000);
    if (hour == null) {
      const h = part ? PART_DEFAULT_HOUR[part] : 9;
      due = atTime(base, h, 0);
      if (sameDay && due <= now) {
        if (part) due.setDate(due.getDate() + 1);
        else due = atTime(base, Math.min(now.getHours() + 1, 23), 0);
      }
    } else {
      const resolved = resolveHour(hour, part, explicit24);
      if (resolved != null) {
        due = atTime(base, resolved, minute);
        if (sameDay && due <= now) due.setDate(due.getDate() + 1);
      } else {
        // ambiguous 1..12: pick the next occurrence among h and h+12, preferring 07:00–22:59
        const opts = [hour % 12, (hour % 12) + 12].map(hh => atTime(base, hh, minute));
        if (sameDay) {
          const cand = [...opts, ...opts.map(d => { const x = new Date(d); x.setDate(x.getDate() + 1); return x; })]
            .filter(d => d > now)
            .sort((a, b) => score(a) - score(b) || a - b);
          due = cand[0];
        } else {
          due = opts.find(d => d.getHours() >= 7 && d.getHours() <= 22) || opts[1];
        }
      }
    }
  }
  return { due, rest: cleanSpaces(t), found: true };

  function score(d) { const h = d.getHours(); const day = h >= 7 && h <= 22 ? 0 : 1; return day * 1e13 + (d - now); }
}

const COMMAND_RE = /^(?:בבקשה\s+)?(?:תזכיר[יו]?|להזכיר|תזכורת|תנדנד[יו]?|נדנד[יו]?|לנדנד|תגיד[יו]?|תדאג[יו]?|תבקש[יו]?)(?:\s+בבקשה)?\s+/;

export function parseNote(input, { people = [], now = new Date() } = {}) {
  let text = cleanSpaces(String(input || '').replace(/[\u200f\u200e]/g, ''));
  let recipientId = null, self = false;

  const hadCommand = COMMAND_RE.test(text);
  text = text.replace(COMMAND_RE, '');

  // recipient
  // QA: allow "לעצמי:" / "לעצמי," (punctuation right after the recipient word)
  const selfRe = /^(?:לי|לעצמי|את עצמי|אותי)(?=[\s,:]|$)[\s,:]*/;
  if (selfRe.test(text)) { self = true; text = text.replace(selfRe, ''); }
  else {
    const sorted = [...people].sort((a, b) => b.name.length - a.name.length);
    for (const p of sorted) {
      const first = p.name.trim();
      if (!first) continue;
      const esc = first.replace(/[.*+?^${}()|[\]\\]/g, '\\$1');
      const re = new RegExp(`^(?:ל|את\\s+|ל-)${esc}(?=\\s|$|,)\\s*,?\\s*`);
      if (re.test(text)) { recipientId = p.id; text = text.replace(re, ''); break; }
      if (!hadCommand) {
        const re2 = new RegExp(`^${esc}(?=\\s*,)\\s*,\\s*`);
        if (re2.test(text)) { recipientId = p.id; text = text.replace(re2, ''); break; }
      }
    }
  }

  text = text.replace(/^בבקשה(?=\s|,|$)[\s,]*/, '');
  const { due, rest, found } = parseTime(text, now);
  let task = rest.replace(/^(?:ש|כי|על|ל-)\s*(?=ל)/, '').replace(/^[,:\-–\s]+/, '').replace(/[.!?,\s]+$/, '');
  return { recipientId, self, task, due, hadTime: found };
}

export function formatDue(due, now = new Date()) {
  if (!due) return '';
  const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const d1 = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const diff = Math.round((d1 - d0) / 86400000);
  const hh = `${due.getHours()}:${String(due.getMinutes()).padStart(2, '0')}`;
  const days = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  let day;
  if (diff === 0) day = 'היום';
  else if (diff === 1) day = 'מחר';
  else if (diff === 2) day = 'מחרתיים';
  else if (diff > 2 && diff < 7) day = `יום ${days[due.getDay()]}`;
  else day = `${due.getDate()}.${due.getMonth() + 1}`;
  return `${day}, ${hh}`;
}
