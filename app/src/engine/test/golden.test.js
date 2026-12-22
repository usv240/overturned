// Golden figures from the labelled sample desk (evidence/spikes/TEST5-RESULTS.md).
// If the engine changes these, the published numbers change too: update the
// evidence file in the same commit, with the reason.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { redecideLanes } from '../redecide.js';

const here = dirname(fileURLToPath(import.meta.url));
const seedDir = join(here, '..', '..', '..', '..', 'seed');
const { policy_v1: policy, requests } = JSON.parse(readFileSync(join(seedDir, 'requests.json'), 'utf8'));
const scenarios = JSON.parse(readFileSync(join(seedDir, 'scenarios.json'), 'utf8'));
const truth = JSON.parse(readFileSync(join(seedDir, 'truth.json'), 'utf8'));

// [now a yes, of which truly owed, needs a person] per scenario.
const EXPECTED = {
  guardOff: { S1: [23, 19, 0], S2: [7, 6, 0], S3: [35, 34, 0], S4: [13, 13, 0] },
  guardOn: { S1: [19, 19, 4], S2: [6, 6, 1], S3: [34, 34, 1], S4: [13, 13, 0] },
  guardOnUnclearHeld: { S1: [19, 19, 4], S2: [6, 6, 1], S3: [34, 34, 1], S4: [13, 13, 0] },
};
const OPTS = { guardOff: { guard: false }, guardOn: { guard: true }, guardOnUnclearHeld: { guard: true, holdUnclear: true } };

for (const [mode, expected] of Object.entries(EXPECTED)) {
  test(`golden lanes, ${mode}`, () => {
    for (const s of scenarios) {
      const t = truth[s.id];
      if (!t.changes.length) continue;
      const { rows } = redecideLanes(requests, policy, { changes: t.changes, effective_from: t.effective_from },
        { key: s.reversed_request, reversed_on: s.reversed_on }, OPTS[mode]);
      const owed = new Set(t.owed);
      const yes = rows.filter((r) => r.lane === 'owed');
      const got = [yes.length, yes.filter((r) => owed.has(r.key)).length, rows.filter((r) => r.lane === 'held').length];
      assert.deepEqual(got, expected[s.id], `${mode} ${s.id}`);
      // Nothing truly owed is ever lost: it is in "Now a yes" or "Needs a person".
      const visible = new Set(rows.filter((r) => r.lane === 'owed' || r.lane === 'held').map((r) => r.key));
      for (const k of owed) assert.ok(visible.has(k), `${mode} ${s.id}: ${k} owed but not shown`);
    }
  });
}
