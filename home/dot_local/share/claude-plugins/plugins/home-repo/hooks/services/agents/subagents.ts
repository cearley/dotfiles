import type { EngineInterface } from 'claude-code';
import { childArgv, childPrompt } from '../../domain/argv';
import { type Agent, type Ctx, type Target, agentBin, owned, toast } from '../session/ctx';
import { shellLine } from '../../domain/path';
import { modInstalledInProfile } from '../plugins';
import { findAgents, sendAgent, startAgent } from './transport/transport';

// --as subagents. Each repo agent is
// a transport child of this terminal named agentPrefix+repo. A live one this
// terminal owns is reused (that is also how a home session adopts its
// children after /clear or a resume); one owned by another terminal is
// skipped with a toast, and left out of every sibling list. Ownership is read
// from the transport's list; every repo agent is started with the
// `home-repo=1` label, which is all the ownership bookkeeping it needs.

export type Opened = { lines: string[]; up: Agent[]; started: Agent[] };

export async function openSubagents($: EngineInterface, ctx: Ctx, targets: Target[], task: string | undefined, dryRun: boolean): Promise<Opened> {
  const terminal = ctx.terminal as string;
  const m = ctx.manifest;
  const list = await findAgents($, ctx.transport);
  if (!list) return { lines: [`${ctx.transport.id} ls failed; --as subagents needs ${ctx.transport.id} on PATH`], up: [], started: [] };
  const before = owned(list, ctx);
  const foreign = (name: string) => list.some((t) => t.state === 'live' && t.name === name && t.parent !== terminal);
  const names = [...new Set([...targets.map((t) => m.agentPrefix + t.repo.name).filter((x) => !foreign(x)), ...before.map((o) => o.name)])];
  const lines: string[] = [];
  const up: Agent[] = [];
  const started: Agent[] = [];
  for (const { repo, dir, configDir } of targets) {
    const n = repo.name;
    const name = m.agentPrefix + n;
    // Only live terminals: finished ones keep their names.
    const live = list.find((t) => t.state === 'live' && t.name === name);
    if (live) {
      if (live.parent === terminal) {
        lines.push(`${n}: sub-agent ${name} (${live.address}) already running`);
        up.push({ name, address: live.address });
      } else {
        const liveElsewhere = live.parent && list.some((t) => t.address === live.parent && t.state === 'live');
        const msg = liveElsewhere
          ? `warning: ${n}: ${name} (${live.address}) belongs to terminal '${live.parent}' and reports there; skipped (stop it with: hc kill ${live.address})`
          : `warning: ${n}: ${name} (${live.address}) belonged to terminal '${live.parent ?? 'none'}', which is gone; free it with: hc kill ${live.address}, then open ${n} again`;
        lines.push(msg);
        toast($, msg);
      }
      continue;
    }
    const bin = await agentBin($, ctx, repo.agent ?? 'claude');
    if (!bin) {
      lines.push(`${n}: ${repo.agent ?? 'claude'} not on PATH; couldn't build the session command; skipped`);
      continue;
    }
    // The mod's own prompt.compose section is the source of truth in the
    // child (prompt.ts); argv only carries the rules too when the target
    // profile lacks the mod, checked here so that child still has them.
    const hasMod = await modInstalledInProfile($, configDir, ctx.home);
    const prompt = hasMod
      ? undefined
      : childPrompt({
          home: m.name,
          manifestPath: ctx.manifestPath,
          taskDir: m.taskDir,
          agentPrefix: m.agentPrefix,
          terminal,
          task,
          siblings: names.filter((x) => x !== name),
          anyMessaging: m.childMessaging === 'any',
        });
    const argv = childArgv({ path: ctx.path, configDir }, { parent: terminal, self: name, manifest: ctx.manifestPath }, bin, prompt);
    const spec = { name, cwd: dir, argv, labels: { 'home-repo': '1' } };
    lines.push(`${n}: starting sub-agent ${name}`);
    if (dryRun) {
      lines.push(`would run: ${shellLine(ctx.transport.startArgv(spec))}`);
      continue;
    }
    const res = await startAgent($, ctx.transport, spec);
    if ('error' in res) lines.push(`${n}: ${res.error}`);
    else {
      up.push({ name, address: res.address });
      started.push({ name, address: res.address });
    }
  }
  if (dryRun) return { lines, up, started };
  if (!up.length) lines.push('no sub-agent could be started or reused');
  // Children already running learn who their new siblings are.
  const open = [...new Set([...before.map((o) => o.name), ...up.map((a) => a.name)])];
  if (started.length) {
    for (const o of before) {
      await sendAgent($, ctx.transport, o.address, `sub-agents now open: ${open.filter((x) => x !== o.name).join(', ')}`);
    }
  }
  return { lines, up, started };
}
