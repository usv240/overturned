// Setup, "Use your own desk": map an existing service project's fields and
// statuses, read 50 refused requests through the mapping, set the policy, save.
// Reading changes nothing; only "Use this desk" writes the config.
import { useState } from 'react';
import SectionMessage from '@atlaskit/section-message';
import Textfield from '@atlaskit/textfield';
import { Action } from '../components/Action';
import { InfoButton } from '../components/InfoButton';
import { ScrollX } from '../components/ScrollX';
import { OwnRules, fromDrafts, toDraft, type DraftRule } from '../components/OwnRules';
import type { FieldRule } from '../types';
import { call } from '../hooks/useResolver';
import { count, plural, usd } from '../format';

type Desk = { serviceDeskId: string; projectId: string; projectKey: string; projectName: string };
type Field = { id: string; name: string; type: string; filled: number };
type Roles = 'category' | 'amount' | 'expense_date' | 'submitted' | 'receipt' | 'preapproval_ref';
type Mapping = {
  projectKey: string;
  fields: Partial<Record<Roles, string | null>>;
  statuses: { refused: string[]; approved: string[]; redress: string | null };
  values: { receiptYes: string };
};
type Schema = { projectKey: string; fields: Field[]; statuses: string[]; guess: Omit<Mapping, 'projectKey'>; sampled: number };
type Row = { key: string; summary: string; category: string | null; amount: number | null; expense_date: string | null; submitted: string | null; receipt: string };
type Preview = {
  problems: string[]; refusedCount?: number; approvedCount?: number;
  summary?: { read: number; complete: number; categories: { name: string; n: number }[]; empty: Record<string, number> };
  sample?: Row[]; redress?: { checked: boolean; reachable: boolean | null; from: string | null };
  current?: { category_limit?: Record<string, number>; receipt_required_over?: number; submission_window_days?: number; training_preapproval_over?: number; preapproval_category?: string; field_rules?: FieldRule[] } | null;
  extraFilled?: Record<string, number>;
  guardTerms?: string[] | null;
};

// Fields a rule of the desk's own can read under the engine's names.
const ENGINE_NUMBERS = [{ id: 'amount', name: 'Amount (mapped above)' }];
const ENGINE_DATES = [{ id: 'submitted', name: 'Submitted on (mapped above)' }, { id: 'expense_date', name: 'Expense date (mapped above)' }];
const ruleReads = (list: FieldRule[]) => [...new Set(list.flatMap((r) => (r.days ? [r.days.from, r.days.to] : [r.field ?? ''])).filter((x) => x && !['amount', 'submitted', 'expense_date'].includes(x)))];

const ROLES: { key: Roles; label: string; need: boolean; types: string[] }[] = [
  { key: 'category', label: 'Category', need: true, types: ['option', 'string', 'array'] },
  { key: 'amount', label: 'Amount', need: true, types: ['number', 'string'] },
  { key: 'submitted', label: 'Submitted on', need: true, types: ['date', 'datetime'] },
  { key: 'expense_date', label: 'Expense date', need: false, types: ['date', 'datetime'] },
  { key: 'receipt', label: 'Receipt', need: false, types: ['option', 'string', 'array'] },
  { key: 'preapproval_ref', label: 'Pre-approval reference', need: false, types: ['string'] },
];
const RULES = [
  ['receipt_required_over', 'Receipt needed over, $'],
  ['submission_window_days', 'Submission window, days'],
  ['training_preapproval_over', 'Pre-approval needed over, $'],
] as const;

const err = (e: unknown) => (e instanceof Error ? e.message : String(e));

function StatusPicks({ label, all, value, onChange }: { label: string; all: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="field">
      <legend className="field-label">{label}</legend>
      <div className="check-row">
        {all.map((s) => (
          <label key={s} className="radio">
            <input type="checkbox" checked={value.includes(s)} onChange={(e) => onChange(e.target.checked ? [...value, s] : value.filter((x) => x !== s))} />
            {s}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function OwnDesk({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [desks, setDesks] = useState<Desk[] | null>(null);
  const [schema, setSchema] = useState<Schema | null>(null);
  const [m, setM] = useState<Mapping | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [rules, setRules] = useState<Record<string, string>>({ receipt_required_over: '25', submission_window_days: '60', training_preapproval_over: '1000' });
  const [refCat, setRefCat] = useState('');
  const [own, setOwn] = useState<DraftRule[]>([]);
  const [terms, setTerms] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const run = async <T,>(name: string, fn: () => Promise<T>) => {
    setBusy(name); setProblem(null);
    try { return await fn(); } catch (e) { setProblem(err(e)); return null; } finally { setBusy(null); }
  };

  const start = async () => {
    setOpen(true);
    const d = await run('desks', () => call<Desk[]>('ownDeskChoices'));
    if (d) setDesks(d);
  };

  const pickDesk = async (projectKey: string) => {
    setSchema(null); setM(null); setPreview(null); setSaved(null);
    if (!projectKey) return;
    const s = await run('schema', () => call<Schema>('ownDeskSchema', { projectKey }));
    if (s) {
      setSchema(s);
      setM({ projectKey, fields: s.guess.fields, statuses: { refused: s.guess.statuses.refused, approved: s.guess.statuses.approved, redress: s.guess.statuses.redress }, values: s.guess.values });
    }
  };

  const check = async () => {
    if (!m) return;
    const extra = ruleReads(fromDrafts(own));
    const p = await run('preview', () => call<Preview>('ownDeskPreview', { mapping: { ...m, fields: { ...m.fields, ...(extra.length ? { extra } : {}) } } }));
    if (!p) return;
    setPreview(p);
    // Already this site's desk: start from the policy in force.
    const cur = p.current;
    const names = [...new Set([...(p.summary?.categories ?? []).map((c) => c.name), ...Object.keys(cur?.category_limit ?? {})])];
    setLimits((old) => Object.fromEntries(names.map((n) => [n, old[n] || (cur?.category_limit?.[n] != null ? String(cur.category_limit[n]) : '')])));
    if (cur) {
      setRules((old) => Object.fromEntries(RULES.map(([k]) => [k, cur[k] != null ? String(cur[k]) : old[k]])));
      setRefCat(cur.preapproval_category && cur.preapproval_category !== 'Training' ? cur.preapproval_category : '');
      if (cur.field_rules?.length && !own.length) setOwn(cur.field_rules.map(toDraft));
    }
    if (p.guardTerms?.length && !terms.trim()) setTerms(p.guardTerms.join(', '));
  };

  const save = async () => {
    if (!m) return;
    const policy = {
      category_limit: Object.fromEntries(Object.entries(limits).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, Number(v)])),
      ...Object.fromEntries(RULES.map(([k]) => [k, Number(rules[k])])),
      ...(refCat ? { preapproval_category: refCat } : {}),
      ...(own.length ? { field_rules: fromDrafts(own) } : {}),
    };
    const r = await run('save', () => call<{ projectKey: string; policyVersion: number; policyUnchanged: boolean }>('ownDeskSave', { mapping: { ...m, guardTerms: terms }, policy }));
    if (r) {
      setSaved(r.policyUnchanged
        ? `${r.projectKey} is this site's desk with the new mapping. The policy matches version ${r.policyVersion}, so it stays in force.`
        : `${r.projectKey} is now this site's desk, with policy version ${r.policyVersion}. Reversals on it are picked up from now on.`);
      onSaved();
    }
  };

  const setField = (role: Roles, id: string) => { setM((x) => (x ? { ...x, fields: { ...x.fields, [role]: id || null } } : x)); setPreview(null); };
  const setStatuses = (k: 'refused' | 'approved', v: string[]) => { setM((x) => (x ? { ...x, statuses: { ...x.statuses, [k]: v } } : x)); setPreview(null); };
  const s = preview?.summary;
  // Categories read, plus any the policy in force limits that the 50 did not include.
  const read = s?.categories ?? [];
  const cats = [...read, ...Object.keys(preview?.current?.category_limit ?? {}).filter((k) => !read.some((c) => c.name === k)).map((name) => ({ name, n: 0 }))];
  const limitCount = Object.values(limits).filter((v) => v.trim() !== '').length;
  const fieldName = new Map((schema?.fields ?? []).map((f) => [f.id, f.name]));
  const numberFields = [...ENGINE_NUMBERS, ...(schema?.fields ?? []).filter((f) => f.type === 'number' || f.type === 'string').map((f) => ({ id: f.id, name: f.name }))];
  const dateFields = [...ENGINE_DATES, ...(schema?.fields ?? []).filter((f) => f.type === 'date' || f.type === 'datetime').map((f) => ({ id: f.id, name: f.name }))];
  const filled = Object.entries(preview?.extraFilled ?? {});

  return (
    <section aria-labelledby="h-own" className="stack-md">
      <h2 id="h-own">Use your own desk <InfoButton id="own.section" /></h2>
      <p className="measure">
        Point Overturned at a service project you already run. Map its fields and statuses, check them on 50 of its refused requests,
        and set the policy those requests were decided under. Checking reads only; nothing changes until you press Use this desk.
      </p>

      {!open && <Action infoId="own.start" onClick={start} isLoading={busy === 'desks'}>Choose a service project</Action>}

      {open && desks && (
        <label className="field field-pick">
          <span className="field-label">Service project</span>
          <select className="select" defaultValue="" onChange={(e) => pickDesk(e.target.value)}>
            <option value="">Choose one</option>
            {desks.map((d) => <option key={d.projectKey} value={d.projectKey}>{d.projectName.includes(`(${d.projectKey})`) ? d.projectName : `${d.projectName} (${d.projectKey})`}</option>)}
          </select>
        </label>
      )}
      {busy === 'schema' && <p className="small subtle" role="status">Reading the project's fields and statuses.</p>}

      {schema && m && (
        <div className="stack-md">
          <h3>Fields <InfoButton id="own.fields" /></h3>
          <div className="form-row">
            {ROLES.map((r) => (
              <label key={r.key} className="field">
                <span className="field-label">{r.label}{r.need ? '' : ', optional'}</span>
                <select className="select" value={m.fields[r.key] ?? ''} onChange={(e) => setField(r.key, e.target.value)}>
                  <option value="">{r.need ? 'Choose a field' : 'Not on this desk'}</option>
                  {schema.fields.filter((f) => r.types.includes(f.type)).sort((a, b) => b.filled - a.filled).map((f) => <option key={f.id} value={f.id}>{f.name}{schema.sampled ? ` (${f.filled} of ${schema.sampled} filled)` : ''}</option>)}
                </select>
              </label>
            ))}
            {m.fields.receipt && (
              <label className="field">
                <span className="field-label">Receipt value that means yes</span>
                <Textfield value={m.values.receiptYes} width="small" aria-label="Receipt value that means yes"
                  onChange={(e) => { const v = (e.target as HTMLInputElement).value; setM((x) => (x ? { ...x, values: { receiptYes: v } } : x)); }} />
              </label>
            )}
          </div>

          <h3>Statuses <InfoButton id="own.statuses" /></h3>
          <StatusPicks label="Means refused" all={schema.statuses} value={m.statuses.refused} onChange={(v) => setStatuses('refused', v)} />
          <StatusPicks label="Means approved" all={schema.statuses} value={m.statuses.approved} onChange={(v) => setStatuses('approved', v)} />
          <label className="field field-pick">
            <span className="field-label">Reopened requests move to</span>
            <select className="select" value={m.statuses.redress ?? ''} onChange={(e) => { const v = e.target.value || null; setM((x) => (x ? { ...x, statuses: { ...x.statuses, redress: v } } : x)); setPreview(null); }}>
              <option value="">Choose a status</option>
              {schema.statuses.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </label>

          <div className="actions-row">
            <Action infoId="own.check" appearance="primary" onClick={check} isLoading={busy === 'preview'}>Check on 50 refused requests</Action>
          </div>
        </div>
      )}

      {preview?.problems?.length ? (
        <SectionMessage appearance="warning" title="A few choices are still needed">
          <ul className="errors">{preview.problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </SectionMessage>
      ) : null}

      {preview && s && (
        <div className="stack-md">
          <h3>What Overturned reads</h3>
          <p className="measure" role="status">
            {count(preview.refusedCount ?? 0)} refused and {count(preview.approvedCount ?? 0)} approved requests on {m?.projectKey}.
            {' '}Of the {plural(s.read, 'newest refused request')}, {count(s.complete)} {s.complete === 1 ? 'has' : 'have'} every field the engine needs
            {s.read > s.complete ? `; the rest are missing ${Object.entries(s.empty).filter(([, n]) => n).map(([k, n]) => `${k === 'submitted' ? 'submitted on' : k} (${n})`).join(', ')} and will sit in Not owed with that reason` : ''}.
          </p>
          {preview.redress?.checked && (
            preview.redress.reachable
              ? <p className="small subtle">A refused request can move from {preview.redress.from} to {m?.statuses.redress}, so reopening will work.</p>
              : <SectionMessage appearance="warning" title="Reopening needs a transition">
                  <p>The newest refused request is in {preview.redress.from} and has no transition to {m?.statuses.redress}. Add one to the workflow, or choose another status, before approving a batch.</p>
                </SectionMessage>
          )}
          {preview.sample && preview.sample.length > 0 && (
            <ScrollX label="Requests read through the mapping">
              <table className="table">
                <thead><tr><th scope="col">Request</th><th scope="col">Category</th><th scope="col" className="num">Amount</th><th scope="col">Expense date</th><th scope="col">Submitted</th><th scope="col">Receipt</th></tr></thead>
                <tbody>
                  {preview.sample.map((r) => (
                    <tr key={r.key}>
                      <td><span className="key">{r.key}</span> <span className="subtle truncate">{r.summary}</span></td>
                      <td>{r.category ?? '-'}</td><td className="num">{r.amount == null ? '-' : usd(r.amount)}</td>
                      <td className="nowrap">{r.expense_date ?? '-'}</td><td className="nowrap">{r.submitted ?? '-'}</td><td>{m?.fields.receipt ? r.receipt : 'not checked'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollX>
          )}

          <h3>Policy these requests were decided under <InfoButton id="own.policy" /></h3>
          {cats.length === 0 ? <p className="empty">No categories were read. Check the category field above.</p> : (
            <div className="form-row">
              {cats.map((c) => (
                <label key={c.name} className="field">
                  <span className="field-label">{c.name} limit, $</span>
                  <span className="small subtle">{count(c.n)} of the {count(s?.read ?? 0)} read</span>
                  <Textfield value={limits[c.name] ?? ''} width="small" inputMode="decimal" aria-label={`${c.name} limit in dollars`}
                    onChange={(e) => { const v = (e.target as HTMLInputElement).value; setLimits((x) => ({ ...x, [c.name]: v })); }} />
                </label>
              ))}
            </div>
          )}
          <div className="form-row">
            {RULES.filter(([k]) => (k !== 'receipt_required_over' || m?.fields.receipt) && (k !== 'training_preapproval_over' || m?.fields.preapproval_ref)).map(([k, label]) => (
              <label key={k} className="field">
                <span className="field-label">{label}</span>
                <Textfield value={rules[k]} width="small" inputMode="decimal" aria-label={label}
                  onChange={(e) => { const v = (e.target as HTMLInputElement).value; setRules((x) => ({ ...x, [k]: v })); }} />
              </label>
            ))}
            {m?.fields.preapproval_ref && cats.length > 0 && (
              <label className="field">
                <span className="field-label">Pre-approval applies to</span>
                <select className="select" value={refCat} onChange={(e) => setRefCat(e.target.value)}>
                  <option value="">Training</option>
                  {cats.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                </select>
              </label>
            )}
          </div>
          <p className="small subtle">A category left blank has no limit, so its requests are read as refused for another reason and stay in Not owed.</p>
          <OwnRules rules={own} onChange={setOwn} numberFields={numberFields} dateFields={dateFields} categories={cats.map((c) => c.name).filter((c) => (limits[c] ?? '').trim() !== '')}
            infoId="own.rules" addInfoId="own.addRule" removeInfoId="own.removeRule" />
          <label className="field grow">
            <span className="field-label">Other reasons this desk gives <InfoButton id="own.guardTerms" /></span>
            <span className="small subtle">Words, separated by commas, that mean a request was refused for something its fields do not show. A decline note with one of them is held for a person.</span>
            <textarea className="export-text terms-text" rows={2} value={terms} spellCheck={false} placeholder="contractor, lease, leaver, line manager, duplicate"
              onChange={(e) => setTerms(e.target.value)} aria-label="Other reasons this desk gives" />
          </label>
          {filled.length > 0 && (
            <p className="small subtle" role="status">
              Of the {plural(s?.read ?? 0, 'request')} read: {filled.map(([id, n]) => `${fieldName.get(id) ?? id} is filled on ${count(n)}`).join('; ')}.
              {' '}Changed a rule's field? Check on 50 refused requests again to read it.
            </p>
          )}
          <div className="actions-row">
            <Action infoId="own.save" appearance="primary" onClick={save} isLoading={busy === 'save'} isDisabled={limitCount === 0}>Use this desk</Action>
          </div>
        </div>
      )}

      {problem && <SectionMessage appearance="warning" title="That step did not finish"><p>{problem}</p></SectionMessage>}
      {saved && <SectionMessage appearance="success" title="Desk saved"><p>{saved}</p></SectionMessage>}
    </section>
  );
}
