// plugin.register, session.start and session.end: this session's role,
// manifest policy and pane poll start and stop here.

import type { On } from 'claude-code';
import { childStatus, endKillOnSessionEnd } from '../services/agents/child-lifecycle';
import { endPoll, refresh } from '../ui/pane-poll';
import { loaded, warnDevPlugins } from '../services/plugins';
import { resetStateLine } from '../services/prompt-section';
import { ready, resetSession } from '../services/session/session';
import { registerTools } from '../services/home/tools';

export function registerSessionLifecycle(on: On): void {
  on('plugin.register', async ($, e, next) => {
    loaded.set(e.root, { name: e.name, provenance: e.provenance });
    return next(e);
  }).catch(($, e, next) => next(e));

  on('session.start', async ($, e, next) => {
    resetSession();
    resetStateLine();
    const r = await ready($);
    // Off because disabled: register nothing. Off for want of a manifest: only
    // /home, so /home init can make this a home repo.
    if (r.kind !== 'off' || r.why !== 'HOME_REPO_DISABLE=1') {
      await $.command.register({
        name: 'home',
        description: 'Home repo: open, close and list the repos this repo coordinates',
        argumentHint: 'open|close|task|status|list|init',
      });
    }
    if (r.kind === 'home') {
      await registerTools($);
      await warnDevPlugins($).catch(() => undefined);
      // After a second: right after launch `hc get` may not show this
      // process yet, so the terminal check would refuse it (ensureOwner).
      $.clock.after(1000, () => void refresh($).catch(() => undefined));
    }
    childStatus($, r);
    return next(e);
  });

  // A real exit only: never on /clear or resume (the session goes on), nor
  // on `unload` (the mod alone turned off; its agents keep working). hc
  // kills this terminal's sub-agents itself; this only warns about any that
  // aren't a manifest repo agent, since that might not be expected.
  on('session.end', async ($, e, next) => {
    // Every reason: the copy a /clear leaves behind stops ticking, and a
    // refresh still in flight (a newer seq) doesn't start it again.
    endPoll();
    if (e.reason === 'clear') resetStateLine();
    await endKillOnSessionEnd($, e.reason);
    return next(e);
  });
}
