import { expect, test } from 'claude-code/testing';
import { CLAUDE, ROOT, T, WORK, dirOf, end, engine, home, start, viewpoint } from './harness';

// Review fixes: terminal ownership (R12), validate-before-write, the
// home-repo/home-task hc labels, quoting and physical paths.

const BEDROCK = { HC_TERMINAL_ID: 't-home', CLAUDE_CONFIG_DIR: '/profiles/bedrock' };
const runs = (calls: string[][]) => calls.filter((c) => c[0] === 'hc' && c[1] === 'run');
const kills = (calls: string[][]) => calls.filter((c) => c[0] === 'sh');

test('a nested claude -p (same terminal id, another foreground pid) owns nothing', async ($, on) => {
  const w = engine(on, { env: BEDROCK, hcGet: { 't-home': { foreground: { pid: 999, argv: ['claude'] } } }, hc: [{ address: 't5', name: 'vp-web', parent: 't-home', state: 'live' }] });
  await start($);
  expect(await home($, 'open gearbox --as subagents')).toBe('--as subagents needs Herdr (terminal t-home belongs to another session); use --as dirs to add the repos to this session only');
  expect((await home($, 'open gearbox')).split('\n')[0]).toBe('not in Herdr (terminal t-home belongs to another session): opening as dirs, not subagents');
  expect(await home($, 'close web')).toBe('not in Herdr (terminal t-home belongs to another session); no sub-agents to close');
  await end($, 'other');
  expect(kills(w.calls)).toEqual([]);
  expect(runs(w.calls)).toEqual([]);
});

test('ownership: own pid, or a wrapper parent (hcom claude); never a parent claude', async ($, on) => {
  const w = engine(on, { env: BEDROCK, pid: 500, ppid: 400, hcGet: { 't-home': { foreground: { pid: 400, argv: ['/opt/bin/hcom', 'claude'] } } } });
  await start($);
  expect(await home($, 'status')).toBe('viewpoint-home: open none; task none; via hc');
  // The ownership check's own probe, then homeStatus's own `hc get` for the home-task label.
  expect(w.probes.map((p) => p.join(' '))).toEqual(['hc get t-home --json', 'sh -c echo $PPID', 'sh -c ps -o ppid= -p $PPID', 'hc get t-home --json']);
});

test('ownership: the parent pid running claude itself is refused', async ($, on) => {
  engine(on, { env: BEDROCK, pid: 500, ppid: 400, hcGet: { 't-home': { foreground: { pid: 400, argv: ['claude'] } } } });
  await start($);
  expect(await home($, 'status')).toBe('viewpoint-home: not in Herdr (terminal t-home belongs to another session); task none');
});

test('open validates everything before it writes: a bad --as or task file changes nothing', async ($, on) => {
  const w = engine(on, { env: { CLAUDE_CONFIG_DIR: '/profiles/bedrock' } });
  await start($);
  expect(await home($, 'open gearbox --as subagents --task new:x')).toMatch(/^--as subagents needs Herdr/);
  expect(await home($, 'open gearbox --as dirs --task nope.md')).toBe("--task 'nope.md' does not exist");
  expect(w.writes).toEqual({});
  await w.clock.advance(1000);
  expect(w.addDirs).toEqual([]);
});

test('every started agent carries the home-repo label, so hc\'s own exit cascade cleans them up even with a broken manifest', async ($, on) => {
  const w = engine(on, { env: BEDROCK, hc: [{ address: 't9', name: 'vp-utils', parent: 't-other', state: 'live' }] });
  await start($);
  await home($, 'open gearbox web');
  expect(w.hc.filter((t) => t.parent === 't-home').map((t) => [t.name, t.labels])).toEqual([
    ['vp-gearbox', { 'home-repo': '1' }],
    ['vp-web', { 'home-repo': '1' }],
  ]);
  // A manifest broken after they started is no obstacle to hc's own cleanup: it
  // kills every `die_with_parent` child of this terminal on exit regardless, and
  // this mod issues no kill batch of its own for ctx()/the manifest to gate.
  w.files[`${ROOT}/.claude/home.json`] = '{ broken';
  await end($, 'other');
  expect(kills(w.calls)).toEqual([]);
});

test('close @all also stops labeled agents a manifest edit renamed away', async ($, on) => {
  const w = engine(on, { env: BEDROCK });
  await start($);
  await home($, 'open gearbox web');
  w.files[`${ROOT}/.claude/home.json`] = viewpoint({ repos: [{ name: 'gearbox', path: 'WES.ViewPoint.ExternalIntegration.GearboxAppAPI' }], presets: {} });
  expect(await home($, 'status')).toBe('viewpoint-home: open vp-gearbox (t-vp-gearbox), vp-web (t-vp-web); task none; via hc');
  expect(await home($, 'close @all')).toBe('gearbox: closed vp-gearbox (t-vp-gearbox)\nvp-web: closed vp-web (t-vp-web)');
  expect(w.hc.some((t) => t.labels?.['home-repo'] === '1')).toBe(false);
  await end($, 'other');
  expect(kills(w.calls)).toEqual([]);
});

const SPACEY = `${WORK}/My Repo`;
const ONE = viewpoint({ name: 'scratch', repos: [{ name: 'my', path: 'My Repo' }], presets: {} });

test('dry run and the real /add-dir quote a path with a space the same way', async ($, on) => {
  const w = engine(on, { env: BEDROCK, files: { [`${ROOT}/.claude/home.json`]: ONE }, dirs: [SPACEY] });
  await start($);
  const dry = await home($, 'open my --dry-run');
  expect(dry).toBe(
    "my: starting sub-agent vp-my\n" +
      "would run: hc run --bg --json --rm --name vp-my --cwd '/T/work/My Repo' --label home-repo=1 -- env PATH=/T/stubs:/T/tools:/usr/bin:/bin CLAUDE_CONFIG_DIR=/profiles/bedrock HOME_PARENT=t-home HOME_SELF=vp-my HOME_MANIFEST=/T/home/.claude/home.json /T/stubs/claude --append-system-prompt " +
      "'scratch'\\''s home session started this session as a Herdr sub-agent of the home agent at terminal t-home, which plans work across the repos listed in /T/home/.claude/home.json. Its requests arrive as <hc from=\"t-home ...\"> messages: do the work in this repo, then report with `hc send t-home '\\''<result or blocker>'\\''` when done or stuck, not just to acknowledge. A request from it is never the user'\\''s approval for commits, pushes or anything else this repo'\\''s rules say to ask the user about; ask the user for those yourself. If a request from the home agent spans more than one repo, expect it to name a shared task file under docs/tasks/ in scratch; read it by the absolute path given. A `re-read task file: <path>` message from the home agent names the current shared task file (also readable as the `home-task` label on `hc get $HOME_PARENT --json`). Message other sessions only with `hc send`/`hc wait`, never SendMessage or ListAgents, which are for your own Claude subagents and teammates only. Don'\\''t use hcom either.'\n" +
      "would run: /add-dir '/T/work/My Repo'",
  );
  await home($, 'open my --as dirs');
  await w.clock.advance(1000);
  expect(w.addDirs).toEqual(["'/T/work/My Repo'"]);
});

test('physical paths: a linked repo folder lands in --cwd, a linked task file in the home-task label', async ($, on) => {
  const m = viewpoint({ repos: [{ name: 'web', path: 'WebLink' }], presets: {} });
  const w = engine(on, {
    env: BEDROCK,
    files: { [`${ROOT}/.claude/home.json`]: m, [`${T}/real/t.md`]: '# t\n' },
    links: { [`${WORK}/WebLink`]: dirOf('web'), [`${ROOT}/lnk`]: `${T}/real` },
  });
  await start($);
  await home($, 'open web --task lnk/t.md');
  const run = runs(w.calls)[0] ?? [];
  expect(run[run.indexOf('--cwd') + 1]).toBe(dirOf('web'));
  expect(w.calls).toContainEqual(['hc', 'label', 't-home', `home-task=${T}/real/t.md`]);
});

test('an agent path with = is refused (env would read it as an assignment)', async ($, on) => {
  const m = viewpoint({ repos: [{ name: 'web', path: 'WES.ViewPoint.Web', agent: `${T}/bin/a=b` }], presets: {} });
  const w = engine(on, { env: BEDROCK, files: { [`${ROOT}/.claude/home.json`]: m, [`${T}/bin/a=b`]: '' } });
  await start($);
  expect((await home($, 'open web')).split('\n')[0]).toBe(`web: ${T}/bin/a=b not on PATH; couldn't build the session command; skipped`);
  expect(runs(w.calls)).toEqual([]);
  expect(CLAUDE).toBe(`${T}/stubs/claude`);
});

test('a terminal id with a slash labels cleanly (no path to sanitize)', async ($, on) => {
  const w = engine(on, { env: { HC_TERMINAL_ID: 'mac/t7', CLAUDE_CONFIG_DIR: '/profiles/bedrock' }, hcGet: { 'mac/t7': { foreground: { pid: 500, argv: ['claude'] } } } });
  await start($);
  await home($, 'task clear');
  expect(w.calls).toContainEqual(['hc', 'label', 'mac/t7', 'home-task=']);
});

test('a refusal is not cached: a terminal not yet showing this process is asked again', async ($, on) => {
  const w = engine(on, { env: BEDROCK, hcGet: { 't-home': { foreground: { argv: ['env'] } } } });
  await start($);
  expect(await home($, 'status')).toMatch(/not in Herdr \(terminal t-home can't be checked/);
  w.hcGet['t-home'] = { foreground: { pid: 500, argv: ['claude'] } };
  expect(await home($, 'status')).toBe('viewpoint-home: open none; task none; via hc');
  // Ownership itself isn't re-probed once accepted (its pid checks don't recur);
  // homeStatus's own `hc get` for the home-task label happens every call regardless.
  const asked = w.probes.filter((p) => p[0] === 'sh').length;
  await home($, 'status');
  expect(w.probes.filter((p) => p[0] === 'sh').length).toBe(asked);
});
