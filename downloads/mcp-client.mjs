// Plain MCP client for a Forge app's rovo:mcp tools on mcp.atlassian.com.
// Usage: node mcp-client.mjs <name> <appUuid> <toolSubstring> '<json args>'   (set BRIEF=1 to trim long answers)
// Needs: npm i @modelcontextprotocol/sdk. The first run writes a sign-in link to auth-url-<name>.txt; open it, accept, and the run continues.
// Sign-in state (client registration, tokens) is kept in state-<name>.json beside this file and never printed.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [name, appId, toolPart, argsJson = '{}'] = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const stateFile = path.join(here, `state-${name}.json`);
const authUrlFile = path.join(here, `auth-url-${name}.txt`);
const PORT = 8765;
const REDIRECT = `http://localhost:${PORT}/callback`;
const load = () => (fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {});
const save = (patch) => fs.writeFileSync(stateFile, JSON.stringify({ ...load(), ...patch }));

const provider = {
  get redirectUrl() { return REDIRECT; },
  get clientMetadata() {
    return { client_name: 'MCP demo client', redirect_uris: [REDIRECT], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
  },
  clientInformation: () => load().client,
  saveClientInformation: (client) => save({ client }),
  tokens: () => load().tokens,
  saveTokens: (tokens) => save({ tokens }),
  redirectToAuthorization: (url) => { fs.writeFileSync(authUrlFile, url.toString()); console.log('SIGN-IN NEEDED: open the URL in auth-url file'); },
  saveCodeVerifier: (codeVerifier) => save({ codeVerifier }),
  codeVerifier: () => load().codeVerifier,
};

const waitForCode = () => new Promise((resolve, reject) => {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, REDIRECT);
    if (u.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
    const code = u.searchParams.get('code');
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(code ? 'Signed in. You can close this tab.' : 'No code received.');
    server.close();
    code ? resolve(code) : reject(new Error('no code: ' + (u.searchParams.get('error') || 'unknown')));
  });
  server.listen(PORT);
  setTimeout(() => { server.close(); reject(new Error('timed out waiting for sign-in')); }, 10 * 60 * 1000);
});

const url = new URL(`https://mcp.atlassian.com/forge/${appId}`);
const connect = async () => {
  const client = new Client({ name: 'mcp-demo-client', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(url, { authProvider: provider }));
  return client;
};

let client;
try {
  client = await connect();
} catch (e) {
  if (!(e instanceof UnauthorizedError)) throw e;
  const code = await waitForCode();
  const t = new StreamableHTTPClientTransport(url, { authProvider: provider });
  await t.finishAuth(code);
  client = await connect();
}

const { tools } = await client.listTools();
console.log(`Server: ${url.href}`);
console.log('Tools:');
for (const t of tools) console.log(`  ${t.name}`);
const tool = tools.find((t) => t.name.includes(toolPart));
if (!tool) { console.log(`No tool matching ${toolPart}`); process.exit(2); }
console.log(`\nCalling ${tool.name} with ${argsJson}`);
const res = await client.callTool({ name: tool.name, arguments: JSON.parse(argsJson) });
const text = (res.content || []).map((c) => c.text ?? '').join('\n');
fs.writeFileSync(path.join(here, `result-${name}.txt`), text);
// BRIEF=1 trims long arrays and strings so the answer fits on one screen (for recording).
const trim = (v) => Array.isArray(v) ? [...v.slice(0, 3).map(trim), ...(v.length > 3 ? [`... ${v.length - 3} more`] : [])]
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x)]))
  : typeof v === 'string' && v.length > 90 ? v.slice(0, 90) + '...' : v;
let shown = text;
if (process.env.BRIEF) { try { shown = JSON.stringify(trim(JSON.parse(text)), null, 2); } catch { /* not JSON */ } }
console.log(shown.length > 4000 ? shown.slice(0, 4000) + '\n...' : shown);
await client.close();
