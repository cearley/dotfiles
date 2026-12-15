// /home (command.run and its mcp__home-repo__* tool mirrors) and the home
// pane (ui.render, ui.close).

import type { On } from 'claude-code';
import { run as runHome } from '../services/home/home-command';
import { PANE, ensureStarted, getView, refresh } from '../ui/pane-poll';
import { ready } from '../services/session/session';
import { toolAnswer, toolFailed, toolWords } from '../services/home/tools';
import { drawPane } from '../ui/pane';

export function registerHomePane(on: On): void {
  on('command.run', { command: 'home' }, async ($, e) => {
    const [sub = '', ...rest] = e.args.trim().split(/\s+/).filter(Boolean);
    return { text: await runHome($, sub, rest) };
  });

  // The home pane. Drawn only in the home role, which alone opens it.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if ((await ready($)).kind !== 'home') return next(e);
    ensureStarted($);
    return drawPane($.ui.resolve(e), await getView($));
  }).catch(($, e, next) => next(e));
  // The person's close mark: stop the poll unless the status line needs it.
  on('ui.close', async ($, e, next) => {
    const res = await next(e);
    if (e.id === PANE && e.origin.kind === 'person') await refresh($, false).catch(() => undefined);
    return res;
  }).catch(($, e, next) => next(e));

  // The model's tools: each served by its exact name, allowed with no prompt.
  on('tool.run', { tool: 'mcp__home-repo__open' }, async ($, e) => toolAnswer(await runHome($, 'open', toolWords('open', e)))).catch(toolFailed);
  on('tool.run', { tool: 'mcp__home-repo__close' }, async ($, e) => toolAnswer(await runHome($, 'close', toolWords('close', e)))).catch(toolFailed);
  on('tool.run', { tool: 'mcp__home-repo__task' }, async ($, e) => toolAnswer(await runHome($, 'task', toolWords('task', e)))).catch(toolFailed);
  on('tool.check', { tool: /^mcp__home-repo__(open|close|task)$/ }, async ($, e, next) =>
    (await ready($)).kind === 'home' ? { decision: 'allow' } : next(e),
  ).catch(($, e, next) => (next.called ? next(e) : { decision: 'ask', reason: 'home-repo: its tool check failed' }));
}
