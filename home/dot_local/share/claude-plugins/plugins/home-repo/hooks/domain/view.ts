import type { HomeRepoRow, HomeTaskStatus, HomeView } from '../../types';
import { type HcTerminal, agentState } from './hc';
import type { Manifest } from './manifest';
import { countStatuses, parseTaskFile } from './taskfile';

// The home pane's view and the status line, from what one poll read. Pure:
// register.ts reads `hc ls`, the state file and the task file.

export type ViewInput = {
  manifest: Manifest;
  transport: string;
  terminal?: string;
  noTerminal: string;
  list: HcTerminal[] | undefined; // the transport's list; undefined: it failed
  open: number; // owned live agents (ctx.ts owned()), when the list was read
  task?: string;
  taskText?: string; // undefined: unreadable
};

// A row this terminal owns (`r.agent` starts with `open`, as agentState
// spells it), whose hc status means the agent needs the user, not just
// working: `blocked` (asking permission or a question) and `error`. A row
// another terminal owns isn't ours to act on, so it's left out here.
export const needsAttention = (r: Pick<HomeRepoRow, 'agent' | 'status'>): boolean =>
  r.agent.startsWith('open') && (r.status === 'blocked' || r.status === 'error');

export function repoRows(m: Manifest, list: HcTerminal[] | undefined, terminal: string | undefined): HomeRepoRow[] {
  return m.repos.map((r) => {
    const name = m.agentPrefix + r.name;
    const t = list?.find((x) => x.name === name && x.state === 'live');
    return { repo: r.name, agent: agentState(list, name, terminal), status: t?.status ?? null };
  });
}

export function buildView(v: ViewInput): HomeView {
  const items = v.task && v.taskText !== undefined ? parseTaskFile(v.taskText, v.manifest.agentPrefix) : [];
  return {
    name: v.manifest.name,
    transport: v.transport,
    task: v.task ?? null,
    noTerminal: v.terminal ? null : v.noTerminal,
    open: v.terminal ? (v.list ? v.open : null) : 0,
    // No terminal: `?` per repo, as /home list shows it.
    repos: repoRows(v.manifest, v.terminal ? v.list : undefined, v.terminal),
    items,
    counts: countStatuses(items),
    taskError: v.task && v.taskText === undefined ? `can't read ${v.task}` : null,
    problem: null,
  };
}

const OPEN_STATUSES: readonly HomeTaskStatus[] = ['todo', 'doing', 'blocked'];

// `4 doing 1 blocked`; `12 done` once nothing else is left; `no items`.
export function taskSummary(v: HomeView): string {
  if (v.taskError) return 'unreadable';
  const open = OPEN_STATUSES.filter((s) => v.counts[s] > 0).map((s) => `${v.counts[s]} ${s}`);
  if (open.length) return open.join(' ');
  return v.items.length ? `${v.counts.done} done` : 'no items';
}

// `home: 3/9 open · task 4 doing 1 blocked`; undefined (cleared) when no
// agent is open and no task file is set.
export function statusText(v: HomeView): string | undefined {
  if (v.problem) return undefined;
  if (!v.task && v.open === 0) return undefined;
  const parts = [];
  if (!v.noTerminal) parts.push(`${v.open ?? '?'}/${v.repos.length} open`);
  const waiting = v.repos.filter(needsAttention).length;
  if (waiting) parts.push(`${waiting} waiting on you`);
  if (v.task) parts.push(`task ${taskSummary(v)}`);
  return `home: ${parts.join(' · ')}`;
}
