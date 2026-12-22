// What Setup builds for the sample desk. Copied from the FIN desk that was
// built and measured on the demo site on 2026-12-08 (workflow read back from
// /rest/api/3/workflows/search), so a judge's site gets the same shape.

export const ISSUE_TYPE = { name: 'Expense claim', description: 'An expense claim on the Overturned sample desk' };
export const REQUEST_TYPE = {
  name: 'Claim an expense',
  description: 'Claim back money you spent for work.',
  helpText: 'Constructed sample request type for Overturned.',
};

// Custom fields. Keys are the engine's field names.
export const FIELDS = [
  { key: 'category', name: 'Expense category', type: 'select',
    options: ['Client meals', 'Lodging', 'Airfare', 'Home office equipment', 'Software', 'Training'] },
  { key: 'amount', name: 'Expense amount (USD)', type: 'float' },
  { key: 'expense_date', name: 'Expense date', type: 'datepicker' },
  { key: 'submitted', name: 'Submitted on', type: 'datepicker' },
  { key: 'receipt', name: 'Receipt attached', type: 'select', options: ['Yes', 'No'] },
  { key: 'preapproval_ref', name: 'Pre-approval reference', type: 'textfield' },
];

const P = 'com.atlassian.jira.plugin.system.customfieldtypes';
export const FIELD_TYPES = {
  select: { type: `${P}:select`, searcherKey: `${P}:multiselectsearcher` },
  float: { type: `${P}:float`, searcherKey: `${P}:exactnumber` },
  datepicker: { type: `${P}:datepicker`, searcherKey: `${P}:daterange` },
  textfield: { type: `${P}:textfield`, searcherKey: `${P}:textsearcher` },
};

// Statuses by role. Names are looked up on the site and reused when they exist.
export const STATUSES = {
  waiting: { name: 'Waiting for support', category: 'IN_PROGRESS' },
  approved: { name: 'Approved', category: 'IN_PROGRESS' },
  declined: { name: 'Declined', category: 'DONE' },
  redress: { name: 'Redress review', category: 'IN_PROGRESS' },
};

// Transitions. Ids are fixed so the app can find them; it still looks them up
// by name at runtime. "resolution" is a role, resolved to an id on the site.
export const TRANSITIONS = [
  { id: '1', name: 'Create', type: 'INITIAL', to: 'waiting', from: [] },
  { id: '11', name: 'Approve', to: 'approved', from: ['waiting'], resolution: 'done' },
  { id: '21', name: 'Decline', to: 'declined', from: ['waiting'], resolution: 'declined' },
  { id: '31', name: 'Approve on appeal', to: 'approved', from: ['declined'], resolution: 'done' },
  { id: '41', name: 'Open redress review', to: 'redress', from: ['declined'], resolution: 'clear' },
  { id: '51', name: 'Approve after redress', to: 'approved', from: ['redress'], resolution: 'done' },
  { id: '61', name: 'Uphold decline', to: 'declined', from: ['redress'], resolution: 'declined' },
];

export const PROJECT_TEMPLATE = 'com.atlassian.servicedesk:simplified-finance-service-desk';
