// /home (and its mcp__home-repo__* tool mirrors): the subcommand dispatch.
// Each returns the text the person and the model read.

import type { EngineInterface } from 'claude-code';
import { initManifest, listText, USAGE } from '../../domain/commands';
import { hcList } from '../agents/transport/hc-list';
import { MANIFEST } from '../../domain/role';
import { closePane, paneUp, refresh, toggle } from '../../ui/pane-poll';
import { homeClose, homeOpen, homeStatus, homeTask } from './home';
import { ctx, forceHomeRole, getCachedRole, getRoot, loadManifest, ready } from '../session/session';
import { registerTools } from './tools';

async function list($: EngineInterface): Promise<string> {
  const c = await ctx($);
  if (typeof c === 'string') return c;
  return listText(c.manifest, {
    root: getRoot(),
    home: c.home,
    configDir: c.configDir,
    terminal: c.terminal,
    terminals: c.terminal ? await hcList($) : undefined,
  });
}

async function init($: EngineInterface, args: string[]): Promise<string> {
  if (getCachedRole()?.kind === 'child') return 'this is a sub-agent session; run /home init in the home repo.';
  const root = getRoot();
  const path = `${root}/${MANIFEST}`;
  if (await $.fs.stat(path).catch(() => undefined)) return `${path} already exists; edit it by hand.`;
  if (!args.length) return 'name the repos: /home init <dir>... (relative to the parent directory, e.g. ../Web)';
  const parent = root.slice(0, root.lastIndexOf('/'));
  const missing = [];
  for (const d of args) if (!(await $.fs.stat(`${parent}/${d}`).catch(() => undefined))) missing.push(d);
  if (missing.length) return `not found under ${parent}: ${missing.join(', ')}`;
  await $.fs.write(path, initManifest(root.split('/').pop() ?? 'home', args));
  forceHomeRole(root);
  await loadManifest($);
  await registerTools($);
  return `wrote ${path}. This session is now a home session.\n${await list($)}`;
}

async function withManifest($: EngineInterface, sub: string, rest: string[]): Promise<string> {
  const c = await ctx($);
  if (typeof c === 'string') return c;
  if (sub === '') return toggle($, c);
  if (sub === 'status') return homeStatus($, c);
  const text = sub === 'open' ? await homeOpen($, c, rest) : sub === 'close' ? await homeClose($, c, rest) : await homeTask($, c, rest);
  await refresh($).catch(() => undefined);
  return text;
}

export async function run($: EngineInterface, sub: string, rest: string[]): Promise<string> {
  const r = await ready($);
  if (sub === 'init') return init($, rest);
  if (r.kind === 'off') return `home-repo is off here (${r.why}). /home init <dir>... makes this a home repo.`;
  if (r.kind === 'child') return `this session is ${r.self}, a sub-agent of ${r.parent}.`;
  if (sub === 'list') return list($);
  if (!['', 'open', 'close', 'task', 'status'].includes(sub)) return USAGE;
  if (sub === '' && (await paneUp($))) return closePane($);
  return withManifest($, sub, rest);
}
