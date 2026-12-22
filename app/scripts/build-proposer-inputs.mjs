// Writes one proposer input per reversal scenario to ../seed/proposer/<id>.input.txt
// Usage: node scripts/build-proposer-inputs.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PROPOSER_SYSTEM_PROMPT, proposerInput } from '../src/engine/proposal.js';

const here = dirname(fileURLToPath(import.meta.url));
const seedDir = join(here, '..', '..', 'seed');
const outDir = join(seedDir, 'proposer');
mkdirSync(outDir, { recursive: true });

const { policy_v1: policy, requests } = JSON.parse(readFileSync(join(seedDir, 'requests.json'), 'utf8'));
const scenarios = JSON.parse(readFileSync(join(seedDir, 'scenarios.json'), 'utf8'));

export const SCHEMA = {
  category: { type: 'select', options: Object.keys(policy.category_limit) },
  amount: { type: 'number', unit: 'USD' },
  expense_date: { type: 'date' },
  submitted: { type: 'date', note: 'date the request was raised' },
  receipt: { type: 'select', options: ['Yes', 'No'] },
  preapproval_ref: { type: 'text', note: 'training pre-approval reference, may be empty' },
  description: { type: 'text' },
};

for (const s of scenarios) {
  const r = requests.find((x) => x.key === s.reversed_request);
  const { decline_note: declineNote, status, ...fields } = r;
  const text = `SYSTEM PROMPT\n=============\n${PROPOSER_SYSTEM_PROMPT}\n\nUSER MESSAGE\n============\n${proposerInput({
    schema: SCHEMA, policy, request: fields, declineNote, approverNote: s.approver_note, reversedOn: s.reversed_on,
  })}\n`;
  writeFileSync(join(outDir, `${s.id}.input.txt`), text);
}
console.log(`wrote ${scenarios.length} inputs to ${outDir}`);
