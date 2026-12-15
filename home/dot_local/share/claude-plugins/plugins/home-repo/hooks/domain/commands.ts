import { HC_NAME, type Manifest, effectiveConfigDir, resolvePath } from './manifest';
import type { HcTerminal } from './hc';
import { agentState } from './hc';

// Text for `/home list` and the manifest `/home init` writes. Pure.

export type ListCtx = { root: string; home: string; configDir?: string; terminal?: string; terminals?: HcTerminal[] };

export function listText(m: Manifest, ctx: ListCtx): string {
  const work = resolvePath(m.workDir, ctx.root, ctx.home);
  const rows = m.repos.map((r) => [
    r.name,
    resolvePath(r.path, work, ctx.home),
    agentState(ctx.terminals, m.agentPrefix + r.name, ctx.terminal),
    effectiveConfigDir(r, ctx.configDir, ctx.home) ?? '(unset)',
  ]);
  const head = ['repo', 'path', 'agent', 'CLAUDE_CONFIG_DIR'];
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (cells: string[]) =>
    cells
      .map((c, i) => c.padEnd(widths[i] ?? 0))
      .join('  ')
      .trimEnd();
  const presets = Object.entries(m.presets).map(([k, p]) => `  @${k}: ${p.repos.join(' ')}${p.task ? ` (task ${p.task})` : ''}`);
  return [
    `${m.name}: ${m.repos.length} repos, agents named ${m.agentPrefix}<repo>, default --as ${m.defaults.as}`,
    line(head),
    ...rows.map(line),
    ...(presets.length ? ['presets:', ...presets] : []),
  ].join('\n');
}

// A repo's short name from its directory: the last dotted segment,
// lowercased (WES.ViewPoint.Web -> web), made unique with a number.
export function shortName(dir: string, taken: Set<string>): string {
  const base = (dir.split('/').filter(Boolean).pop() ?? 'repo').split('.').pop() ?? 'repo';
  const clean =
    base
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '-')
      .replace(/^[^a-z0-9]+/, '') || 'repo';
  let name = clean.slice(0, 24);
  for (let n = 2; taken.has(name); n++) name = `${clean.slice(0, 22)}${n}`;
  taken.add(name);
  return name;
}

export function initManifest(rootName: string, dirs: string[]): string {
  const taken = new Set<string>();
  const prefix = `${
    rootName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 6) || 'home'
  }-`;
  const repos = dirs.map((d) => ({ name: shortName(d, taken), path: d }));
  const bad = repos.find((r) => !HC_NAME.test(prefix + r.name));
  if (bad) throw new Error(`"${prefix}${bad.name}" is not a valid hc name`);
  const manifest = { name: rootName, workDir: '..', taskDir: 'docs/tasks', agentPrefix: prefix, defaults: { as: 'subagents' }, repos, presets: {} };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export const USAGE = [
  '/home                      toggle the home pane (sub-agents, task items); prints the status line where no pane can draw',
  '/home open <repos|@preset|@all> [--as subagents|spaces|dirs] [--task <path>|new:<slug>] [--dry-run]',
  '                           open repo agents (default --as from the manifest) and /add-dir each repo',
  '/home close <repos|@all|@orphans>   stop sub-agents this terminal owns; @orphans also stops helpers the agent started itself (spaces are left alone)',
  '/home task [<path>|new:<slug>|clear]   show or set the shared task file; sub-agents are told',
  '/home status               one line: open sub-agents, task file, transport',
  '/home list                 the manifest repos, their agents and profiles',
  '/home init <dir>...        write .claude/home.json naming these repos (paths relative to the parent directory)',
].join('\n');
