// The prompt section and the `home state: ...` context line: wires
// the pure text builders in prompt.ts to this session's manifest and agents.

import type { EngineInterface } from 'claude-code';
import { hcList } from './agents/transport/hc-list';
import { resolvePath, type Manifest } from '../domain/manifest';
import { MANIFEST, type Role } from '../domain/role';
import { repoDirs } from '../domain/edits';
import { CHILD_SECTION, HOME_SECTION, childSection, childStateLine, homeSection, homeStateLine } from '../domain/prompt';
import { owned } from './session/ctx';
import { childManifest, ctx, getRoot, loadManifest, ready } from './session/session';
import { readTask, readTaskLabel } from './task';
import { hcTransport } from './agents/transport/hc-transport';
import { findAgents, pickTransport } from './agents/transport/transport';

async function homeDirs($: EngineInterface, m: Manifest) {
  const home = (await $.env.get('HOME')) ?? '';
  const dirs = await repoDirs($, m, resolvePath(m.workDir, getRoot(), home), home);
  return dirs.map((d) => ({ name: m.agentPrefix + d.name, dir: d.dirs[d.dirs.length - 1] as string }));
}

async function homeSectionBlock($: EngineInterface): Promise<{ id: string; text: string; scope: 'session' } | undefined> {
  const { manifest } = await loadManifest($);
  if (!manifest?.promptSection) return undefined;
  const channel = (await pickTransport($, hcTransport)).channel;
  const text = homeSection({ manifest, manifestPath: `${getRoot()}/${MANIFEST}`, dirs: await homeDirs($, manifest), channel });
  return { id: HOME_SECTION, text, scope: 'session' };
}

async function childSectionBlock($: EngineInterface, r: Role & { kind: 'child' }): Promise<{ id: string; text: string; scope: 'session' } | undefined> {
  const { manifest, path } = await childManifest($);
  if (!manifest?.promptSection) return undefined;
  const text = childSection({
    home: manifest.name,
    manifestPath: path,
    taskDir: manifest.taskDir,
    agentPrefix: manifest.agentPrefix,
    terminal: r.parent,
    anyMessaging: manifest.childMessaging === 'any',
  });
  return { id: CHILD_SECTION, text, scope: 'session' };
}

// The home and child system-prompt sections, static for the session.
export async function buildSection($: EngineInterface): Promise<{ id: string; text: string; scope: 'session' } | undefined> {
  const r = await ready($);
  if (r.kind === 'home') return homeSectionBlock($);
  if (r.kind === 'child') return childSectionBlock($, r);
  return undefined;
}

async function homeStateLineText($: EngineInterface): Promise<string | undefined> {
  const c = await ctx($);
  if (typeof c === 'string' || !c.manifest.promptSection) return undefined;
  const list = c.terminal ? await findAgents($, c.transport) : [];
  if (!list) return undefined;
  const task = await readTask($, c);
  return homeStateLine(
    owned(list, c).map((o) => o.name),
    task,
  );
}

async function childStateLineText($: EngineInterface, r: Role & { kind: 'child' }): Promise<string | undefined> {
  const { manifest: m } = await childManifest($);
  if (m && !m.promptSection) return undefined;
  const prefix = m?.agentPrefix ?? '';
  const terminals = await hcList($);
  if (!terminals) return undefined;
  const siblings = terminals.filter((t) => t.state === 'live' && t.parent === r.parent && t.name && t.name !== r.self && t.name.startsWith(prefix));
  const task = await readTaskLabel($, r.parent);
  return childStateLine(
    siblings.map((t) => t.name as string),
    task,
  );
}

async function currentStateLine($: EngineInterface): Promise<string | undefined> {
  const r = await ready($);
  if (r.kind === 'home') return homeStateLineText($);
  if (r.kind !== 'child') return undefined;
  return childStateLineText($, r);
}

// The last state line sent. In memory on purpose: it must reset exactly when
// the model's context loses the line, which is a new process (resume), /clear
// (session.end 'clear', a fresh module) and /compact (session.compact). A
// `$.state` value kept with the transcript would wrongly survive a resume.
let lastLine: string | undefined;

// The line for the next prompt, only when it differs from the last one sent.
export async function pendingStateLine($: EngineInterface): Promise<string | undefined> {
  const line = await currentStateLine($).catch(() => undefined);
  return line && line !== lastLine ? line : undefined;
}

export function commitStateLine(line: string): void {
  lastLine = line;
}

export function resetStateLine(): void {
  lastLine = undefined;
}
