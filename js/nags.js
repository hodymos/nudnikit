// Joke engine: classify a task, render lines from the bank with gender + slots.
let BANK = null, TAX = null;

export async function loadNags(base = './nags/') {
  if (BANK && TAX) return;
  const [b, t] = await Promise.all([
    fetch(base + 'bank.json').then(r => r.json()),
    fetch(base + 'taxonomy.json').then(r => r.json()),
  ]);
  BANK = b; TAX = t;
}
export function setNags(bank, taxonomy) { BANK = bank; TAX = taxonomy; }

function norm(s, keepEdges = false) {
  let t = String(s || '').toLowerCase().replace(/[\u0591-\u05C7]/g, '').replace(/[״”“]/g, '"').replace(/[׳’`]/g, "'").replace(/-/g, ' ').replace(/\s+/g, ' ');
  return keepEdges ? t : ' ' + t.trim() + ' ';
}
const has = (t, kw) => kw.split('+').every(part => t.includes(norm(part, true)));

// returns { id, calm, maxIntensity }
export function classifyFull(task) {
  const t = norm(task);
  const byId = Object.fromEntries(TAX.categories.map(c => [c.id, c]));
  let cat = byId.general || { id: 'general' };
  for (const id of TAX.priority || []) {
    const c = byId[id];
    if (!c) continue;
    if ((c.exclude || []).some(x => has(t, x))) continue;
    if ((c.keywords || []).some(k => has(t, k))) { cat = c; break; }
  }
  const calm = !!cat.sensitive || (TAX.blocklist_jokes_when || []).some(b => has(t, b));
  return { id: cat.id, calm, sensitive: !!cat.sensitive, maxIntensity: cat.max_intensity || null };
}

// bank key to use for a task
export function classify(task) {
  const c = classifyFull(task);
  if (c.calm && !c.sensitive) return BANK.calm ? 'calm' : 'general';
  return BANK[c.id] ? c.id : (c.calm && BANK.calm ? 'calm' : 'general');
}

export function isSensitive(cat) {
  return cat === 'calm' || !!TAX.categories.find(c => c.id === cat)?.sensitive;
}

const ORDER = ['gentle', 'classic', 'dramatic'];
function capIntensity(task, intensity) {
  const c = classifyFull(task);
  if (c.calm) return 'gentle';
  if (c.maxIntensity && ORDER.indexOf(intensity) > ORDER.indexOf(c.maxIntensity)) return c.maxIntensity;
  return intensity;
}
export function intensityCap(task) { const c = classifyFull(task); return c.calm ? 'gentle' : c.maxIntensity; }
const PRIVATE_TASK = 'מה שנקבע';

export function render(tpl, ctx) {
  if (!tpl) return '';
  let s = tpl
    .replace(/\{R:([^|{}]*)\|([^{}]*)\}/g, (_, m, f) => (ctx.rGender === 'f' ? f : m))
    .replace(/\{S:([^|{}]*)\|([^{}]*)\}/g, (_, m, f) => (ctx.sGender === 'f' ? f : m))
    .replace(/\{name\}/g, ctx.name || '')
    .replace(/\{sender\}/g, ctx.sender || '')
    .replace(/\{task\}/g, ctx.task || '')
    .replace(/\{n\}/g, ctx.n != null ? String(ctx.n) : '');
  return s.replace(/\s+([.,!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

// recent-line memory (per device) to avoid repeats
const RECENT_KEY = 'nud_recent_lines';
function recent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; } }
function remember(line) {
  try { const r = recent(); r.push(line); localStorage.setItem(RECENT_KEY, JSON.stringify(r.slice(-60))); } catch {}
}
function pick(list, rnd = Math.random) {
  if (!list || !list.length) return '';
  const r = recent();
  const fresh = list.filter(l => !r.includes(l));
  const pool = fresh.length ? fresh : list;
  const line = pool[Math.floor(rnd() * pool.length)];
  remember(line);
  return line;
}
function get(cat, key) {
  const v = BANK[cat]?.[key];
  // QA: a sensitive category missing a key must fall back to the calm bank, never to general's jokes
  const g = (isSensitive(cat) && BANK.calm?.[key]) || BANK.general?.[key];
  const empty = x => x == null || (Array.isArray(x) && x.length === 0) || (typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 0);
  return empty(v) ? g : v;
}

// Build all lines for a note.
// p = { task, recipient:{name,gender}, sender:{name,gender}, self:boolean, intensity:'gentle'|'classic'|'dramatic' }
export function buildLines(p, rnd = Math.random) {
  const category = classify(p.task);
  const intensity = capIntensity(p.task, p.intensity || 'classic');
  const ctx = { name: p.recipient.name, rGender: p.recipient.gender, sender: p.sender.name, sGender: p.sender.gender, task: category === 'private_intimate' ? PRIVATE_TASK : p.task };
  const R = (tpl, extra) => render(tpl, { ...ctx, ...extra });
  const first = get(category, 'first');
  const firstList = Array.isArray(first) ? first : (first[intensity] || first.classic || first.gentle);
  const snoozeLevels = get(category, 'snooze') || [];
  const esc = get(category, 'escalation') || [];
  const lines = {
    category, intensity,
    first: R(pick(firstList, rnd)),
    snooze: [0, 1, 2, 3].map(i => R(pick(snoozeLevels[Math.min(i, snoozeLevels.length - 1)], rnd), { n: i + 1 })),
    // QA: the bank has snoozeAck per category (calm ones too) but it was never copied into lines,
    // so every snooze got logic.js's joke fallback ("אני סופרת") even on sensitive tasks.
    snoozeAck: R(pick(get(category, 'snoozeAck'), rnd)),
    done: R(pick(get(category, 'done'), rnd)),
    notnow: R(pick(get(category, 'notnow'), rnd)),
    sheet: R(pick(get(category, 'sheet'), rnd)),
    escalation: [0, 1, 2, 3, 4].map(i => R(pick(esc[Math.min(i, esc.length - 1)], rnd))),
  };
  if (!p.self) {
    const ss = get(category, 'senderSnooze');
    lines.senderSnooze = [1, 2, 3, 4].map(n => R(pick(ss, rnd), { n }));
    lines.senderDone = R(pick(get(category, 'senderDone'), rnd));
    lines.senderNotnow = R(pick(get(category, 'senderNotnow'), rnd));
    lines.senderStuck = R(pick(get(category, 'senderStuck'), rnd));
  }
  return lines;
}

// Preview line for the confirm screen at a given intensity (no memory side-effects).
export function previewLine(p, intensity) {
  const category = classify(p.task);
  const sensitive = isSensitive(category);
  const lvl = capIntensity(p.task, intensity);
  const first = get(category, 'first');
  const list = Array.isArray(first) ? first : (first[lvl] || first.classic || first.gentle);
  const tpl = list[Math.abs(hash(p.task + lvl)) % list.length];
  const task = category === 'private_intimate' ? PRIVATE_TASK : p.task;
  return { text: render(tpl, { name: p.recipient.name, rGender: p.recipient.gender, sender: p.sender.name, sGender: p.sender.gender, task }), sensitive, category, level: lvl, cap: intensityCap(p.task) };
}
function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h; }
