// This session's role and manifest state (register.ts's entry point): the
// role is decided once at session.start, or lazily by the first hook that
// needs it — after /clear a fresh module instance can run with no
// session.start. Taken when the role is decided, so a manifest broken or
// edited later can't turn the guards off: the terminal check (owner.ts,
// cached; `hc ls` recomputes owned agents each time, never this), the last
// valid manifest's policy (its repos and contracts), and whether the disk
// ignores case.

import type { EngineInterface } from 'claude-code';
import { hcList } from '../agents/transport/hc-list';
import { type Manifest, parseManifest, type ChildMessaging } from '../../domain/manifest';
import { MANIFEST, decideRole, type Role } from '../../domain/role';
import { caseInsensitive } from '../../domain/edits';
import { type Ctx, makeCtx } from './ctx';
import { checkOwner, type Owner } from './owner';

let role: Role | undefined;
let owner: Owner = {};
let root = '';
let policy: { denyEdits: boolean; childMessaging: ChildMessaging } = { denyEdits: true, childMessaging: 'transport-only' };
let lastGood: Manifest | undefined;
let caseless = true;
// A child decided while `hc ls` couldn't confirm it: kept with its policy so
// only the confirmation is asked again (ready).
let pending: Role | undefined;

export function resetSession(): void {
  role = undefined;
  pending = undefined;
}

// /home init (home-command.ts): this session is now a home session, with no
// pending confirmation to re-ask.
export function forceHomeRole(forRoot: string): void {
  role = { kind: 'home', root: forRoot };
}

// The cached role, if any: unset while a child role is pending confirmation
// (`ready`'s caller gets the pending role itself; this one doesn't, by
// design — a role not yet confirmed shouldn't gate /home init either).
export const getCachedRole = (): Role | undefined => role;
export const getRoot = (): string => root;
export const getPolicy = (): { denyEdits: boolean; childMessaging: ChildMessaging } => policy;
export const getLastGood = (): Manifest | undefined => lastGood;
export const isCaseless = (): boolean => caseless;

async function readEnv($: EngineInterface) {
  return {
    HOME_REPO_DISABLE: await $.env.get('HOME_REPO_DISABLE'),
    HOME_PARENT: await $.env.get('HOME_PARENT'),
    HOME_SELF: await $.env.get('HOME_SELF'),
    HC_TERMINAL_ID: await $.env.get('HC_TERMINAL_ID'),
  };
}

export async function loadManifest($: EngineInterface): Promise<{ manifest?: Manifest; errors: string[] }> {
  const text = await $.fs.read(`${root}/${MANIFEST}`).catch(() => undefined);
  if (text === undefined) return { errors: [`no ${MANIFEST} in ${root}`] };
  const parsed = parseManifest(text, root.split('/').pop() ?? 'home');
  if (parsed.manifest) lastGood = parsed.manifest;
  return parsed;
}

export async function childManifest($: EngineInterface): Promise<{ manifest?: Manifest; path: string }> {
  const path = (await $.env.get('HOME_MANIFEST')) ?? '';
  const text = path ? await $.fs.read(path).catch(() => undefined) : undefined;
  // <root>/.claude/home.json: the root's folder name is the fallback name.
  const manifest = text === undefined ? undefined : parseManifest(text, path.split('/').slice(-3)[0] || 'home').manifest;
  if (manifest) lastGood = manifest;
  return { manifest, path };
}

// The child role also needs this terminal's hc name to be HOME_SELF, so an
// inherited HOME_PARENT in an unrelated terminal doesn't turn it on. Only a
// listing that shows another name turns it off; when `hc ls` can't be asked
// the answer is undefined: the role stays child (fail closed), uncached.
async function confirmChild($: EngineInterface, r: Role, terminal: string | undefined): Promise<Role | undefined> {
  if (r.kind !== 'child') return r;
  const list = await hcList($);
  if (!list) return undefined;
  return list.find((t) => t.address === terminal)?.name === r.self ? r : { kind: 'off', why: `this terminal is not ${r.self}` };
}

async function resolvePending($: EngineInterface, p: Role): Promise<Role> {
  const again = await confirmChild($, p, await $.env.get('HC_TERMINAL_ID'));
  if (again) role = again;
  return again ?? p;
}

async function applyDecidedRole($: EngineInterface, r: Role): Promise<void> {
  owner = {};
  lastGood = undefined;
  if (r.kind === 'home') await loadManifest($);
  if (r.kind === 'child') await childManifest($);
  // Set by the loads above (TypeScript can't see the assignment).
  const m = lastGood as Manifest | undefined;
  policy = { denyEdits: m?.denyEditsInRepos ?? true, childMessaging: m?.childMessaging ?? 'transport-only' };
  caseless = await caseInsensitive($, root);
}

async function decideFresh($: EngineInterface): Promise<Role> {
  root = await $.session.root();
  const env = await readEnv($);
  const hasManifest = Boolean(await $.fs.stat(`${root}/${MANIFEST}`).catch(() => undefined));
  const decided = decideRole(env, root, hasManifest);
  const confirmed = await confirmChild($, decided, env.HC_TERMINAL_ID);
  const r = confirmed ?? decided;
  await applyDecidedRole($, r);
  if (confirmed) role = r;
  else pending = r;
  return r;
}

// The terminal check runs when first needed, not at session.start: right
// after launch `hc get` may not show this process yet, so the terminal check
// would refuse it (ensureOwner).
export async function ready($: EngineInterface): Promise<Role> {
  if (role) return role;
  if (pending) return resolvePending($, pending);
  return decideFresh($);
}

export async function ensureOwner($: EngineInterface): Promise<Owner> {
  if (owner.terminal) return owner;
  owner = await checkOwner($, (await $.env.get('HC_TERMINAL_ID')) || undefined);
  return owner;
}

export async function ctx($: EngineInterface): Promise<Ctx | string> {
  const { manifest, errors } = await loadManifest($);
  return manifest ? makeCtx($, root, manifest, await ensureOwner($)) : `${MANIFEST} has problems:\n- ${errors.join('\n- ')}`;
}
