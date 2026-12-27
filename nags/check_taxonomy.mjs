// node check_taxonomy.mjs  — reference implementation of taxonomy matching
import { readFileSync } from 'node:fs';
const dir = new URL('.', import.meta.url);
const tax = JSON.parse(readFileSync(new URL('taxonomy.json', dir), 'utf8'));
const tests = JSON.parse(readFileSync(new URL('test_tasks.json', dir), 'utf8')).tasks;

export function norm(s, keepEdges = false) {
  let t = s.replace(/[\u0591-\u05C7]/g, '').replace(/[״”“]/g, '"').replace(/[׳’`]/g, "'").replace(/-/g, ' ').replace(/\s+/g, ' ');
  return keepEdges ? t : ' ' + t.trim() + ' ';
}
const has = (t, kw) => kw.split('+').every(p => t.includes(norm(p, true)));
const byId = Object.fromEntries(tax.categories.map(c => [c.id, c]));

export function classify(task) {
  const t = norm(task);
  let cat = byId.general;
  for (const id of tax.priority) {
    const c = byId[id];
    if ((c.exclude || []).some(x => has(t, x))) continue;
    if (c.keywords.some(k => has(t, k))) { cat = c; break; }
  }
  const calm = cat.sensitive || tax.blocklist_jokes_when.some(b => has(t, b));
  return { id: cat.id, calm };
}

// sanity: priority covers all categories exactly once
const ids = tax.categories.map(c => c.id);
const missing = ids.filter(i => !tax.priority.includes(i)), extra = tax.priority.filter(i => !ids.includes(i));
if (missing.length || extra.length) console.log('PRIORITY MISMATCH', { missing, extra });

let ok = 0, sensLeak = 0, calmMiss = 0;
for (const x of tests) {
  const r = classify(x.task);
  const wantCalm = byId[x.category].sensitive || !!x.calm;
  const good = r.id === x.category;
  if (good) ok++;
  if (wantCalm && !r.calm) { (byId[x.category].sensitive ? sensLeak++ : calmMiss++); }
  if (!good || (wantCalm && !r.calm)) console.log(`✗ ${x.task}  → ${r.id}${r.calm ? ' (calm)' : ''}  expected ${x.category}${wantCalm ? ' (calm)' : ''}`);
}
console.log(`\naccuracy ${ok}/${tests.length} = ${(100 * ok / tests.length).toFixed(1)}%`);
console.log(`sensitive tasks NOT calm: ${sensLeak}; expected-calm (blocklist) misses: ${calmMiss}`);
process.exitCode = (ok / tests.length >= 0.95 && sensLeak === 0 && calmMiss === 0) ? 0 : 1;
