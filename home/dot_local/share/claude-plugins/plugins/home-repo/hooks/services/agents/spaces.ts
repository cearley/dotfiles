import type { EngineInterface } from 'claude-code';
import { spaceArgv } from '../../domain/argv';
import { type Ctx, type Target, agentBin } from '../session/ctx';
import { shellLine } from '../../domain/path';

// --as spaces. Local spaces are matched
// by the real folder of their terminals (`hc get`), not by space name:
//   - a space with a Claude agent in the repo: left alone
//   - a space with only a shell in the repo: gets an unfocused Claude tab
//   - no space with a terminal in the repo: a new unfocused space
// Only `hc get` is trusted: herdr-app's space folder and `app` label can be
// stale. A terminal counts as Claude if hc reports claude-code, or its
// foreground argv names claude or hcom.

type Layout = { spaces: { id: string; name: string; machine?: string | null; tabs?: { terminals?: { terminal: string }[] }[] }[] };
type Seen = { space: string; isClaude: boolean; cwd: string };
type HcGet = { status?: { app?: string } | null; foreground?: { cwd?: string; argv?: string[] } };

async function json<T>($: EngineInterface, argv: string[]): Promise<T | undefined> {
  const run = await $.process.run(argv).catch(() => undefined);
  if (!run || run.exitCode !== 0) return undefined;
  try {
    return JSON.parse(run.stdout) as T;
  } catch {
    return undefined;
  }
}

async function snapshot($: EngineInterface, layout: Layout): Promise<Seen[]> {
  const seen: Seen[] = [];
  for (const s of layout.spaces) {
    if (s.machine != null) continue;
    for (const term of (s.tabs ?? []).flatMap((t) => t.terminals ?? [])) {
      const g = await json<HcGet>($, ['hc', 'get', term.terminal]);
      const cwd = g?.foreground?.cwd;
      if (!cwd) continue;
      const bins = (g.foreground?.argv ?? []).map((a) => a.split('/').pop());
      seen.push({ space: s.id, isClaude: g.status?.app === 'claude-code' || bins.some((b) => b === 'claude' || b === 'hcom'), cwd });
    }
  }
  return seen;
}

// Run a Herdr command, or print it under --dry-run. A failure is reported
// and the rest carry on.
async function herdrDo($: EngineInterface, argv: string[], dryRun: boolean): Promise<string | undefined> {
  if (dryRun) return `would run: ${shellLine(argv)}`;
  const run = await $.process.run(argv).catch((err: Error) => ({ exitCode: -1, stdout: '', stderr: err.message }));
  const out = `${run.stdout}${run.stderr}`.trim();
  let isError = run.exitCode !== 0;
  try {
    const parsed = JSON.parse(run.stdout) as unknown;
    isError ||= typeof parsed === 'object' && parsed !== null && 'error' in parsed;
  } catch {
    // not JSON: the exit code decides
  }
  return isError ? `failed: ${shellLine(argv)} -> ${out}` : undefined;
}

export async function openSpaces($: EngineInterface, ctx: Ctx, targets: Target[], dryRun: boolean): Promise<string[]> {
  const layout = await json<Layout>($, ['herdr-app', 'ls']);
  if (!layout) return ['herdr-app ls failed; skipping spaces'];
  if (!Array.isArray(layout.spaces)) return ['herdr-app ls returned no spaces list; skipping spaces'];
  const seen = await snapshot($, layout);
  const spaceName = (id: string) => layout.spaces.find((s) => s.id === id)?.name ?? id;
  const lines: string[] = [];
  for (const { repo, dir, configDir } of targets) {
    const n = repo.name;
    const here = seen.filter((x) => `${x.cwd}/`.startsWith(`${dir}/`));
    const agent = here.find((x) => x.isClaude);
    if (agent) {
      lines.push(`${n}: Claude already running in space '${spaceName(agent.space)}'`);
      continue;
    }
    const bin = await agentBin($, ctx, repo.agent ?? 'claude');
    if (!bin) {
      lines.push(`${n}: ${repo.agent ?? 'claude'} not on PATH; skipped`);
      continue;
    }
    const argv = JSON.stringify(spaceArgv({ path: ctx.path, configDir }, bin));
    const any = here[0];
    const cmd = any
      ? ['herdr-app', 'do', 'tab.new', '--space', any.space, '--name', 'claude', '--folder', dir, '--argv', argv, '--focus', 'false']
      : ['herdr-app', 'do', 'space.new', '--name', repo.space ?? n, '--folder', dir, '--argv', argv, '--focus', 'false'];
    lines.push(any ? `${n}: adding a Claude tab to space '${spaceName(any.space)}'` : `${n}: creating space '${repo.space ?? n}'`);
    const out = await herdrDo($, cmd, dryRun);
    if (out) lines.push(out);
  }
  return lines;
}
