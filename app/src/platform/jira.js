// Wrapper around requestJira with:
//   - JSON in and out, with the status kept for the caller
//   - retry on HTTP 429 and 503, honouring Retry-After, with backoff and jitter
//   - a per-run counter of calls and retries, for metrics and the Health screen
//
// Usage:
//   const j = jiraClient(api.asApp());
//   const res = await j.get(route`/rest/api/3/myself`);
//   const body = await j.json(route`...`, { method: 'POST', body: {...} });  // throws on non-2xx
import { log } from './log.js';

const H = { Accept: 'application/json', 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class JiraError extends Error {
  constructor(method, path, status, body) {
    super(`${method} ${path} -> ${status}: ${typeof body === 'string' ? body.slice(0, 300) : JSON.stringify(body).slice(0, 300)}`);
    this.status = status;
    this.body = body;
  }
}

export function jiraClient(requester, { maxRetries = 5, corr } = {}) {
  const stats = { calls: 0, retries429: 0, retries5xx: 0 };

  async function request(path, init = {}) {
    const method = init.method ?? 'GET';
    const options = { ...init, headers: { ...H, ...(init.headers ?? {}) } };
    if (options.body && typeof options.body !== 'string') options.body = JSON.stringify(options.body);

    for (let attempt = 0; ; attempt += 1) {
      stats.calls += 1;
      const res = await requester.requestJira(path, options);
      const retryable = res.status === 429 || res.status === 503;
      if (retryable && attempt < maxRetries) {
        if (res.status === 429) stats.retries429 += 1; else stats.retries5xx += 1;
        const header = Number(res.headers?.get?.('Retry-After'));
        const wait = Number.isFinite(header) && header > 0
          ? header * 1000
          : Math.min(60000, 2 ** attempt * 1000) + Math.floor(Math.random() * 500);
        log.warn('jira.retry', { corr, status: res.status, attempt, waitMs: wait, method });
        await sleep(wait);
        continue;
      }
      const text = await res.text();
      let body;
      try { body = text ? JSON.parse(text) : null; } catch { body = text; }
      return { ok: res.ok, status: res.status, body };
    }
  }

  return {
    stats,
    request,
    get: (path) => request(path),
    // Like request, but returns the body and throws JiraError on non-2xx.
    async json(path, init = {}) {
      const r = await request(path, init);
      if (!r.ok) throw new JiraError(init.method ?? 'GET', path?.value ?? String(path), r.status, r.body);
      return r.body;
    },
  };
}
