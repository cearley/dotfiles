// The home edit deny: wires edits.ts's pure path logic to this
// session's manifest and role. Contract notices are edit-notice.ts.

import type { EngineInterface } from 'claude-code';
import { resolvePath, type Manifest } from '../../domain/manifest';
import { MANIFEST, type Role } from '../../domain/role';
import { foldPath, physical, physicalWalk, repoDirs, repoOf, under } from '../../domain/edits';
import { getLastGood, getPolicy, getRoot, isCaseless, loadManifest } from '../session/session';

// Whether any of `paths` is `file`, as written or physical.
async function same($: EngineInterface, paths: readonly (string | undefined)[], file: string): Promise<boolean> {
  const eq = (x: string, y: string) => (isCaseless() ? foldPath(x) === foldPath(y) : x === y);
  const forms = [file, await physical($, file)];
  return paths.some((p) => p !== undefined && forms.some((f) => f !== undefined && eq(p, f)));
}

export type Forms = { logical: string; phys: string | undefined; all: string[] };

// The forms an edited path is checked in: as written (when absolute), with
// `.`/`..` folded by spelling, and physical (undefined: unplaceable).
// The kernel reads `lnk/..` through the link, so the path as written is
// also resolved component by component (physicalWalk); either physical form
// failing makes the path unplaceable.
export async function forms($: EngineInterface, path: string): Promise<Forms> {
  const root = getRoot();
  const logical = resolvePath(path, root, (await $.env.get('HOME')) ?? '');
  const written = path.startsWith('/') ? path : `${root}/${path}`;
  const physLogical = await physical($, logical);
  const physWritten = written === logical ? physLogical : await physicalWalk($, written);
  const phys = physLogical === undefined || physWritten === undefined ? undefined : physLogical;
  const all = [...new Set([...(path.startsWith('/') ? [path] : []), logical, ...(physLogical ? [physLogical] : []), ...(physWritten ? [physWritten] : [])])];
  return { logical, phys, all };
}

// Edits of the home manifest (the home session's own, a child's
// HOME_MANIFEST) ask the user instead of being denied, so "add repo X to
// home.json" can be approved. The policy was read when the role was
// decided, so an approved change applies from the next session start.
export async function manifestAsk($: EngineInterface, path: string, r: Role): Promise<string | undefined> {
  const manifestPath = r.kind === 'home' ? `${getRoot()}/${MANIFEST}` : r.kind === 'child' ? await $.env.get('HOME_MANIFEST') : undefined;
  if (!manifestPath) return undefined;
  const f = await forms($, path);
  if (!(await same($, f.all, manifestPath))) return undefined;
  return `home-repo: ${path} is the home manifest; approve only a change the user asked for. It takes effect at the next session start (the policy is read once per session).`;
}

// The workDir a manifest that doesn't parse still names, if it names one.
function rawWorkDir(text: string | undefined): string | undefined {
  try {
    const w = (JSON.parse(text ?? '') as { workDir?: unknown }).workDir;
    return typeof w === 'string' && w !== '' ? w : undefined;
  } catch {
    return undefined;
  }
}

// While no manifest has parsed this session (the repos are unknown): denied
// only for a path under the workDir the raw file names (else the home
// repo's parent folder) that isn't in the home repo itself.
async function deniedEditUnknownManifest($: EngineInterface, f: Forms, home: string): Promise<string | undefined> {
  const root = getRoot();
  const text = await $.fs.read(`${root}/${MANIFEST}`).catch(() => undefined);
  const work = resolvePath(rawWorkDir(text) ?? '..', root, home);
  const works = [work, (await physical($, work)) ?? work];
  const roots = [root, (await physical($, root)) ?? root];
  const inWork = f.all.some((p) => works.some((d) => under(p, d, isCaseless())));
  const inHome = f.all.every((p) => roots.some((d) => under(p, d, isCaseless())));
  return inWork && !inHome
    ? `home-repo: ${MANIFEST} can't be read, so the repo folders under ${work} are unknown; edits there are refused until the user fixes it.`
    : undefined;
}

// A path in a manifest repo, in any of its forms.
async function deniedEditKnownRepo($: EngineInterface, m: Manifest, f: Forms, path: string, home: string): Promise<string | undefined> {
  const repo = repoOf(f.all, await repoDirs($, m, resolvePath(m.workDir, getRoot(), home), home), isCaseless());
  return (
    repo &&
    `home-repo: ${path} is in the ${repo} repo; edit it in that repo's own session (/home open ${repo}, then ask ${m.agentPrefix}${repo}), not from the home session.`
  );
}

// Why a home-session edit of `path` is refused, if it is.
export async function deniedEdit($: EngineInterface, path: string, r: Role): Promise<string | undefined> {
  if (r.kind !== 'home' || !getPolicy().denyEdits) return undefined;
  const f = await forms($, path);
  if (f.phys === undefined)
    return `home-repo: ${path} can't be resolved to a physical path, so it can't be checked against the repo folders; edit it from that repo's own session.`;
  const home = (await $.env.get('HOME')) ?? '';
  await loadManifest($);
  const m = getLastGood();
  return m ? deniedEditKnownRepo($, m, f, path, home) : deniedEditUnknownManifest($, f, home);
}
