// The child role's status line, the fallback start for a copy that missed
// session.start (a reload, /clear), and warning about this terminal's
// other sub-agents at session.end (hc kills them itself; see below).

import type { EngineInterface } from 'claude-code';
import { orphaned, toast } from '../session/ctx';
import { isPolling, refresh, setStatus } from '../../ui/pane-poll';
import { ensureOwner, ctx, ready } from '../session/session';
import { findAgents } from './transport/transport';
import type { Role } from '../../domain/role';

let childShown = false; // this copy set the child's status line

// The child's status line: which home terminal it reports to.
export function childStatus($: EngineInterface, r: Role): void {
  if (r.kind !== 'child') return;
  childShown = true;
  setStatus($, `${r.self} → ${r.parent}`);
}

// A copy that missed session.start: the child's status line once, and the
// home role's poll.
export async function lazyStart($: EngineInterface): Promise<void> {
  const r = await ready($);
  if (r.kind === 'child' && !childShown) childStatus($, r);
  if (r.kind === 'home' && !isPolling()) await refresh($);
}

// hc already kills every `die_with_parent` child (the default; nothing
// here passes `--outlive-parent`) when this terminal exits, so there's no
// batch to build here. All that's left: a helper the agent started itself
// with `hc run` directly, not a manifest repo agent, is about to be killed
// along with everything else of this terminal — named here since that
// might not be expected.
async function warnOrphansOnSessionEnd($: EngineInterface): Promise<void> {
  const terminal = (await ensureOwner($)).terminal;
  if (!terminal) return;
  const c = await ctx($);
  if (typeof c === 'string') return;
  const list = (await findAgents($, c.transport)) ?? [];
  const extra = orphaned(list, c);
  if (extra.length) {
    toast(
      $,
      `home-repo: ${extra.length} other sub-agent(s) of this terminal will be killed with it too: ${extra.map((o) => `${o.name} (${o.address})`).join(', ')}; start one with hc run --outlive-parent to keep it running past this session`,
    );
  }
}

const KILL_ON: readonly string[] = ['prompt_input_exit', 'other', 'logout'];

// A real exit only: never on /clear or resume (the session goes on), nor on
// `unload` (the mod alone turned off; its agents keep working).
export async function endKillOnSessionEnd($: EngineInterface, reason: string): Promise<void> {
  if (!KILL_ON.includes(reason)) return;
  if ((await ready($)).kind !== 'home') return;
  await warnOrphansOnSessionEnd($).catch(() => undefined);
}
