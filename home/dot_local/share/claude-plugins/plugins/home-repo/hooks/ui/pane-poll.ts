// The home pane and the status line. The poll runs while the pane is open or
// a status line is shown (home role only). The timer handle is the one thing
// kept here: what it draws is derived each tick from the state file, `hc ls`
// and the task file, and written to $.state (VIEW). A hot reload stops
// `every`; the pane's next draw starts a poll in the new copy.

import { atom, read, update } from 'claude-code';
import type { EngineInterface, Timer } from 'claude-code';
import type { HomeView } from '../../types';
import type { Ctx } from '../services/session/ctx';
import { homeStatus } from '../services/home/home';
import { ready } from '../services/session/session';
import { computeView } from './view-compute';
import { statusText } from '../domain/view';

export const PANE = 'home';
const POLL_MS = 5000;
const BACKOFF_MS = 30000; // after 3 polls in a row whose `hc ls` failed
let poll: Timer | undefined;
let pollMs = POLL_MS;
let lsFails = 0;
// The latest refresh started: an older one that finishes later neither
// writes nor restarts the poll.
let seq = 0;
let ticking = false; // a tick's refresh is in flight: the next tick skips
let starting = false; // a draw queued a refresh that hasn't run yet
// Change the tag when HomeView's fields change: a value an earlier version
// stored outlives a reload, and is then read as absent.
const VIEW = atom({ plugin: 'home-repo', key: 'view' } as const, null, { shape: 'view-1' });

export function setStatus($: EngineInterface, text: string | undefined): void {
  try {
    $.ui.status(text);
  } catch {
    // no UI (claude -p, tests)
  }
}

export async function paneUp($: EngineInterface): Promise<boolean> {
  return (await $.ui.panes().catch(() => [])).some((p) => p.id === PANE);
}

export async function getView($: EngineInterface): Promise<HomeView | null> {
  return read($, VIEW);
}

function stopPoll(): void {
  poll?.cancel();
  poll = undefined;
}

function startPoll($: EngineInterface, ms: number): void {
  if (poll && pollMs === ms) return;
  stopPoll();
  pollMs = ms;
  poll = $.clock.every(ms, () => void tick($));
}

async function tick($: EngineInterface): Promise<void> {
  if (ticking) return;
  ticking = true;
  await refresh($).catch(() => undefined);
  ticking = false;
}

function applyStatus($: EngineInterface, v: HomeView | undefined): string | undefined {
  const line = v && statusText(v);
  setStatus($, line);
  if (v) lsFails = v.open === null ? lsFails + 1 : 0;
  return line;
}

function schedulePoll($: EngineInterface, line: string | undefined, up: boolean): void {
  if (!line && !up) stopPoll();
  else startPoll($, lsFails >= 3 ? BACKOFF_MS : POLL_MS);
}

// Redraw the pane and the status line, then keep polling only while either
// is shown. `pane` says whether the pane is (about to be) open; else asked.
// Where nothing draws (claude -p) there is neither, and no poll.
export async function refresh($: EngineInterface, pane?: boolean): Promise<void> {
  const mine = ++seq;
  if ((await ready($)).kind !== 'home') return;
  if (!(await $.session.surfaces().catch(() => [])).length) return stopPoll();
  const up = pane ?? (await paneUp($));
  const v = await computeView($, up);
  if (mine !== seq) return;
  if (v) await update($, VIEW, () => v);
  if (mine !== seq) return;
  const line = applyStatus($, v);
  schedulePoll($, line, up);
}

export async function closePane($: EngineInterface): Promise<string> {
  await $.ui.close({ id: PANE });
  await refresh($, false);
  return 'home pane closed.';
}

// Bare /home: open the pane, or close it when it is open. Where no surface
// draws (claude -p, the SDK) or the pane isn't placed, the /home status
// line instead, and no pane is left waiting.
export async function toggle($: EngineInterface, c: Ctx): Promise<string> {
  if (!(await $.session.surfaces().catch(() => [])).length) return homeStatus($, c);
  await refresh($, true);
  const opened = await $.ui.open({ id: PANE, title: `home: ${c.manifest.name}` }).catch((err: Error) => ({ isPlaced: false as const, reason: err.message }));
  if (opened.isPlaced) return 'home pane open; /home closes it.';
  await $.ui.close({ id: PANE }).catch(() => undefined);
  await refresh($, false);
  return homeStatus($, c);
}

// A draw with no poll running (a fresh copy after a reload) starts one;
// asks paneUp itself, so a /home close landing first is respected.
export function ensureStarted($: EngineInterface): void {
  if (poll || starting) return;
  starting = true;
  $.clock.after(
    0,
    () =>
      void refresh($)
        .catch(() => undefined)
        .finally(() => (starting = false)),
  );
}

export const isPolling = (): boolean => poll !== undefined;

// session.end: stop ticking regardless of why, so a /clear-ed copy left
// behind doesn't keep polling, and a refresh still in flight (a newer seq)
// doesn't start it again.
export function endPoll(): void {
  seq++;
  stopPoll();
}
