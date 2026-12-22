// Developers (DESIGN.md 9.4, 9.5): connect your own agent to Overturned through
// Atlassian's MCP server, and run any read-only tool live, as yourself, through
// the same handler an MCP client or Rovo chat calls.
import { useState } from 'react';
import { invoke } from '@forge/bridge';
import { Action } from '../components/Action';
import { InfoButton } from '../components/InfoButton';
import type { InfoId } from '../copy/info';
import { ScrollX } from '../components/ScrollX';

const APP_ID = '7e4ee02b-1b7f-492c-8081-08848afc96ac';
const ENDPOINT = `https://mcp.atlassian.com/forge/${APP_ID}`;
const CLIENT_CONFIG = JSON.stringify({ mcpServers: { overturned: { url: ENDPOINT } } }, null, 2);

type Field = { name: string; label: string; hint: string; value: string; wide?: boolean };
type Tool = { name: string; title: string; what: string; fields: Field[] };

// The five tools the MCP server exposes, with inputs pre-filled from the sample desk.
const TOOLS: Tool[] = [
  { name: 'remediation-summary', title: 'Summarise remediation', what: 'Reversals, rule changes, batches, and what is waiting for a person.',
    fields: [{ name: 'since', label: 'Since', hint: 'YYYY-MM-DD, empty for 30 days', value: '' }] },
  { name: 'find-refused-on-rule', title: 'Find requests refused on a rule', what: 'Refused requests whose fields broke a rule, with each reason.',
    fields: [
      { name: 'rule', label: 'Rule', hint: 'Plain words or a rule id', value: 'client meals limit' },
      { name: 'category', label: 'Category', hint: 'Optional', value: '' },
      { name: 'limit', label: 'Limit', hint: '1 to 50', value: '5' },
    ] },
  { name: 'preview-redecision', title: 'Preview a re-decision', what: 'What a rule change would re-decide. Changes nothing.',
    fields: [
      { name: 'change', label: 'Rule change (JSON)', hint: 'rule, category, to, effectiveFrom', value: '{"rule":"submission_window_days","to":90,"effectiveFrom":"2026-10-01"}', wide: true },
      { name: 'asOf', label: 'As of', hint: 'YYYY-MM-DD', value: '2026-12-03' },
    ] },
  { name: 'get-batch', title: 'Get a remediation batch', what: 'One batch: its counts, approval state and rows with reasons.',
    fields: [{ name: 'batch', label: 'Batch', hint: 'B-2, or latest', value: 'latest' }] },
  { name: 'explain-request', title: 'Explain a request\'s outcome', what: 'Why one request was or was not reopened, with its history.',
    fields: [{ name: 'key', label: 'Request key', hint: 'For example OVT-169', value: 'OVT-169' }] },
];

type CallResult = { request: { tool: string; inputs: Record<string, string> }; ok: boolean; result?: unknown; error?: { code: string; message: string }; ms: number };

const STEPS: { info: InfoId; text: string }[] = [
  { info: 'dev.enable', text: 'A site or organization admin turns on Overturned\'s tools in Atlassian Administration: Apps, Sites, this site, Connected apps, Overturned.' },
  { info: 'dev.url', text: 'Add the server URL below to any MCP client that takes a remote server.' },
  { info: 'dev.signin', text: 'Sign in when the client asks, and choose this site. Your own Jira permissions apply to every call.' },
];

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

const copiedLine = (c: string) => (c.endsWith('-select') ? 'The clipboard is blocked in this frame. Select the text and copy it.'
  : ({ url: 'URL copied.', config: 'Config copied.', json: 'Response copied.' } as Record<string, string>)[c]);

export function Developers() {
  const [pick, setPick] = useState(TOOLS[0].name);
  const tool = TOOLS.find((t) => t.name === pick)!;
  const [values, setValues] = useState<Record<string, Record<string, string>>>(
    () => Object.fromEntries(TOOLS.map((t) => [t.name, Object.fromEntries(t.fields.map((f) => [f.name, f.value]))])),
  );
  const [running, setRunning] = useState(false);
  const [out, setOut] = useState<CallResult | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const run = async () => {
    setRunning(true); setFailed(null);
    const inputs = Object.fromEntries(Object.entries(values[pick]).filter(([, v]) => v.trim() !== ''));
    try { setOut((await invoke('liveCall', { tool: pick, inputs })) as CallResult); } catch (e) { setFailed(e instanceof Error ? e.message : String(e)); setOut(null); }
    setRunning(false);
  };
  const doCopy = async (what: string, text: string) => setCopied((await copy(text)) ? what : `${what}-select`);

  return (
    <div className="stack-lg">
      <section className="stack-md" aria-labelledby="h-dev">
        <h2 id="h-dev">Developers</h2>
        <p className="finding">Five read-only tools for your own agents, through Atlassian&apos;s MCP server.</p>
        <p className="measure">Tools read and preview. Approving and reopening stay with a person in Jira.</p>
      </section>

      <section className="stack-md" aria-labelledby="h-connect">
        <h3 id="h-connect">Connect your agent</h3>
        <ol className="dev-steps">
          {STEPS.map((s) => (
            <li key={s.info}><span>{s.text}</span> <InfoButton id={s.info} /></li>
          ))}
        </ol>
        <div className="dev-endpoint">
          <code className="key">{ENDPOINT}</code>
          <Action infoId="dev.copyUrl" onClick={() => doCopy('url', ENDPOINT)}>Copy URL</Action>
        </div>
        <div className="stack-sm">
          <p className="small subtle">Client config, for clients that read an <span className="key">mcpServers</span> block:</p>
          <pre className="code-block" tabIndex={0} role="region" aria-label="Client config">{CLIENT_CONFIG}</pre>
          <div><Action infoId="dev.copyConfig" onClick={() => doCopy('config', CLIENT_CONFIG)}>Copy config</Action></div>
        </div>
        {copied && !copied.startsWith('json') && <p className="small" role="status">{copiedLine(copied)}</p>}
      </section>

      <section className="stack-md" aria-labelledby="h-tools">
        <h3 id="h-tools">Tools</h3>
        <ScrollX label="Tools">
          <table className="table">
            <thead><tr><th scope="col">Tool</th><th scope="col">What it returns</th><th scope="col">Kind</th></tr></thead>
            <tbody>
              {TOOLS.map((t) => (
                <tr key={t.name}><td><span className="key">{t.name}</span></td><td>{t.what}</td><td className="nowrap">Read</td></tr>
              ))}
              <tr><td><span className="key">record-hearing-note</span></td><td>Saves a hearing note from Rovo chat on a batch. Rovo chat only, not on the MCP server.</td><td className="nowrap">Note</td></tr>
              <tr><td><span className="key">propose-rule</span></td><td>Writes the rule a waiting reversal needs, from the approver's answer in Rovo chat. A person confirms it on the Review screen. Rovo chat only.</td><td className="nowrap">Proposal</td></tr>
            </tbody>
          </table>
        </ScrollX>
      </section>

      <section className="stack-md" aria-labelledby="h-live">
        <h3 id="h-live">Live call</h3>
        <p className="measure">Runs a tool on this desk as you, through the handler your MCP client calls, with the same checks.</p>
        <div className="form-row">
          <label className="field">
            <span className="field-label">Tool</span>
            <select className="dev-select" value={pick} onChange={(e) => { setPick(e.target.value); setOut(null); setFailed(null); }}>
              {TOOLS.map((t) => <option key={t.name} value={t.name}>{t.title}</option>)}
            </select>
          </label>
          {tool.fields.map((f) => (
            <label key={f.name} className={`field${f.wide ? ' field-wide' : ''}`}>
              <span className="field-label dev-label">{f.label}<span className="subtle">({f.hint})</span></span>
              <input className="dev-input" value={values[pick][f.name]} spellCheck={false}
                onChange={(e) => setValues((v) => ({ ...v, [pick]: { ...v[pick], [f.name]: e.target.value } }))} />
            </label>
          ))}
          <Action infoId="dev.run" appearance="primary" onClick={run} isLoading={running}>Run live call</Action>
        </div>
        {failed && <p className="error-text" role="alert">{failed}</p>}
        {out && (
          <div className="stack-sm" aria-live="polite">
            <p className="small">
              {out.ok ? `Answered in ${(out.ms / 1000).toFixed(1)} s.` : `${out.error?.code}: ${out.error?.message}`} This is the handler your MCP client calls.
            </p>
            <div className="dev-json">
              <div className="stack-sm">
                <span className="field-label">Request</span>
                <pre className="code-block" tabIndex={0} role="region" aria-label="Request">{JSON.stringify(out.request, null, 2)}</pre>
              </div>
              <div className="stack-sm">
                <span className="field-label">Response</span>
                <pre className="code-block code-tall" tabIndex={0} role="region" aria-label="Response">{JSON.stringify(out.ok ? out.result : { error: out.error }, null, 2)}</pre>
              </div>
            </div>
            <div><Action infoId="dev.copyJson" onClick={() => doCopy('json', JSON.stringify(out.ok ? out.result : { error: out.error }, null, 2))}>Copy response</Action></div>
            {copied?.startsWith('json') && <p className="small" role="status">{copiedLine(copied)}</p>}
          </div>
        )}
      </section>
    </div>
  );
}
