// Lists every text of the site and checks the dictionaries: node scripts/strings.mjs [--list]
import { readFile, readdir } from 'node:fs/promises';
import { CITIES } from '../src/shared/rules.js';

const found = new Set(CITIES), root = new URL('../src/', import.meta.url);
for (const f of (await readdir(root, { recursive: true })).filter((f) => f.endsWith('.js') && !f.startsWith('i18n/'))) {
  const s = await readFile(new URL(f, root), 'utf8');
  for (const m of s.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)+)'/g)) found.add(m[1].replace(/\\'/g, "'"));
  for (const m of s.matchAll(/\bt\((?:n|\w+(?:\.\w+)*) === 1 \? '([^']+)' : '([^']+)'/g)) { found.add(m[1]); found.add(m[2]); }
  for (const m of s.matchAll(/\bt\(\{([^}]+)\}\[/g)) for (const x of m[1].matchAll(/: '([^']+)'/g)) found.add(x[1]);
  if (f.startsWith('scan/')) for (const m of s.matchAll(/new Error\((?:r\.why \|\| )?'([^']+)'/g)) found.add(m[1]);
  // Messages of the shared rules reach the screen through t(error.message).
  if (f.startsWith('shared/') || f.startsWith('data/')) for (const m of s.matchAll(/(?:new Problem\(\d+, |f\.\w+ (?:\?\?)?= |reason: |rooms: |email: |\?\? )(['`])([A-Z][^'`]{8,})\1/g)) found.add(m[2].replace('${LIMITS.rooms}', '8').replace('${LIMITS.open}', '20'));
}
for (const m of (await readFile(new URL('../server/app.mjs', import.meta.url), 'utf8')).matchAll(/new Problem\(\d+, '([^']+)'/g)) found.add(m[1]);
for (const n of ['Living room', 'Bedroom', 'Kitchen', 'Children’s room', 'Hall', 'Bathroom']) found.add(n);
const list = [...found];
if (process.argv.includes('--list')) console.log(list.join('\n'));
let bad = 0;
for (const l of ['uz', 'ru']) {
  const d = (await import(`../src/i18n/${l}.js`)).default, holes = (x) => (x.match(/\{\w+\}/g) ?? []).sort().join();
  const missing = list.filter((k) => !d[k]), extra = Object.keys(d).filter((k) => !found.has(k)), broken = Object.keys(d).filter((k) => holes(k) !== holes(d[k]));
  bad += missing.length + broken.length;
  if (process.argv.includes('--list')) continue;
  console.log(`${l}: ${Object.keys(d).length} texts, ${missing.length} missing, ${extra.length} unused, ${broken.length} with wrong {parts}`);
  for (const [n, v] of [['missing', missing], ['unused', extra], ['wrong parts', broken]]) for (const x of v) console.log(`  ${n}: ${x}`);
}
process.exitCode = bad && !process.argv.includes('--list') ? 1 : 0;
