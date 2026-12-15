// The home edit deny and contract notices.
// Pure but for `$` in the function declarations.

import type { EngineInterface } from 'claude-code';
import { type Manifest, resolvePath } from './manifest';

// The file tools whose path the deny checks (this build has no MultiEdit).
export const EDIT_TOOLS = /^(Edit|Write|NotebookEdit)$/;

export function editPath(e: { file_path?: unknown; notebook_path?: unknown }): string | undefined {
  const p = e.file_path ?? e.notebook_path;
  return typeof p === 'string' && p !== '' ? p : undefined;
}

// A contracts[].glob, matched against the edited file's absolute path:
// `**` any run of characters, `*` any run without `/`, `?` one character
// but `/`. Only a glob starting with `/` or `**` is anchored at the start;
// any other matches at a folder boundary anywhere, so `ConfigFiles/X.json`,
// `*/ConfigFiles/X.json` and `*.json` all match `/a/b/ConfigFiles/X.json`.
export function globRegex(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i] as string;
    if (ch === '*' && glob[i + 1] === '*') {
      re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*';
      i += glob[i + 2] === '/' ? 2 : 1;
    } else if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  const head = glob.startsWith('/') || glob.startsWith('**') ? '^' : '(?:^|/)';
  return new RegExp(`${head}${re}$`);
}

// The peers of every contract whose glob matches any of `paths` (the path
// as written and its physical form), case-folded when the disk ignores case.
export function contractPeers(m: Manifest, paths: readonly string[], caseless = false): string[] {
  return [
    ...new Set(
      m.contracts
        .filter((c) => {
          const re = new RegExp(globRegex(caseless ? foldPath(c.glob) : c.glob).source);
          return paths.some((p) => re.test(caseless ? foldPath(p) : p));
        })
        .map((c) => m.agentPrefix + c.peer),
    ),
  ];
}

export function contractNotice(path: string, by: string, task: string | undefined): string {
  return `contract changed: ${path} (edited by ${by}).${task ? ` Re-read the item in ${task} that covers it.` : ''}`;
}

// How a case-insensitive disk compares names: Unicode-normalized, then lower case.
export const foldPath = (p: string) => p.normalize('NFC').toLowerCase();
const fold = (caseless: boolean) => (p: string) => (caseless ? foldPath(p) : p);

export function under(p: string, dir: string, caseless = false): boolean {
  const [a, d] = [p, dir].map(fold(caseless)) as [string, string];
  return a === d || a.startsWith(d.endsWith('/') ? d : `${d}/`);
}

// The repo whose folder holds any of `paths`, or undefined. On a
// case-insensitive disk (APFS by default) `wes.viewpoint.web` is the same
// folder as `WES.ViewPoint.Web`, and a resolved path keeps the alias's
// spelling, so both sides are folded.
export function repoOf(paths: readonly string[], dirs: readonly { name: string; dirs: readonly string[] }[], caseless = false): string | undefined {
  return dirs.find((d) => d.dirs.some((dir) => paths.some((p) => under(p, dir, caseless))))?.name;
}

async function stat($: EngineInterface, p: string) {
  return $.fs.stat(p, { resolve: true }).catch(() => undefined);
}

const flip = (s: string) => s.replace(/[A-Za-z]/g, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));

// Whether the disk under `dir` ignores case: the folder is found under its
// case-flipped name too. A name with no letters can't tell; then it says yes
// (darwin's default), which only makes the deny stricter.
export async function caseInsensitive($: EngineInterface, dir: string): Promise<boolean> {
  const other = flip(dir);
  if (other === dir) return true;
  return Boolean(await stat($, other));
}

// Whether `p` is surely not there: $.fs.exists says false. It rejects when
// refused, so a stat that failed for any other reason stays unknown.
async function absent($: EngineInterface, p: string): Promise<boolean> {
  return (await $.fs.exists(p).catch(() => undefined)) === false;
}

// Whether `p` is itself a symbolic link (an lstat): its parent's listing
// says so even when the link leads nowhere. Undefined when the parent can't
// be listed for any reason but its absence.
async function isLinkEntry($: EngineInterface, p: string): Promise<boolean | undefined> {
  const cut = p.lastIndexOf('/');
  const dir = p.slice(0, cut) || '/';
  const entries = await $.fs.list(dir).catch(async () => ((await absent($, dir)) ? [] : undefined));
  return entries && entries.some((e) => e.name === p.slice(cut + 1) && e.isLink);
}

// The physical form of `p` (already normalized): its nearest existing
// ancestor resolved, with the rest appended (a Write may name a file that
// doesn't exist yet). Undefined, unplaceable, when an existing ancestor
// resolves to nothing (realPath withheld), when a stat fails and the path
// isn't surely absent (a refusal), or when a missing component is a dangling
// link (a link in its parent's listing), so a guard denies rather than guess.
export async function physical($: EngineInterface, p: string): Promise<string | undefined> {
  let head = p;
  let rest = '';
  while (head && head !== '/') {
    const st = await $.fs.stat(head, { resolve: true }).catch(() => undefined);
    if (st) return st.realPath === undefined ? undefined : st.realPath + rest;
    if (!(await absent($, head)) || (await isLinkEntry($, head)) !== false) return undefined;
    rest = head.slice(head.lastIndexOf('/')) + rest;
    head = head.slice(0, head.lastIndexOf('/'));
  }
  return p;
}

// A path as the kernel reads it when it holds `..`: each existing
// component is resolved physically before the `..` after it applies, so
// `lnk/../x` lands beside the link's target, not beside the link. ($.fs
// folds `..` by spelling before it looks, so one stat can't see this.)
// Undefined when a component can't be placed.
export async function physicalWalk($: EngineInterface, p: string): Promise<string | undefined> {
  const segs = p.split('/').filter((s) => s !== '' && s !== '.');
  let cur = '';
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i] ?? '';
    if (seg === '..') {
      cur = cur.slice(0, cur.lastIndexOf('/'));
      continue;
    }
    const rest = segs.slice(i + 1);
    if (!rest.includes('..')) return physical($, `${cur}/${segs.slice(i).join('/')}`);
    const next = `${cur}/${seg}`;
    const st = await $.fs.stat(next, { resolve: true }).catch(() => undefined);
    if (st) {
      if (st.realPath === undefined) return undefined;
      cur = st.realPath === '/' ? '' : st.realPath;
      continue;
    }
    // Missing: no link here to follow (unless a dangling one), so the rest
    // folds by spelling from this point.
    if (!(await absent($, next)) || (await isLinkEntry($, next)) !== false) return undefined;
    cur = next;
  }
  return physical($, cur || '/');
}

// Each repo's folder as written and as resolved.
export async function repoDirs($: EngineInterface, m: Manifest, work: string, home: string): Promise<{ name: string; dirs: string[] }[]> {
  const out = [];
  for (const r of m.repos) {
    const dir = resolvePath(r.path, work, home);
    const real = (await stat($, dir))?.realPath;
    out.push({ name: r.name, dirs: real && real !== dir ? [dir, real] : [dir] });
  }
  return out;
}
