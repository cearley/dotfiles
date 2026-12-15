import { expect, test } from 'claude-code/testing';
import { parseOpen } from '../hooks/domain/args';
import { sessionPath } from '../hooks/domain/path';
import { parseManifest } from '../hooks/domain/manifest';
import { PATH, REPOS, ROOT, T, dirOf, end, engine, home, start, ContosoProject } from './harness';

// Open/close/task over a session's life (plan criteria 4, 5, 10, 11, 13, 15),
// the model's tools, and the PATH cleanup.

const BEDROCK = { HC_TERMINAL_ID: 't-home', CLAUDE_CONFIG_DIR: '/profiles/bedrock' };
const runs = (calls: string[][]) => calls.filter((c) => c[0] === 'hc' && c[1] === 'run');
const sends = (calls: string[][]) => calls.filter((c) => c[0] === 'hc' && c[1] === 'send');
const kills = (calls: string[][]) => calls.filter((c) => c[0] === 'sh');

test('a second open starts none; a foreign or orphaned agent is skipped', async ($, on) => {
  const w = engine(on, { env: BEDROCK, hc: [{ address: 't9', name: 'vp-utils', parent: 't-gone', state: 'live' }] });
  await start($);
  await home($, 'open gearbox web');
  expect(runs(w.calls).length).toBe(2);
  expect(w.hc.filter((t) => t.parent === 't-home').map((t) => t.name)).toEqual(['vp-gearbox', 'vp-web']);
  expect(w.hc.filter((t) => t.parent === 't-home').every((t) => t.labels?.['home-repo'] === '1')).toBe(true);
  const again = await home($, 'open gearbox web utils');
  expect(again.split('\n').slice(0, 3)).toEqual([
    'gearbox: sub-agent vp-gearbox (t-vp-gearbox) already running',
    'web: sub-agent vp-web (t-vp-web) already running',
    "warning: utils: vp-utils (t9) belongs to terminal 't-gone', which is gone, and reports there; skipped (stop it with: hc kill t9)",
  ]);
  expect(runs(w.calls).length).toBe(2);
  expect(w.toasts).toEqual([again.split('\n')[2]]);
});

test('/clear and resume keep the sub-agents; exit kills nothing itself, every reason (hc does it)', async ($, on) => {
  const w = engine(on, { env: BEDROCK, hc: [{ address: 't9', name: 'vp-utils', parent: 't-other', state: 'live' }] });
  await start($);
  await home($, 'open gearbox web');
  await end($, 'clear');
  await end($, 'resume');
  await end($, 'unload');
  expect(kills(w.calls)).toEqual([]);
  await end($, 'prompt_input_exit');
  await end($, 'other');
  expect(kills(w.calls)).toEqual([]);
});

test('a session with nothing open, or not a home session, kills nothing', async ($, on) => {
  const w = engine(on, { env: { ...BEDROCK, HOME_REPO_DISABLE: '1' } });
  await start($);
  await end($, 'logout');
  expect(w.calls).toEqual([]);
});

test('@us10042 gives the same argv as the long form', async ($, on) => {
  const task = `${ROOT}/docs/tasks/2026-12-10-US-10042.md`;
  const w = engine(on, { env: BEDROCK, files: { [task]: '# t\n' } });
  await start($);
  const preset = await home($, 'open @us10042 --dry-run');
  const long = await home($, 'open gearbox web --as subagents --task docs/tasks/2026-12-10-US-10042.md --dry-run');
  expect(preset).toBe(long);
  expect(preset).toContain(`would set the task file: ${task}`);
  expect(preset).toContain('Cross-repo work in this session is tracked in one shared file');
  expect(w.writes).toEqual({});
});

test('/home task tells every owned child, and the pointer file names the path', async ($, on) => {
  const w = engine(on, { env: BEDROCK });
  await start($);
  expect(await home($, 'task')).toBe('no task file set (/home task <path> or new:<slug>)');
  await home($, 'open gearbox web');
  const path = `${ROOT}/docs/tasks/2026-12-10-other.md`;
  expect(await home($, 'task new:other')).toBe(`task file: ${path} (created)\ntold vp-gearbox, vp-web: re-read task file: ${path}`);
  expect(w.writes[path]).toMatch(/^# other\n/);
  expect(w.calls).toContainEqual(['hc', 'label', 't-home', `home-task=${path}`]);
  expect((w.hcGet['t-home'] as { labels?: Record<string, string> }).labels?.['home-task']).toBe(path);
  expect(sends(w.calls)).toEqual([
    ['hc', 'send', 't-vp-gearbox', `re-read task file: ${path}`],
    ['hc', 'send', 't-vp-web', `re-read task file: ${path}`],
  ]);
  // new:<slug> writes its stub only when absent.
  w.files[path] = 'edited';
  expect((await home($, 'task new:other')).split('\n')[0]).toBe(`task file: ${path}`);
  expect(w.files[path]).toBe('edited');
  expect(await home($, 'task')).toBe(`task file: ${path}`);
  expect((await home($, 'task clear')).split('\n')[0]).toBe('task file cleared');
  expect(sends(w.calls).at(-1)).toEqual(['hc', 'send', 't-vp-web', 're-read task file: none']);
  expect(await home($, 'task nope.md')).toBe("--task 'nope.md' does not exist");
});

test('a child session opens nothing and registers no tools', async ($, on) => {
  const w = engine(on, { env: { HOME_PARENT: 't-home', HOME_SELF: 'vp-web', HC_TERMINAL_ID: 't2' }, hc: [{ address: 't2', name: 'vp-web', parent: 't-home', state: 'live' }] });
  await start($);
  expect(await home($, 'open gearbox')).toBe('this session is vp-web, a sub-agent of t-home.');
  expect(w.tools).toEqual([]);
  expect(runs(w.calls)).toEqual([]);
  const check = await $.tool.check({ tool: 'mcp__home-repo__open', input: { repos: ['gearbox'] } });
  expect(check.decision).not.toBe('allow');
});

const CFG = ContosoProject({
  repos: [
    { name: 'gearbox', path: REPOS[0][1] },
    { name: 'utils', path: REPOS[8][1], CLAUDE_CONFIG_DIR: '~/.claude-work' },
    { name: 'web', path: REPOS[7][1], CLAUDE_CONFIG_DIR: '~/.nope' },
  ],
});

test('effective CLAUDE_CONFIG_DIR through /home open: the repo key, else the home session, else -u CLAUDE_CONFIG_DIR', async ($, on) => {
  const w = engine(on, { env: BEDROCK, files: { [`${ROOT}/.claude/home.json`]: CFG }, dirs: [`${T}/.claude-work`] });
  await start($);
  await home($, 'open gearbox utils');
  const env = (c: string[]) => c.slice(c.indexOf('env') + 1, c.indexOf('HOME_PARENT=t-home'));
  expect(runs(w.calls).map(env)).toEqual([
    [`PATH=${PATH}`, 'CLAUDE_CONFIG_DIR=/profiles/bedrock'],
    [`PATH=${PATH}`, `CLAUDE_CONFIG_DIR=${T}/.claude-work`],
  ]);
  expect(await home($, 'open web')).toBe(`web: CLAUDE_CONFIG_DIR ${T}/.nope is not a directory`);
  w.env.CLAUDE_CONFIG_DIR = undefined;
  await home($, 'close gearbox');
  await home($, 'open gearbox');
  expect(env(runs(w.calls).at(-1) ?? [])).toEqual(['-u', 'CLAUDE_CONFIG_DIR', `PATH=${PATH}`]);
});

test('/home close, status and @all', async ($, on) => {
  const w = engine(on, { env: BEDROCK });
  await start($);
  await home($, 'open gearbox web');
  expect(await home($, 'status')).toBe('contoso-home: open vp-gearbox (t-vp-gearbox), vp-web (t-vp-web); task none; via hc');
  expect(await home($, 'close web oriondb')).toBe('web: closed vp-web (t-vp-web)\noriondb: vp-oriondb is not open here');
  expect(await home($, 'close @all')).toMatch(/^gearbox: closed vp-gearbox \(t-vp-gearbox\)\nnovaapi: vp-novaapi is not open here/);
  expect(await home($, 'status')).toBe('contoso-home: open none; task none; via hc');
  expect(await home($, 'close')).toBe('/home close needs at least one repo, @all or @orphans');
});

test('/home close @orphans stops a helper the agent started itself, not a manifest repo', async ($, on) => {
  const w = engine(on, { env: BEDROCK, hc: [{ address: 't95', name: 'vp-wxe2e', parent: 't-home', state: 'live' }] });
  await start($);
  await home($, 'open gearbox');
  expect(await home($, 'close @orphans')).toBe('vp-wxe2e: closed vp-wxe2e (t95)');
  expect(w.hc.some((t) => t.address === 't95')).toBe(false);
  expect(w.hc.some((t) => t.name === 'vp-gearbox')).toBe(true);
});

test('/home close @orphans with none running says so', async ($, on) => {
  const w = engine(on, { env: BEDROCK });
  await start($);
  expect(await home($, 'close @orphans')).toBe('no other sub-agents of this terminal');
});

test('/home close combines a repo and @orphans in one command', async ($, on) => {
  const w = engine(on, { env: BEDROCK, hc: [{ address: 't95', name: 'vp-wxe2e', parent: 't-home', state: 'live' }] });
  await start($);
  await home($, 'open gearbox');
  expect(await home($, 'close gearbox @orphans')).toBe('gearbox: closed vp-gearbox (t-vp-gearbox)\nvp-wxe2e: closed vp-wxe2e (t95)');
});

test('exit warns about, but does not itself kill, a helper the agent started itself (hc kills it too)', async ($, on) => {
  const w = engine(on, { env: BEDROCK, hc: [{ address: 't95', name: 'vp-wxe2e', parent: 't-home', state: 'live' }] });
  await start($);
  await home($, 'open gearbox');
  await end($, 'prompt_input_exit');
  // The mod issues no kill of its own; the harness doesn't model hc's own cascade either.
  expect(w.hc.some((t) => t.address === 't95')).toBe(true);
  expect(w.toasts).toEqual([
    'home-repo: 1 other sub-agent(s) of this terminal will be killed with it too: vp-wxe2e (t95); start one with hc run --outlive-parent to keep it running past this session',
  ]);
});

test('child rules: the mod section is the source of truth when the target profile has it at user scope; argv falls back otherwise', async ($, on) => {
  const installed = (scope: string) => ({
    [`/profiles/bedrock/plugins/installed_plugins.json`]: JSON.stringify({ plugins: { 'home-repo@chezmoi-personal': [{ scope }] } }),
  });
  const withMod = engine(on, { env: BEDROCK, files: installed('user') });
  await start($);
  await home($, 'open gearbox');
  expect(runs(withMod.calls)[0]).not.toContain('--append-system-prompt');
});

test('child rules: a project-scope (not user) entry still falls back to argv', async ($, on) => {
  const projectScope = engine(on, {
    env: BEDROCK,
    files: { [`/profiles/bedrock/plugins/installed_plugins.json`]: JSON.stringify({ plugins: { 'home-repo@chezmoi-personal': [{ scope: 'project' }] } }) },
  });
  await start($);
  await home($, 'open gearbox');
  expect(runs(projectScope.calls)[0]).toContain('--append-system-prompt');
});

test('the model tools mirror the commands and are allowed with no prompt', async ($, on) => {
  const w = engine(on, { env: BEDROCK });
  await start($);
  expect(w.tools).toEqual(['open', 'close', 'task']);
  const check = await $.tool.check({ tool: 'mcp__home-repo__open', input: { repos: ['gearbox'] } });
  expect(check.decision).toBe('allow');
  const ran = await $.tool.run({ tool: 'mcp__home-repo__open', tool_use_id: 'u1', repos: ['gearbox'], as: 'dirs' });
  expect(ran.result).toBe(`/add-dir ${dirOf('gearbox')} (queued)`);
  const closed = await $.tool.run({ tool: 'mcp__home-repo__close', tool_use_id: 'u2', repos: ['gearbox'] });
  expect(closed.result).toBe('gearbox: vp-gearbox is not open here');
  const task = await $.tool.run({ tool: 'mcp__home-repo__task', tool_use_id: 'u3' });
  expect(task.result).toBe('no task file set (/home task <path> or new:<slug>)');
});

test('argument errors', () => {
  const m = parseManifest(ContosoProject(), 'h').manifest!;
  const err = (s: string) => {
    const r = parseOpen(m, s.split(' '));
    return 'error' in r ? r.error : '';
  };
  expect(err('web --as tabs')).toBe("--as must be one of subagents, spaces, dirs, not 'tabs'");
  expect(err('web --task')).toBe('--task needs a path or new:<slug>');
  expect(err('@nope')).toBe("unknown preset '@nope' (known: @all @us10042)");
  expect(err('web --model')).toBe("unknown option '--model' (see /home)");
  const all = parseOpen(m, ['@all', 'web']);
  expect('ok' in all && all.ok.repos.length).toBe(9);
});

test('PATH cleanup drops temp dirs, plugin caches and ~, and de-duplicates', () => {
  const p = ['/a', '', '~/bin', '/T/tmp/frum_1/bin', '/var/folders/x/y', '/u/.claude/plugins/cache/p/bin', '/b', '/a'].join(':');
  expect(sessionPath(p, '/T/tmp/')).toBe('/a:/b');
  expect(sessionPath('/tmp/x:/c', undefined)).toBe('/c');
});
