import type { EngineInterface } from 'claude-code';
import type { Repo } from '../../domain/manifest';
import { type OpenRequest, type Parsed, parseClose, parseOpen } from '../../domain/args';
import { type Agent, type Ctx, labeledOwned, orphaned, resolveTargets, toast } from '../session/ctx';
import { shellQuote } from '../../domain/path';
import { openSpaces } from '../agents/spaces';
import { openSubagents } from '../agents/subagents';
import { type TaskRef, commitTask, readTask, resolveTask } from '../task';
import { findAgents, killAgent } from '../agents/transport/transport';

// /home open, close, task and status: the commands and the model's tools
// both land here. Each returns the text the person and the model read.

// After the reply: S1 showed /add-dir can't run from inside a command.run
// hook (it would wait on the turn the hook holds), but runs from a timer;
// that also held live when the open tool ran mid-turn. The args are quoted
// as --dry-run prints them, so a path with a space stays one path. A failure
// is shown, not swallowed.
function queueAddDirs($: EngineInterface, dirs: string[]): void {
  if (!dirs.length) return;
  $.clock.after(300, () => {
    void (async () => {
      for (const d of dirs) {
        await $.command.run({ command: 'add-dir', args: shellQuote(d) }).catch((err: Error) => toast($, `/add-dir ${d} failed: ${err.message}`));
      }
    })();
  });
}

export async function homeOpen($: EngineInterface, ctx: Ctx, words: string[]): Promise<string> {
  const parsed = parseOpen(ctx.manifest, words);
  if ('error' in parsed) return parsed.error;
  return openRequest($, ctx, parsed.ok);
}

// Everything is validated before anything is written or started: targets,
// --as against Herdr, then the task file (read-only). The task is committed
// after the agents start, which already have its path in their prompt.
async function openRequest($: EngineInterface, ctx: Ctx, req: OpenRequest): Promise<string> {
  const t = await resolveTargets($, ctx, req.repos);
  if ('error' in t) return t.error;
  const lines: string[] = [];
  let as = req.as ?? ctx.manifest.defaults.as;
  if (!ctx.terminal && as !== 'dirs') {
    if (req.as === 'subagents') return `--as subagents needs Herdr (${ctx.noTerminal}); use --as dirs to add the repos to this session only`;
    lines.push(`not in Herdr (${ctx.noTerminal}): opening as dirs, not ${as}`);
    as = 'dirs';
  }
  let ref: TaskRef | undefined;
  if (req.task) {
    const r = await resolveTask($, ctx, req.task);
    if ('error' in r) return r.error;
    ref = r.ok;
  }
  for (const l of lines) toast($, l);
  const task = ref?.path ?? (await readTask($, ctx));
  if (ref && req.dryRun) lines.push(`would set the task file: ${ref.path}${ref.isNew ? ' (new)' : ''}`);
  let started: Agent[] = [];
  if (as === 'subagents') {
    const o = await openSubagents($, ctx, t.ok, task, req.dryRun);
    lines.push(...o.lines);
    started = o.started;
  }
  if (as === 'spaces') lines.push(...(await openSpaces($, ctx, t.ok, req.dryRun)));
  if (ref && !req.dryRun)
    lines.push(
      ...(await taskLines(
        $,
        ctx,
        ref,
        started.map((a) => a.name),
      )),
    );
  const dirs = t.ok.filter((x) => x.repo.addDir !== false).map((x) => x.dir);
  // Skip dirs the engine already has (another open, or the session's own cwd/add-dir).
  const already = new Set((await $.state.get({ plugin: 'engine', key: 'rules' } as const)).value?.directories.map((d) => d.path) ?? []);
  const toAdd = dirs.filter((d) => !already.has(d));
  for (const d of dirs)
    lines.push(already.has(d) ? `${d}: already added` : req.dryRun ? `would run: /add-dir ${shellQuote(d)}` : `/add-dir ${shellQuote(d)} (queued)`);
  if (!req.dryRun) queueAddDirs($, toAdd);
  return lines.join('\n');
}

// Agents this terminal may stop: every live child of it carrying the
// `home-repo=1` label (a renamed or removed manifest repo leaks none).
async function closable($: EngineInterface, ctx: Ctx): Promise<Agent[] | undefined> {
  const list = await findAgents($, ctx.transport);
  if (!list || !ctx.terminal) return undefined;
  return labeledOwned(list, ctx);
}

// `@orphans`: live children of this terminal that aren't a manifest repo
// agent (orphaned, ctx.ts) — a helper the agent started itself, never
// auto-killed at exit (register.ts endKill). This is where that exit
// notice's offer is actually taken up.
export async function homeClose($: EngineInterface, ctx: Ctx, words: string[]): Promise<string> {
  const closeOrphans = words.includes('@orphans');
  const rest = words.filter((w) => w !== '@orphans');
  if (!rest.length && !closeOrphans) return '/home close needs at least one repo, @all or @orphans';
  const parsed: Parsed<Repo[]> = rest.length ? parseClose(ctx.manifest, rest) : { ok: [] };
  if ('error' in parsed) return parsed.error;
  if (!ctx.terminal) return `not in Herdr (${ctx.noTerminal}); no sub-agents to close`;
  const all = rest.includes('@all');
  const mine = await closable($, ctx);
  if (!mine) return `${ctx.transport.id} ls failed; nothing closed`;
  const lines: string[] = [];
  const gone: string[] = [];
  const stop = async (label: string, a: Agent) => {
    if (await killAgent($, ctx.transport, a.address)) {
      gone.push(a.address);
      lines.push(`${label}: closed ${a.name} (${a.address})`);
    } else lines.push(`${label}: ${ctx.transport.id} kill ${a.address} failed`);
  };
  for (const r of parsed.ok) {
    const name = ctx.manifest.agentPrefix + r.name;
    const a = mine.find((x) => x.name === name);
    if (a) await stop(r.name, a);
    else lines.push(`${r.name}: ${name} is not open here`);
  }
  if (all) for (const a of mine.filter((x) => !gone.includes(x.address))) await stop(a.name, a);
  if (closeOrphans) {
    const list = await findAgents($, ctx.transport);
    const extra = list ? orphaned(list, ctx) : [];
    if (!extra.length) lines.push('no other sub-agents of this terminal');
    for (const a of extra) await stop(a.name, a);
  }
  return lines.join('\n');
}

async function taskLines($: EngineInterface, ctx: Ctx, ref: TaskRef | undefined, skip: string[] = []): Promise<string[]> {
  const told = await commitTask($, ctx, ref, skip);
  return [
    ref ? `task file: ${ref.path}${ref.isNew ? ' (created)' : ''}` : 'task file cleared',
    ...(told.length ? [`told ${told.join(', ')}: re-read task file: ${ref?.path ?? 'none'}`] : []),
  ];
}

export async function homeTask($: EngineInterface, ctx: Ctx, words: string[]): Promise<string> {
  const [arg, ...extra] = words;
  if (extra.length) return '/home task takes one <path>, new:<slug> or clear';
  if (arg === undefined) {
    const cur = await readTask($, ctx);
    return cur ? `task file: ${cur}` : 'no task file set (/home task <path> or new:<slug>)';
  }
  if (arg === 'clear') return (await taskLines($, ctx, undefined)).join('\n');
  const r = await resolveTask($, ctx, arg);
  if ('error' in r) return r.error;
  return (await taskLines($, ctx, r.ok)).join('\n');
}

export async function homeStatus($: EngineInterface, ctx: Ctx): Promise<string> {
  const cur = await readTask($, ctx);
  if (!ctx.terminal) return `${ctx.manifest.name}: not in Herdr (${ctx.noTerminal}); task ${cur ?? 'none'}`;
  const mine = await closable($, ctx);
  const open = mine ? mine.map((o) => `${o.name} (${o.address})`).join(', ') || 'none' : `? (${ctx.transport.id} ls failed)`;
  return `${ctx.manifest.name}: open ${open}; task ${cur ?? 'none'}; via ${ctx.transport.id}`;
}
