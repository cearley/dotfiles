// The home/child system-prompt section (prompt.compose) and the one-line
// `home state: ...` context (prompt.submit), reset at /compact.

import type { On } from 'claude-code';
import { buildSection, commitStateLine, pendingStateLine, resetStateLine } from '../services/prompt-section';
import { lazyStart } from '../services/agents/child-lifecycle';

export function registerPromptHooks(on: On): void {
  // The home section, static for the session (prompt.ts).
  on('prompt.compose', async ($, e, next) => {
    const res = await next(e);
    const s = await buildSection($).catch(() => undefined);
    return s ? { ...res, sections: [...res.sections, s] } : res;
  });

  // One `home state: ...` line on the first prompt after it changes.
  on('prompt.submit', async ($, e, next) => {
    void lazyStart($).catch(() => undefined);
    if (e.command || e.isMeta) return next(e);
    const line = await pendingStateLine($);
    if (!line) return next(e);
    const res = await next({ ...e, context: [...(e.context ?? []), line] });
    if (res.drop === undefined) commitStateLine(line);
    return res;
  }).catch(($, e, next) => next(e));
  on('session.compact', async ($, e, next) => {
    const res = await next(e);
    resetStateLine();
    return res;
  }).catch(($, e, next) => next(e));
}
