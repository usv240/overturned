// check-copy (DESIGN.md 12.10): the words people read.
//
//  1. Every user-facing source (ui/src, the backend's customer and agent text,
//     the Rovo skills and the manifest) has no emojis and no em or en dashes.
//  2. Text a requester or customer reads never says "wrong", "error" or
//     "mistake": the reopen comment template, the decline-to-redress wording and
//     the portal-facing strings in src/engine/comment.js.
//  3. String literals in ui/src that a person reads never say "error" or
//     "mistake" either, and never "Items", "Records found" or "Status: OK"
//     (12.5 words of the trade). Identifiers, CSS classes and type names are
//     not copy and are skipped.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ui = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const app = join(ui, '..');
const files = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    if (['node_modules', 'dist', 'test'].includes(f)) continue;
    const p = join(d, f);
    statSync(p).isDirectory() ? walk(p) : files.push(p);
  }
};
walk(join(ui, 'src'));
walk(join(app, 'src'));
walk(join(app, 'skills'));
files.push(join(app, 'manifest.yml'));

const EMOJI = /\p{Extended_Pictographic}/u;
const DASH = /[–—]/;
const problems = [];
const rel = (f) => relative(app, f).replaceAll('\\', '/');

for (const f of files) {
  if (!['.ts', '.tsx', '.js', '.mjs', '.md', '.yml', '.json', '.css'].includes(extname(f))) continue;
  if (/seed\/(sampleDesk|quickDesk|scaleDesk|recordedAnswers)\.json$/.test(f)) continue; // constructed data, not copy
  const lines = readFileSync(f, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    if (EMOJI.test(line)) problems.push(`${rel(f)}:${i + 1}: emoji`);
    if (DASH.test(line)) problems.push(`${rel(f)}:${i + 1}: em or en dash`);
  });
}

// 2. Customer-facing text.
const customer = readFileSync(join(app, 'src', 'engine', 'comment.js'), 'utf8');
for (const m of customer.matchAll(/(['`])((?:\\.|(?!\1).)*)\1/g)) {
  if (/\b(wrong|error|mistakes?)\b/i.test(m[2])) problems.push(`src/engine/comment.js: customer text says "${m[2].match(/\b(wrong|error|mistakes?)\b/i)[0]}"`);
}

// 3. Copy in the UI: string literals and JSX text.
const BANNED_UI = [/\bmistakes?\b/i, /\bwrong\b/i, /\bItems\b/, /Records found/, /Status: OK/];
for (const f of files.filter((x) => x.includes(`${join('ui', 'src')}`) && /\.tsx?$/.test(x))) {
  const src = readFileSync(f, 'utf8');
  const texts = [
    ...[...src.matchAll(/'((?:\\.|[^'\\\n])*)'/g)].map((m) => m[1]),
    ...[...src.matchAll(/`((?:\\.|[^`\\])*)`/g)].map((m) => m[1]),
    ...[...src.matchAll(/>([^<>{}\n]*[A-Za-z][^<>{}\n]*)</g)].map((m) => m[1]),
  ];
  for (const t of texts) {
    if (!/\s/.test(t)) continue; // a single token: an identifier, class or key, not a sentence
    for (const re of BANNED_UI) if (re.test(t)) problems.push(`${rel(f)}: "${t.trim().slice(0, 60)}" uses ${re}`);
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`copy check passed: ${files.length} files`);
