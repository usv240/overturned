// Day 6: the customer comment and the frozen list fingerprint.
import test from 'node:test';
import assert from 'node:assert/strict';
import { commentText, listHash, DEFAULT_COMMENT, BANNED_CUSTOMER_WORDS } from '../comment.js';

test('the default comment fills every variable and reads plainly', () => {
  const t = commentText(null, { key: 'OVT-64', change: 'Client meals limit: $500 to $750', effectiveFrom: '2026-09-01' });
  assert.equal(t, 'Your request OVT-64 has been reopened under the updated policy: Client meals limit: $500 to $750, effective 1 September 2026. The team that handles your request will complete it. You do not need to do anything.');
  assert.ok(!/[{}]/.test(t));
});

test('customer copy never says wrong, error or mistake', () => {
  assert.ok(!BANNED_CUSTOMER_WORDS.test(DEFAULT_COMMENT));
  assert.ok(BANNED_CUSTOMER_WORDS.test('We made a mistake.'));
});

test('a custom template is used as written', () => {
  assert.equal(commentText('Reopened {key} ({effectiveFrom}).', { key: 'X-1', change: 'c', effectiveFrom: null }), 'Reopened X-1 (now).');
});

test('the list fingerprint ignores order and changes with the list', () => {
  assert.equal(listHash(['A-2', 'A-1']), listHash(['A-1', 'A-2']));
  assert.notEqual(listHash(['A-1', 'A-2']), listHash(['A-1', 'A-3']));
  assert.match(listHash(['A-1']), /^[0-9a-f]{8}$/);
});
