// The pane/status-line view, computed from this session's ctx and agents.

import type { EngineInterface } from 'claude-code';
import type { HomeView } from '../../types';
import { owned, type Ctx } from '../services/session/ctx';
import { ctx, getLastGood, getRoot } from '../services/session/session';
import { readTaskLabel } from '../services/task';
import { findAgents } from '../services/agents/transport/transport';
import { buildView } from '../domain/view';

const LS_TIMEOUT_MS = 3000;

function problemView(pane: boolean, problem: string): HomeView | undefined {
  if (!pane) return undefined;
  const counts = { todo: 0, doing: 0, blocked: 0, done: 0 };
  return {
    name: getLastGood()?.name ?? getRoot().split('/').pop() ?? 'home',
    transport: '?',
    task: null,
    noTerminal: null,
    open: 0,
    repos: [],
    items: [],
    counts,
    taskError: null,
    problem,
  };
}

async function liveView($: EngineInterface, c: Ctx, pane: boolean): Promise<HomeView | undefined> {
  const list = c.terminal ? await findAgents($, c.transport, { timeoutMs: LS_TIMEOUT_MS }) : [];
  const open = list ? owned(list, c).length : 0;
  const task = await readTaskLabel($, c.terminal);
  if (!pane && !task && !open) return undefined;
  const taskText = task ? await $.fs.read(task).catch(() => undefined) : undefined;
  return buildView({ manifest: c.manifest, transport: c.transport.id, terminal: c.terminal, noTerminal: c.noTerminal, list, open, task, taskText });
}

// The view, or undefined when there is nothing to show and the pane is
// closed: no task file and no recorded agent, decided from the state file
// alone, so a session with nothing open runs no process.
export async function computeView($: EngineInterface, pane: boolean): Promise<HomeView | undefined> {
  const c = await ctx($);
  return typeof c === 'string' ? problemView(pane, c) : liveView($, c, pane);
}
