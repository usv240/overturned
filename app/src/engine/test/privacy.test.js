// Personal data reporting: finding, erasing and refreshing stored account data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectIds, eraseIds, renameIds, toReport } from '../privacy.js';

const A = '557058:aaaaaaaa-1111-2222-3333-444444444444';
const B = '5b10ac8d82e05b22cc7d4ef5';
const C = 'qm:cccccccc-1111-2222-3333-444444444444';

const reversal = {
  id: 'rv:10001:200', actorId: A, confirmedBy: A, via: 'event',
  history: [{ at: 't', state: 'detected', by: 'event' }, { at: 't', state: 'confirmed', by: A }],
};
const rows = [
  { key: 'OVT-1', requesterId: B, requesterName: 'Ada Lovelace', person: { by: A, reason: 'checked' } },
  { key: 'OVT-2', requesterId: C, requesterName: 'Grace Hopper' },
];
const setup = { leadAccountId: A, requesterMap: { 'Ada Lovelace': B, 'Grace Hopper': C } };

test('collects account IDs from every field that holds one, and skips app labels', () => {
  assert.deepEqual([...collectIds(reversal)], [A]);
  assert.deepEqual([...collectIds(rows)].sort(), [A, B, C].sort());
  assert.deepEqual([...collectIds(setup)].sort(), [A, B, C].sort());
  assert.equal(collectIds({ by: 'app', startedBy: null, note: 'held by a person' }).size, 0);
});

test('a closed requester loses the ID and the cached name, and nothing else changes', () => {
  const r = eraseIds(rows, new Set([B]));
  assert.equal(r.changed, true);
  assert.equal(r.value[0].requesterId, null);
  assert.equal(r.value[0].requesterName, null);
  assert.equal(r.value[0].person.by, A);
  assert.deepEqual(r.value[1], rows[1]);
  assert.equal(rows[0].requesterId, B, 'the input is not mutated');
});

test('a closed approver is erased from history and person fields', () => {
  const r = eraseIds(reversal, new Set([A]));
  assert.equal(r.value.actorId, null);
  assert.equal(r.value.confirmedBy, null);
  assert.equal(r.value.history[1].by, null);
  assert.equal(r.value.history[0].by, 'event');
  assert.equal(collectIds(r.value).size, 0);
});

test('a closed account is dropped from the sample desk map', () => {
  const r = eraseIds(setup, new Set([C]));
  assert.deepEqual(r.value.requesterMap, { 'Ada Lovelace': B });
  assert.equal(r.value.leadAccountId, A);
});

test('a record with no closed account is reported unchanged', () => {
  const r = eraseIds(rows, new Set(['5b10ac8d82e05b22cc7d0000']));
  assert.equal(r.changed, false);
  assert.equal(r.value, rows);
});

test('an updated account gets its cached name refreshed', () => {
  const r = renameIds(rows, new Map([[C, 'Grace B. Hopper']]));
  assert.equal(r.changed, true);
  assert.equal(r.value[1].requesterName, 'Grace B. Hopper');
  assert.equal(r.value[0].requesterName, 'Ada Lovelace');
  assert.equal(renameIds(rows, new Map([[C, 'Grace Hopper']])).changed, false);
});

test('the report lists each account once with when it was stored', () => {
  const out = toReport(new Set([B, A]), { [A]: '2026-12-01T00:00:00Z' }, '2026-12-09T00:00:00Z');
  assert.deepEqual(out, [
    { accountId: A, updatedAt: '2026-12-01T00:00:00Z' },
    { accountId: B, updatedAt: '2026-12-09T00:00:00Z' },
  ]);
});
