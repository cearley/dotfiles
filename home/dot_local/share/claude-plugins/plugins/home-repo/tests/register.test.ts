import { expect, test } from 'claude-code/testing';
import { initManifest, listText, shortName } from '../hooks/domain/commands';
import { effectiveConfigDir, parseManifest } from '../hooks/domain/manifest';
import { decideRole } from '../hooks/domain/role';

const ROOT = '/Users/x/work/home';
const MANIFEST = JSON.stringify({
  name: 'home',
  agentPrefix: 'vp-',
  repos: [
    { name: 'web', path: 'WES.ViewPoint.Web' },
    { name: 'utils', path: 'Utils', CLAUDE_CONFIG_DIR: '~/.claude-work' },
  ],
  presets: { us1: { repos: ['web'], task: 'docs/tasks/us1.md' } },
});

type Env = Record<string, string | undefined>;

function engine(on: any, opts: { env?: Env; files?: Record<string, string>; hc?: object[] }) {
  const files = { ...(opts.files ?? {}) };
  const writes: Record<string, string> = {};
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }));
  on('session.root', () => ({ value: ROOT }));
  on('env.get', (_: unknown, e: { name: string }) => ({ value: { HOME: '/Users/x', ...opts.env }[e.name] }));
  on('fs.stat', (_: unknown, e: { path: string }) =>
    e.path in files || e.path.endsWith('/WES.ViewPoint.Web') ? { value: { kind: 'file', size: 0, mtimeMs: 0, isLink: false, realPath: e.path } } : Promise.reject(new Error('ENOENT')),
  );
  on('fs.read', (_: unknown, e: { path: string }) => (e.path in files ? { value: files[e.path] } : Promise.reject(new Error('ENOENT'))));
  on('fs.write', (_: unknown, e: { path: string; text: string }) => {
    writes[e.path] = files[e.path] = e.text;
    return { value: undefined };
  });
  on('process.run', () => ({ value: { exitCode: 0, stdout: JSON.stringify({ terminals: opts.hc ?? [] }), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }));
  const registered: string[] = [];
  on('tool.register', (_: unknown, e: { name: string }) => ({ value: { tool: e.name } }));
  on('command.register', (_: unknown, e: { name: string }) => {
    registered.push(e.name);
    return { value: { command: e.name } };
  });
  return { writes, registered };
}

const start = ($: any) => $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true });
const home = ($: any, args: string) => $.command.run({ command: 'home', args });

test('parseManifest reports every problem at once', () => {
  const bad = parseManifest(
    JSON.stringify({ agentPrefix: 'vp-', repos: [{ name: 'Web', path: 'x' }, { name: 'a', path: '' }], presets: { all: { repos: [] }, p: { repos: ['nope'] } }, defaults: { as: 'tabs' } }),
    'h',
  );
  expect(bad.errors.length).toBe(5);
  expect(parseManifest('{', 'h').errors[0]).toMatch(/not valid JSON/);
  expect(parseManifest(MANIFEST, 'h').manifest?.defaults.as).toBe('subagents');
});

test('a repo agent name must be a valid hc name, prefix included', () => {
  const long = parseManifest(JSON.stringify({ agentPrefix: 'vp-', repos: [{ name: 'a'.repeat(30), path: 'x' }] }), 'h');
  expect(long.errors[0]).toMatch(/hc name/);
});

test('effective CLAUDE_CONFIG_DIR: repo key, else the home session, else unset', () => {
  expect(effectiveConfigDir({ name: 'a', path: 'a', CLAUDE_CONFIG_DIR: '~/.claude-work' }, '/Users/x/.claude-bedrock', '/Users/x')).toBe('/Users/x/.claude-work');
  expect(effectiveConfigDir({ name: 'a', path: 'a' }, '/Users/x/.claude-bedrock', '/Users/x')).toBe('/Users/x/.claude-bedrock');
  expect(effectiveConfigDir({ name: 'a', path: 'a' }, undefined, '/Users/x')).toBe(undefined);
});

test('roles: disabled, child, nested run, home, off', () => {
  expect(decideRole({ HOME_REPO_DISABLE: '1' }, ROOT, true).kind).toBe('off');
  expect(decideRole({ HOME_PARENT: 't1', HOME_SELF: 'vp-web', HC_TERMINAL_ID: 't2' }, ROOT, false).kind).toBe('child');
  // A claude -p started from the parent's own terminal is not a child.
  expect(decideRole({ HOME_PARENT: 't1', HOME_SELF: 'vp-web', HC_TERMINAL_ID: 't1' }, ROOT, true).kind).toBe('home');
  expect(decideRole({}, ROOT, true).kind).toBe('home');
  expect(decideRole({}, ROOT, false).kind).toBe('off');
});

test('shortName and initManifest', () => {
  const taken = new Set<string>();
  expect(shortName('WES.ViewPoint.Web', taken)).toBe('web');
  expect(shortName('Other.Web', taken)).toBe('web2');
  const m = JSON.parse(initManifest('viewpoint-home', ['WES.ViewPoint.Web']));
  expect(m.agentPrefix).toBe('viewpo-');
  expect(m.repos[0]).toEqual({ name: 'web', path: 'WES.ViewPoint.Web' });
});

test('listText shows paths, agent state and effective profile', () => {
  const m = parseManifest(MANIFEST, 'h').manifest!;
  const text = listText(m, {
    root: ROOT,
    home: '/Users/x',
    configDir: '/Users/x/.claude-bedrock',
    terminal: 't1',
    terminals: [{ address: 't5', name: 'vp-web', parent: 't1', state: 'live' }],
  });
  expect(text).toMatch(/web\s+\/Users\/x\/work\/WES\.ViewPoint\.Web\s+open t5\s+\/Users\/x\/\.claude-bedrock/);
  expect(text).toMatch(/utils\s+\/Users\/x\/work\/Utils\s+closed\s+\/Users\/x\/\.claude-work/);
  expect(text).toMatch(/@us1: web \(task docs\/tasks\/us1\.md\)/);
});

test('a home repo registers /home and lists its repos', async ($, on) => {
  const { registered } = engine(on, { env: { HC_TERMINAL_ID: 't1' }, files: { [`${ROOT}/.claude/home.json`]: MANIFEST } });
  await start($);
  expect(registered).toEqual(['home']);
  const { text } = await home($, 'list');
  expect(text).toMatch(/home: 2 repos, agents named vp-<repo>/);
});

test('HOME_REPO_DISABLE=1 registers nothing', async ($, on) => {
  const { registered } = engine(on, { env: { HOME_REPO_DISABLE: '1' }, files: { [`${ROOT}/.claude/home.json`]: MANIFEST } });
  await start($);
  expect(registered).toEqual([]);
});

test('/home init writes a manifest once, then the session is home', async ($, on) => {
  const { writes } = engine(on, {});
  await start($);
  expect((await home($, 'list')).text).toMatch(/off here \(no \.claude\/home\.json\)/);
  expect((await home($, 'init ../Nope')).text).toMatch(/not found/);
  const done = await home($, 'init WES.ViewPoint.Web');
  expect(done.text).toMatch(/now a home session/);
  expect(JSON.parse(writes[`${ROOT}/.claude/home.json`] ?? '{}').repos[0].name).toBe('web');
  expect((await home($, 'init WES.ViewPoint.Web')).text).toMatch(/already exists/);
});

test('a child is confirmed by its hc name', async ($, on) => {
  engine(on, { env: { HOME_PARENT: 't1', HOME_SELF: 'vp-web', HC_TERMINAL_ID: 't2' }, hc: [{ address: 't2', name: 'vp-web', parent: 't1' }] });
  await start($);
  expect((await home($, 'list')).text).toMatch(/vp-web, a sub-agent of t1/);
});

test('an inherited HOME_PARENT in another terminal stays off', async ($, on) => {
  engine(on, { env: { HOME_PARENT: 't1', HOME_SELF: 'vp-web', HC_TERMINAL_ID: 't9' }, hc: [{ address: 't9', name: 'other' }] });
  await start($);
  expect((await home($, 'list')).text).toMatch(/off here \(this terminal is not vp-web\)/);
});
