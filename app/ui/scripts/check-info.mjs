// test:info (DESIGN.md 12.4)
//  1. Atlaskit's Button is imported only by the wrapper components.
//  2. Every "i" entry: sentence case title, 1 or 2 sentences per field, under
//     240 characters, no emojis, no em or en dashes.
//  3. No hex colours in ui/src (tokens only).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'src');
const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } })(root);

const problems = [];
const WRAPPERS = ['components/Action.tsx'];
for (const f of files) {
  const rel = relative(root, f).replaceAll('\\', '/');
  const src = readFileSync(f, 'utf8');
  if (/from '@atlaskit\/button/.test(src) && !WRAPPERS.includes(rel)) problems.push(`${rel}: imports Atlaskit Button; use <Action infoId=...>`);
  if (/#[0-9a-fA-F]{3,8}\b/.test(src.replace(/&#\d+;/g, '')) && /\.(css|tsx?)$/.test(f) && !rel.startsWith('copy/')) {
    const m = src.match(/[:\s(]#[0-9a-fA-F]{3,8}\b/);
    if (m) problems.push(`${rel}: hex colour ${m[0].trim()}; use a token`);
  }
  if (/[—–]/.test(src)) problems.push(`${rel}: contains an em or en dash`);
}

// Normalise line endings: files edited on Windows may be CRLF.
const info = readFileSync(join(root, 'copy', 'info.ts'), 'utf8').replace(/\r\n/g, '\n');
const EMOJI = /\p{Extended_Pictographic}/u;
const entries = [...info.matchAll(/'([a-zA-Z.]+)':\s*\{([\s\S]*?)\n?\s*\},?\n/g)];
for (const [, id, body] of entries) {
  const get = (k) => body.match(new RegExp(`${k}:\\s*'((?:[^'\\\\]|\\\\.)*)'`))?.[1]?.replace(/\\'/g, "'");
  const title = get('title'); const what = get('what'); const why = get('why');
  if (!title || !what || !why) { problems.push(`info ${id}: missing title, what or why`); continue; }
  for (const [k, v] of Object.entries({ title, what, why })) {
    if (EMOJI.test(v)) problems.push(`info ${id}.${k}: emoji`);
    if (k !== 'title' && v.length > 240) problems.push(`info ${id}.${k}: ${v.length} characters (max 240)`);
    if (k !== 'title' && (v.match(/[.!?](\s|$)/g) ?? []).length > 2) problems.push(`info ${id}.${k}: more than 2 sentences`);
  }
  const words = title.split(' ');
  if (words.slice(1).some((w) => /^[A-Z][a-z]+$/.test(w)) && !id.startsWith('stack.') && !/Jira|Rovo|Forge|MCP/.test(title)) {
    problems.push(`info ${id}.title: "${title}" is not sentence case`);
  }
}

if (entries.length < 20) problems.push(`info registry parsed only ${entries.length} entries; check the parser`);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log(`info check passed: ${entries.length} entries, ${files.length} files`);
