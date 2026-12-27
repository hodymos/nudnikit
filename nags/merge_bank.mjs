// node app/nags/merge_bank.mjs  -> merges bank_a/b/c.json into bank.json
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const dir = new URL('.', import.meta.url);
const out = {};
for (const f of ['bank_a.json', 'bank_b.json', 'bank_c.json']) {
  const p = new URL(f, dir);
  if (!existsSync(p)) { console.log('missing', f); continue; }
  Object.assign(out, JSON.parse(readFileSync(p, 'utf8')));
}
writeFileSync(new URL('bank.json', dir), JSON.stringify(out, null, 1));
console.log('merged categories:', Object.keys(out).length);
