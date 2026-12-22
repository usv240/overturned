// Structured logger. One JSON line per event, so `forge logs` can be searched
// by event name or by the correlation id (a reversal, batch or job id) that
// ties every step of one remediation together.
//
// Never log notes, names, emails or prompt text: log keys and counts only.

const APP_VERSION = process.env.OVERTURNED_VERSION ?? 'dev';

function write(level, evt, fields = {}) {
  const line = { app: 'overturned', v: APP_VERSION, level, evt, at: new Date().toISOString(), ...fields };
  const text = JSON.stringify(line);
  if (level === 'error') console.error(text);
  else if (level === 'warn') console.warn(text);
  else console.log(text);
}

export const log = {
  info: (evt, fields) => write('info', evt, fields),
  warn: (evt, fields) => write('warn', evt, fields),
  error: (evt, fields) => write('error', evt, fields),
};

// Times an async step and logs it with its duration.
export async function timed(evt, fields, fn) {
  const started = Date.now();
  try {
    const out = await fn();
    log.info(evt, { ...fields, ms: Date.now() - started });
    return out;
  } catch (e) {
    log.error(`${evt}.failed`, { ...fields, ms: Date.now() - started, error: String(e?.message ?? e).slice(0, 300) });
    throw e;
  }
}
