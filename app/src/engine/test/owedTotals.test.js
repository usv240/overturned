import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// The Evidence lead quotes these totals; they must match the labelled truth.
const here = dirname(fileURLToPath(import.meta.url));
const read = (...p) => JSON.parse(readFileSync(join(here, ...p), 'utf8'));
const desk = read('..', '..', 'seed', 'sampleDesk.json');
const truth = read('..', '..', 'seed', 'truth.json');
const totals = read('..', '..', '..', '..', 'evidence', 'spikes', 'owed-totals.json');

test('owed totals match the labelled truth of the four rule changes', () => {
  const byKey = new Map(desk.requests.map((r) => [r.key, r]));
  const keys = Object.values(truth).filter((t) => t.changes?.length).flatMap((t) => t.owed);
  assert.equal(keys.length, totals.owed);
  assert.equal(new Set(keys.map((k) => byKey.get(k).requester)).size, totals.people);
  assert.equal(Math.round(keys.reduce((a, k) => a + byKey.get(k).amount, 0) * 100) / 100, totals.usd);
});

test('the Home first-visit sentence matches S1: $640.00 reversed, 13 people owed $12,117.30', () => {
  const byKey = new Map(desk.requests.map((r) => [r.key, r]));
  const s1 = truth.S1;
  assert.equal(byKey.get(s1.reversed_request).amount, 640);
  assert.equal(new Set(s1.owed.map((k) => byKey.get(k).requester)).size, 13);
  assert.equal(Math.round(s1.owed.reduce((a, k) => a + byKey.get(k).amount, 0) * 100) / 100, 12117.3);
});
