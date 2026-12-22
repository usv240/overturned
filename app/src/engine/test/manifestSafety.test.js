import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Read the manifest as text: the checks are on module lists, not on full YAML.
const here = dirname(fileURLToPath(import.meta.url));
const manifest = readFileSync(join(here, '..', '..', '..', 'manifest.yml'), 'utf8').replace(/\r\n/g, '\n');

const block = (start, end) => manifest.slice(manifest.indexOf(start), manifest.indexOf(end, manifest.indexOf(start)));
const listAfter = (text, label) => {
  const lines = text.slice(text.indexOf(label) + label.length).split('\n').slice(1);
  const out = [];
  for (const l of lines) { const m = l.match(/^\s+- ([a-z-]+)\s*$/); if (!m) break; out.push(m[1]); }
  return out;
};
const actions = [...block('  action:\n', '  consumer:').matchAll(/- key: ([a-z-]+)[\s\S]*?actionVerb: ([A-Z]+)/g)].map((m) => ({ key: m[1], verb: m[2] }));

test('the MCP server exposes only read actions', () => {
  const mcp = listAfter(block('  rovo:mcp:', '  action:'), 'tools:');
  assert.equal(mcp.length, 5);
  for (const k of mcp) assert.equal(actions.find((a) => a.key === k)?.verb, 'GET', `${k} on MCP must be GET`);
});

test('the write actions are propose-rule and record-hearing-note only, and the agent has both', () => {
  const writes = actions.filter((a) => a.verb !== 'GET').map((a) => a.key).sort();
  assert.deepEqual(writes, ['propose-rule', 'record-hearing-note']);
  const agent = listAfter(block('  rovo:agent:', '  rovo:skill:'), '      actions:');
  for (const k of writes) assert.ok(agent.includes(k), `${k} on the agent`);
});

test('the agent prompt keeps confirming and approving with a person', () => {
  const prompt = block('  rovo:agent:', '  rovo:skill:');
  assert.match(prompt, /you cannot confirm a rule, approve a batch, reopen a request, change the policy or message a requester/);
  assert.match(prompt, /Never guess the value or the date/);
});
