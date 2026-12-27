// node app/nags/check_bank.mjs <bank-file.json> [--samples]
// Validates structure, placeholders, gender syntax, lengths; renders every line with real tasks.
import { readFileSync } from 'node:fs';
const file = process.argv[2] || new URL('bank.json', import.meta.url).pathname;
const samples = process.argv.includes('--samples');
const dir = new URL('.', import.meta.url);
const bank = JSON.parse(readFileSync(file, 'utf8'));
const tax = JSON.parse(readFileSync(new URL('taxonomy.json', dir), 'utf8'));
const tests = JSON.parse(readFileSync(new URL('test_tasks.json', dir), 'utf8')).tasks;
const byId = Object.fromEntries(tax.categories.map(c => [c.id, c]));

const KEYS = { first: 'levels', snoozeAck: 3, snooze: [4, 3], done: 3, notnow: 3, senderSnooze: 4, senderDone: 3, senderNotnow: 3, senderStuck: 3, escalation: [5, 2], sheet: 3 };
const errs = [], warns = [];
const render = (tpl, c) => tpl
  .replace(/\{R:([^|{}]*)\|([^{}]*)\}/g, (_, m, f) => (c.r === 'f' ? f : m))
  .replace(/\{S:([^|{}]*)\|([^{}]*)\}/g, (_, m, f) => (c.s === 'f' ? f : m))
  .replace(/\{name\}/g, c.name).replace(/\{sender\}/g, c.sender).replace(/\{task\}/g, c.task).replace(/\{n\}/g, '3')
  .replace(/\s+([.,!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();

function checkLine(cat, key, line) {
  const where = `${cat}.${key}`;
  if (typeof line !== 'string' || !line.trim()) { errs.push(`${where}: empty line`); return; }
  const stripped = line.replace(/\{R:[^|{}]*\|[^{}]*\}|\{S:[^|{}]*\|[^{}]*\}|\{name\}|\{sender\}|\{task\}|\{n\}/g, '');
  if (/[{}]/.test(stripped)) errs.push(`${where}: bad placeholder in "${line}"`);
  if (/[a-zA-Z]{3,}/.test(stripped)) warns.push(`${where}: latin text in "${line}"`);
  if (cat === 'private_intimate' && line.includes('{task}')) errs.push(`${where}: private line uses {task}`);
  if (/^sender/.test(key) && /\{R:[^}]*\}/.test(line) === false && /\{name\}/.test(line) === false && !['senderStuck'].includes(key)) warns.push(`${where}: sender line does not mention the recipient`);
  const r = render(line, { r: 'f', s: 'm', name: 'נעמה', sender: 'יוסי', task: 'להוריד את הפח' });
  if (r.length > 140) warns.push(`${where}: long (${r.length}) "${r}"`);
}

const cats = Object.keys(bank);
for (const cat of cats) {
  if (cat !== 'calm' && !byId[cat]) warns.push(`${cat}: not a taxonomy category`);
  const sens = cat === 'calm' || byId[cat]?.sensitive;
  const min = sens ? 2 : null;
  for (const [key, spec] of Object.entries(KEYS)) {
    const v = bank[cat][key];
    if (v == null) { errs.push(`${cat}: missing key ${key}`); continue; }
    if (spec === 'levels') {
      for (const lvl of ['gentle', 'classic', 'dramatic']) {
        const l = v[lvl];
        if (!Array.isArray(l) || l.length < (min || 4)) errs.push(`${cat}.first.${lvl}: need ≥${min || 4}`);
        (l || []).forEach(x => checkLine(cat, `first.${lvl}`, x));
      }
    } else if (Array.isArray(spec)) {
      if (!Array.isArray(v) || v.length !== spec[0]) { errs.push(`${cat}.${key}: need ${spec[0]} levels`); continue; }
      v.forEach((l, i) => {
        if (!Array.isArray(l) || l.length < (min || spec[1])) errs.push(`${cat}.${key}[${i}]: need ≥${min || spec[1]}`);
        (l || []).forEach(x => checkLine(cat, `${key}[${i}]`, x));
      });
    } else {
      if (!Array.isArray(v) || v.length < (min || spec)) errs.push(`${cat}.${key}: need ≥${min || spec}`);
      (v || []).forEach(x => checkLine(cat, key, x));
    }
  }
}

if (samples) {
  for (const cat of cats) {
    const tasks = tests.filter(t => t.category === cat).slice(0, 2).map(t => t.task);
    if (!tasks.length) tasks.push('להוריד את הפח');
    console.log(`\n== ${cat} ==`);
    const b = bank[cat];
    const all = [...Object.values(b.first || {}).flat(), ...(b.snooze || []).flat(), ...(b.done || []), ...(b.notnow || []), ...(b.senderSnooze || []), ...(b.escalation || []).flat()];
    for (const tpl of all.slice(0, 40)) {
      console.log(' m:', render(tpl, { r: 'm', s: 'f', name: 'טוהר', sender: 'הודיה', task: tasks[0] }));
      console.log(' f:', render(tpl, { r: 'f', s: 'm', name: 'הודיה', sender: 'טוהר', task: tasks[tasks.length - 1] }));
    }
  }
}
console.log(`categories: ${cats.length}`);
console.log(`errors: ${errs.length}`); errs.slice(0, 80).forEach(e => console.log('  ERR', e));
console.log(`warnings: ${warns.length}`); warns.slice(0, 40).forEach(e => console.log('  warn', e));
process.exitCode = errs.length ? 1 : 0;
