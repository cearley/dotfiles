import type { Manifest, OpenAs, Repo } from './manifest';

// Arguments of /home open and /home close (and the tools that mirror them). Pure.

export type OpenRequest = { repos: Repo[]; as?: OpenAs; task?: string; dryRun: boolean };
export type Parsed<T> = { ok: T } | { error: string };

const AS: readonly OpenAs[] = ['subagents', 'spaces', 'dirs'];

export const known = (m: Manifest) => m.repos.map((r) => r.name).join(' ');

// Repo names, `@preset` and `@all`, in order, each repo once. A preset's task
// file is returned so `open` can use it when no --task is given.
export function expandTargets(m: Manifest, words: string[]): Parsed<{ repos: Repo[]; task?: string }> {
  const out: Repo[] = [];
  let task: string | undefined;
  const add = (r: Repo) => out.includes(r) || out.push(r);
  for (const w of words) {
    if (w === '@all') {
      m.repos.forEach(add);
      continue;
    }
    if (w.startsWith('@')) {
      const p = m.presets[w.slice(1)];
      if (!p) return { error: `unknown preset '${w}' (known: ${['@all', ...Object.keys(m.presets).map((k) => `@${k}`)].join(' ')})` };
      for (const n of p.repos) {
        const r = m.repos.find((x) => x.name === n);
        if (r) add(r);
      }
      task ??= p.task;
      continue;
    }
    const r = m.repos.find((x) => x.name === w);
    if (!r) return { error: `unknown repo '${w}' (known: ${known(m)})` };
    add(r);
  }
  return { ok: { repos: out, task } };
}

export function parseOpen(m: Manifest, words: string[]): Parsed<OpenRequest> {
  const names: string[] = [];
  let as: OpenAs | undefined;
  let task: string | undefined;
  let dryRun = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i] as string;
    if (w === '--dry-run') dryRun = true;
    else if (w === '--as' || w === '--task') {
      const v = words[++i];
      if (v === undefined) return { error: w === '--as' ? `--as needs one of ${AS.join(', ')}` : '--task needs a path or new:<slug>' };
      if (w === '--task') task = v;
      else if ((AS as readonly string[]).includes(v)) as = v as OpenAs;
      else return { error: `--as must be one of ${AS.join(', ')}, not '${v}'` };
    } else if (w.startsWith('-')) return { error: `unknown option '${w}' (see /home)` };
    else names.push(w);
  }
  if (!names.length) return { error: `/home open needs at least one repo, @preset or @all (known: ${known(m)})` };
  const t = expandTargets(m, names);
  if ('error' in t) return t;
  return { ok: { repos: t.ok.repos, as, task: task ?? t.ok.task, dryRun } };
}

export function parseClose(m: Manifest, words: string[]): Parsed<Repo[]> {
  const bad = words.find((w) => w.startsWith('-'));
  if (bad) return { error: `unknown option '${bad}' (see /home)` };
  if (!words.length) return { error: `/home close needs at least one repo or @all (known: ${known(m)})` };
  const t = expandTargets(m, words);
  return 'error' in t ? t : { ok: t.ok.repos };
}
