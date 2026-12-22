// Rules a desk sets itself (policy.field_rules): a number field at most or at
// least a limit, or the days between two date fields, optionally for one
// category. Used in Setup ("Use your own desk") and in the Sandbox. The engine
// checks every rule again before it is saved or run.
import Textfield from '@atlaskit/textfield';
import { Action } from './Action';
import { InfoButton } from './InfoButton';
import type { FieldRule } from '../types';

export type FieldChoice = { id: string; name: string };
// What the form holds: the limit as typed, so an empty box stays empty.
export type DraftRule = Omit<FieldRule, 'limit'> & { limit: string };

export const MAX_OWN_RULES = 5;
const DAYS = '__days__';

/** "device_age" from "Device age", unique among the other rules. */
export function draftId(label: string, others: string[]) {
  const base = (label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'r_$1').slice(0, 36)) || 'rule';
  let id = base;
  for (let i = 2; others.includes(id); i++) id = `${base}_${i}`;
  return id;
}

export const toDraft = (fr: FieldRule): DraftRule => ({ ...fr, limit: String(fr.limit) });

/**
 * The stored shape. A rule keeps the id it was saved with, so renaming it does
 * not break a reversal that names it; a new rule gets one from its name.
 * Problems are left to the engine's own check.
 */
export function fromDrafts(list: DraftRule[]): FieldRule[] {
  const ids: string[] = list.map((d) => d.id).filter(Boolean);
  return list.map((d) => {
    const id = d.id || draftId(d.label, ids);
    if (!d.id) ids.push(id);
    const { limit, field, days, unit, category, ...rest } = d;
    return {
      ...rest, id, limit: limit.trim() === '' ? NaN : Number(limit),
      ...(days ? { days } : { field }),
      ...(unit?.trim() ? { unit: unit.trim() } : {}),
      ...(category ? { category } : {}),
    } as FieldRule;
  });
}

type Props = {
  rules: DraftRule[];
  onChange: (rules: DraftRule[]) => void;
  numberFields: FieldChoice[];
  dateFields: FieldChoice[];
  categories: string[];
  infoId: 'own.rules' | 'sandbox.ownRules';
  addInfoId: 'own.addRule' | 'sandbox.addRule';
  removeInfoId: 'own.removeRule' | 'sandbox.removeRule';
};

export function OwnRules({ rules, onChange, numberFields, dateFields, categories, infoId, addInfoId, removeInfoId }: Props) {
  const set = (i: number, patch: Partial<DraftRule>) => onChange(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = () => onChange([...rules, {
    id: '', label: '', op: 'max', limit: '', unit: '',
    ...(numberFields[0] ? { field: numberFields[0].id } : { days: { from: dateFields[0]?.id ?? '', to: dateFields[1]?.id ?? '' } }),
  }]);
  const canDays = dateFields.length >= 2;
  const nothing = numberFields.length === 0 && !canDays;

  return (
    <div className="stack-sm">
      <h4 className="own-rules-title">Rules of your own <InfoButton id={infoId} /></h4>
      <p className="small subtle measure">
        A written threshold on any other field, such as hotel nights at most 3, or a device at least 36 months old.
        A request whose field is empty is never put in Now a yes by these rules.
      </p>
      {rules.map((r, i) => {
        const n = i + 1;
        return (
          <fieldset key={i} className="own-rule">
            <legend className="sr-only">Rule of your own {n}</legend>
            <div className="form-row">
              <label className="field">
                <span className="field-label">Name</span>
                <Textfield value={r.label} width="medium" aria-label={`Name of rule ${n}`} placeholder="Device age"
                  onChange={(e) => set(i, { label: (e.target as HTMLInputElement).value })} />
              </label>
              <label className="field">
                <span className="field-label">Reads</span>
                <select className="select" value={r.days ? DAYS : r.field ?? ''} aria-label={`Field rule ${n} reads`}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === DAYS) set(i, { field: undefined, days: { from: dateFields[0]?.id ?? '', to: dateFields[1]?.id ?? '' }, unit: r.unit || 'days' });
                    else set(i, { days: undefined, field: v });
                  }}>
                  {numberFields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  {canDays && <option value={DAYS}>Days between dates</option>}
                </select>
              </label>
              {r.days && (
                <>
                  <label className="field">
                    <span className="field-label">From</span>
                    <select className="select" value={r.days.from} aria-label={`Rule ${n}, days from`} onChange={(e) => set(i, { days: { ...r.days!, from: e.target.value } })}>
                      {dateFields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">To</span>
                    <select className="select" value={r.days.to} aria-label={`Rule ${n}, days to`} onChange={(e) => set(i, { days: { ...r.days!, to: e.target.value } })}>
                      {dateFields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                  </label>
                </>
              )}
              <label className="field">
                <span className="field-label">Must be</span>
                <select className="select" value={r.op} aria-label={`Rule ${n} must be`} onChange={(e) => set(i, { op: e.target.value as 'min' | 'max' })}>
                  <option value="max">At most</option>
                  <option value="min">At least</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Limit</span>
                <Textfield value={r.limit} width="xsmall" inputMode="decimal" aria-label={`Limit of rule ${n}`}
                  onChange={(e) => set(i, { limit: (e.target as HTMLInputElement).value })} />
              </label>
              <label className="field">
                <span className="field-label">Unit</span>
                <Textfield value={r.unit ?? ''} width="small" aria-label={`Unit of rule ${n}`} placeholder="months"
                  onChange={(e) => set(i, { unit: (e.target as HTMLInputElement).value })} />
              </label>
              <label className="field">
                <span className="field-label">Applies to</span>
                <select className="select" value={r.category ?? ''} aria-label={`Rule ${n} applies to`} onChange={(e) => set(i, { category: e.target.value || undefined })}>
                  <option value="">Every category</option>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <div className="field field-end">
                <Action infoId={removeInfoId} appearance="subtle" label={`Remove rule ${n}`} onClick={() => onChange(rules.filter((_, j) => j !== i))}>Remove</Action>
              </div>
            </div>
          </fieldset>
        );
      })}
      {nothing
        ? <p className="small subtle">This desk has no other number or date fields to set a rule on.</p>
        : rules.length < MAX_OWN_RULES && <div className="actions-row"><Action infoId={addInfoId} onClick={add}>Add a rule of your own</Action></div>}
    </div>
  );
}
