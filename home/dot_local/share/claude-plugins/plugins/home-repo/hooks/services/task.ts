import type { EngineInterface } from 'claude-code';
import { resolvePath } from '../domain/manifest';
import type { Parsed } from '../domain/args';
import { type Ctx, owned } from './session/ctx';
import { findAgents, run, sendAgent } from './agents/transport/transport';

// The shared task file. Its path is kept as the `home-task` label on the
// home terminal (`hc label <terminal> home-task=<path>`), read back with
// `hc get <terminal> --json`; on each change every owned child gets
// `re-read task file: <path>`. resolveTask only reads; commitTask writes,
// so a caller validates everything before it changes anything.

export async function readTaskLabel($: EngineInterface, terminal: string | undefined): Promise<string | undefined> {
  if (!terminal) return undefined;
  const r = await run($, ['hc', 'get', terminal, '--json']);
  if (r.exitCode !== 0) return undefined;
  try {
    return (JSON.parse(r.stdout) as { labels?: Record<string, string> }).labels?.['home-task'] || undefined;
  } catch {
    return undefined;
  }
}

export async function writeTaskLabel($: EngineInterface, terminal: string, path: string | undefined): Promise<void> {
  await run($, ['hc', 'label', terminal, `home-task=${path ?? ''}`]);
}

export async function readTask($: EngineInterface, ctx: Ctx): Promise<string | undefined> {
  return readTaskLabel($, ctx.terminal);
}

const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function day(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export type TaskRef = { path: string; isNew: boolean; slug?: string };

// `<path>`: relative to the home repo, must exist, physical and absolute.
// `new:<slug>`: <taskDir>/<YYYY-MM-DD>-<slug>.md, whose stub
// commitTask writes only when absent.
export async function resolveTask($: EngineInterface, ctx: Ctx, raw: string): Promise<Parsed<TaskRef>> {
  if (raw.startsWith('new:')) {
    const slug = raw.slice(4);
    if (!SLUG.test(slug)) return { error: `new:<slug> needs a slug of letters, digits, . _ or -, not '${slug}'` };
    const path = resolvePath(`${ctx.manifest.taskDir}/${day(await $.clock.now())}-${slug}.md`, ctx.root, ctx.home);
    return { ok: { path, isNew: !(await $.fs.exists(path).catch(() => false)), slug } };
  }
  const path = resolvePath(raw, ctx.root, ctx.home);
  const s = await $.fs.stat(path, { resolve: true }).catch(() => undefined);
  if (s?.kind !== 'file') return { error: `--task '${raw}' does not exist` };
  return { ok: { path: s.realPath ?? path, isNew: false } };
}

function stub(slug: string, ctx: Ctx): string {
  return [
    `# ${slug}`,
    '',
    `Shared task file for a cross-repo job. Numbered items, each with an owner repo (${ctx.manifest.agentPrefix}<repo>), a status (todo, doing, blocked, done) and a one-line outcome. Item numbers never change once assigned; add new items at the end. The home agent is the only writer.`,
    '',
  ].join('\n');
}

// Create a new: stub, write (or clear) the path, then tell every owned child
// but `skip` (agents just started with the path in their prompt). Returns the
// names told.
export async function commitTask($: EngineInterface, ctx: Ctx, ref: TaskRef | undefined, skip: string[] = []): Promise<string[]> {
  if (ref?.isNew && ref.slug && !(await $.fs.exists(ref.path).catch(() => false))) await $.fs.write(ref.path, stub(ref.slug, ctx));
  if (!ctx.terminal) return [];
  await writeTaskLabel($, ctx.terminal, ref?.path);
  const told: string[] = [];
  for (const o of owned((await findAgents($, ctx.transport)) ?? [], ctx)) {
    if (skip.includes(o.name)) continue;
    if (await sendAgent($, ctx.transport, o.address, `re-read task file: ${ref?.path ?? 'none'}`)) told.push(o.name);
  }
  return told;
}
