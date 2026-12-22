// Shapes the resolvers return.
export type StepState = 'todo' | 'running' | 'done' | 'failed';

export type SetupStatus = {
  projectKey: string;
  preset: 'quick' | 'full';
  presetLabel: string;
  phase: 'build' | 'create' | 'decide' | 'verify' | 'done' | 'failed';
  steps: { name: string; label: string; state: StepState; detail?: string; ms?: number }[];
  created: number;
  decided: number;
  noted: number;
  total: number;
  errors: string[];
  errorCount: number;
  resolvedCount: number;
  fingerprint: { expected: string; got: string; match: boolean; read: number } | null;
  startedAt: string;
  finishedAt: string | null;
  updatedAt?: string;
};

export type Scenario = {
  id: string;
  reversedRequest: string;
  reversedOn: string;
  note: string;
  trick: boolean;
};

export type HomeData = {
  isAdmin: boolean;
  config: { projectKey: string; sample?: { seeded: boolean; preset: string } } | null;
  setup: SetupStatus | null;
  scenarios: Scenario[];
  waiting: { id: string; issueKey: string; summary: string; change: string | null; state: ReversalState; owed?: number; held?: number; detectedAt: string }[];
  scenarioStates: Record<string, { key: string | null; reversalId: string | null; state: ReversalState | null }>;
  aiSpend: { usd: number; calls: number };
  canBrowse?: boolean;
  lastBatch: LastBatch | null;
  anyApplied?: boolean;
  lastUsed: Record<string, string>;
};

// The newest batch, small, for Home (resolver "home").
export type LastBatch = {
  id: string; reversalId: string | null; change: string | null; state: Batch['state'];
  owed: number | null; reopened: number; total: number | null; approvedAt: string | null; finishedAt: string | null;
};

export type ReversalState ='detected' | 'proposing' | 'proposed' | 'needs_input' | 'needs_note' | 'no_rule' | 'failed_check'
  | 'awaiting_rule' | 'confirmed' | 'applied' | 'dismissed';

export type Change = { rule: string; category?: string; id?: string; from: number; to: number; text: string; own?: { label: string; op: 'min' | 'max'; unit?: string; category?: string } };

export type Reversal = {
  id: string; issueKey: string; summary: string | null; state: ReversalState; via: 'event' | 'sweep' | 'scenario'; scenarioId: string | null;
  detectedAt: string; reversedOn: string; fromStatus: string; toStatus: string;
  note: string | null; declineNote: string | null; question: string | null; problem: string | null; aiBlocked: string | null;
  ai: { model?: string; costUsd?: number; ms?: number; note?: string; promptVersion?: string } | null;
  proposalSource: 'model' | 'recorded' | 'person' | 'rovo' | null;
  proposal: { decision: string; why: string | null; effectiveFrom: string | null; changes: Change[] } | null;
  change: string | null;
  checks: { id: string; label: string; ok: boolean; detail: string | null }[] | null;
  request: { key: string; category: string; amount: number; expense_date: string; submitted: string; receipt: string; preapproval_ref: string } | null;
  history: { at: string; state: string; by: string }[];
  policyVersionAfter: number | null;
  batchId: string | null;
};

export type Lane = 'owed' | 'held' | 'notOwed' | 'handled';

export type BatchRow = {
  key: string; summary: string; requesterId?: string | null; requesterName: string | null; sampleRequester?: string | null; category: string | null; amount: number | null;
  submitted: string | null; expenseDate: string | null; lane: Lane; code: string; reason: string;
  before: string[]; after: string[]; guard: { sentence: string; kind: string }[] | null; declineNote: string | null;
  apply?: { state: 'queued' | 'running' | 'done' | 'skipped' | 'failed'; reason?: string; error?: string; commentId?: string };
};

export type Batch = {
  id: string; reversalId: string; reversedKey: string; state: 'building' | 'ready' | 'failed' | 'applying' | 'applied' | 'cancelled' | 'stopped';
  counts: Record<Lane, number> | null; rows: BatchRow[]; change?: string; effectiveFrom?: string | null;
  builtAt?: string; buildMs?: number; read?: { refused: number; approved: number }; jiraCalls?: number; error?: string;
  approvedAt?: string; approvedBy?: string; finishedAt?: string; cancelNote?: string; stopNote?: string; applyMs?: number;
  applied?: { done: number; skipped: number; failed: number; total: number }; cancelRequested?: { at: string } | null;
  frozen?: { keys: string[]; hash: string }; policyVersionBefore?: number; policyVersionAfter?: number;
  hearing?: HearingNote[];
};

export type HearingNote = { at: string; source: 'rovo' | 'app'; stance: 'for' | 'against' | 'conclusion'; text: string; suggestedHolds: string[] };

export type Policy = {
  version: number;
  category_limit: Record<string, number>;
  receipt_required_over: number;
  submission_window_days: number;
  training_preapproval_over: number;
  field_rules?: FieldRule[];
};

/** A rule the desk sets itself on one of its own fields (engine/policy.js). */
export type FieldRule = {
  id: string;
  label: string;
  field?: string;
  days?: { from: string; to: string };
  op: 'min' | 'max';
  limit: number;
  unit?: string;
  category?: string;
};
