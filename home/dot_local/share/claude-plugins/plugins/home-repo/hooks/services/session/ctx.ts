import type { EngineInterface } from 'claude-code';
import type { HcTerminal } from '../../domain/hc';
import { type Manifest, type Repo, effectiveConfigDir, resolvePath } from '../../domain/manifest';
import { MANIFEST } from '../../domain/role';
import type { Parsed } from '../../domain/args';
import { sessionPath } from '../../domain/path';
import type { Owner } from './owner';
import { hcTransport } from '../agents/transport/hc-transport';
import { type Transport, pickTransport } from '../agents/transport/transport';

// What every /home subcommand needs, read from `$` once per call. Nothing is
// kept between calls: module variables don't survive /clear, so owned agents
// are always derived from the transport's list (owned(), below).

export type Ctx = {
  root: string;
  manifest: Manifest;
  manifestPath: string;
  home: string;
  work: string;
  terminal?: string; // HC_TERMINAL_ID, only when it is this session's (owner.ts)
  noTerminal: string; // why terminal is undefined, for messages
  configDir?: string;
  path: string;
  transport: Transport;
};

export type Target = { repo: Repo; dir: string; configDir?: string };

export type Agent = { name: string; address: string };

export async function makeCtx($: EngineInterface, root: string, manifest: Manifest, owner: Owner): Promise<Ctx> {
  const home = (await $.env.get('HOME')) ?? '';
  return {
    root,
    manifest,
    manifestPath: `${root}/${MANIFEST}`,
    home,
    work: resolvePath(manifest.workDir, root, home),
    terminal: owner.terminal,
    noTerminal: owner.why ?? '',
    configDir: (await $.env.get('CLAUDE_CONFIG_DIR')) || undefined,
    path: sessionPath((await $.env.get('PATH')) ?? '', await $.env.get('TMPDIR')),
    transport: await pickTransport($, hcTransport),
  };
}

async function stat($: EngineInterface, p: string) {
  return $.fs.stat(p, { resolve: true }).catch(() => undefined);
}

// Each repo's physical folder and effective
// CLAUDE_CONFIG_DIR. A missing folder, or a repo CLAUDE_CONFIG_DIR key that
// isn't a directory, refuses the whole open with the repo named.
export async function resolveTargets($: EngineInterface, ctx: Ctx, repos: Repo[]): Promise<Parsed<Target[]>> {
  const out: Target[] = [];
  for (const repo of repos) {
    const dir = resolvePath(repo.path, ctx.work, ctx.home);
    const s = await stat($, dir);
    if (s?.kind !== 'dir') return { error: `${dir} does not exist` };
    const configDir = effectiveConfigDir(repo, ctx.configDir, ctx.home);
    if (repo.CLAUDE_CONFIG_DIR && (await stat($, configDir as string))?.kind !== 'dir') {
      return { error: `${repo.name}: CLAUDE_CONFIG_DIR ${configDir} is not a directory` };
    }
    out.push({ repo, dir: s.realPath ?? dir, configDir });
  }
  return { ok: out };
}

// The agent program: a path as given, else the first file of that name on
// the cleaned PATH the child gets (ctx.path). A
// path with `=` is refused: `env` would read it as an assignment. $.fs.stat
// exposes no mode bits, so the exec bit isn't checked; a non-executable file
// fails at `hc run`.
export async function agentBin($: EngineInterface, ctx: Ctx, agent: string): Promise<string | undefined> {
  const candidates = agent.includes('/') ? [agent] : ctx.path.split(':').map((d) => `${d}/${agent}`);
  for (const c of candidates) {
    if (!c.includes('=') && (await stat($, c))?.kind === 'file') return c;
  }
  return undefined;
}

export type Owned = { repo: string; name: string; address: string };

// Live repo agents this terminal started: name = agentPrefix + a manifest
// repo, parent = this terminal.
export function owned(list: HcTerminal[], ctx: Ctx): Owned[] {
  const byName = new Map(ctx.manifest.repos.map((r) => [ctx.manifest.agentPrefix + r.name, r.name]));
  return list.flatMap((t) => {
    const repo = t.name && byName.get(t.name);
    return repo && t.state === 'live' && ctx.terminal && t.parent === ctx.terminal ? [{ repo, name: t.name as string, address: t.address }] : [];
  });
}

// Every live child of this terminal this mod started, whatever its name:
// every repo agent (and anything /home close @orphans has closed) carries
// the `home-repo=1` label from `hc run` time (hc-transport.ts), so this
// needs no separate bookkeeping and leaks none when the manifest is edited
// or broken mid-session.
export function labeledOwned(list: HcTerminal[], ctx: Ctx): Agent[] {
  return list.flatMap((t) =>
    t.state === 'live' && ctx.terminal && t.parent === ctx.terminal && t.labels?.['home-repo'] === '1' && t.name ? [{ name: t.name, address: t.address }] : [],
  );
}

// Live children of this terminal that aren't a manifest repo agent: a
// helper the home agent started itself (e.g. with `hc run` directly), not
// through /home open. It dies with the session too (hc's own
// die_with_parent cascade), same as every other sub-agent of this
// terminal; a user can close one early with /home close @orphans.
export function orphaned(list: HcTerminal[], ctx: Ctx): Agent[] {
  const names = new Set(ctx.manifest.repos.map((r) => ctx.manifest.agentPrefix + r.name));
  return list.flatMap((t) =>
    t.state === 'live' && ctx.terminal && t.parent === ctx.terminal && t.name && !names.has(t.name) ? [{ name: t.name, address: t.address }] : [],
  );
}

export function toast($: EngineInterface, text: string): void {
  try {
    $.ui.toast(text);
  } catch {
    // no UI (claude -p, tests): the command text says the same
  }
}
