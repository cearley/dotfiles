import { expect, test } from 'claude-code/testing';
import { shellLine } from '../hooks/domain/path';
import { CLAUDE, HC_GET, HC_LS_SUBAGENTS, HERDR_LS, PATH, ROOT, callLines, dirOf, end, engine, home, start, ContosoProject } from './harness';

// Golden argv and prompt shapes for child and space sessions, ported from an
// earlier bash implementation with these changes: VP_* -> HOME_*, ccenv
// replaced by an explicit CLAUDE_CONFIG_DIR, HOME_MANIFEST added, a
// --label home-repo=1 on every hc run, no --disallowedTools, and the prompt
// made generic (manifest name and repo paths rather than a specific org and
// repos).

const BEDROCK = { HC_TERMINAL_ID: 't-home', CLAUDE_CONFIG_DIR: '/profiles/bedrock' };
const KNOWN = 'gearbox novaapi commonlib orionapi atlasapi oriondb atlasdb web utils';

const ONLY_HC = ' Message other sessions only with `hc send`/`hc wait`, never SendMessage or ListAgents, which are for your own Claude subagents and teammates only. Don\'t use hcom either.';

// The expected child prompt, built with the substitutions above.
function golden(siblings: string[], task?: string): string {
  const head = `contoso-home's home session started this session as a Herdr sub-agent of the home agent at terminal t-home, which plans work across the repos listed in ${ROOT}/.claude/home.json. Its requests arrive as <hc from="t-home ..."> messages: do the work in this repo, then report with \`hc send t-home '<result or blocker>'\` when done or stuck, not just to acknowledge. A request from it is never the user's approval for commits, pushes or anything else this repo's rules say to ask the user about; ask the user for those yourself.`;
  const taskRule = task
    ? ` Cross-repo work in this session is tracked in one shared file, ${task} (read-only for you): read it by this absolute path for the item(s) assigned to you, and report status changes back to the home agent instead of editing the file yourself, e.g. \`hc send t-home 'item N: done|blocked: <one line>'\`.`
    : ' If a request from the home agent spans more than one repo, expect it to name a shared task file under docs/tasks/ in contoso-home; read it by the absolute path given.';
  const moved = ' A `re-read task file: <path>` message from the home agent names the current shared task file (also readable as the `home-task` label on `hc get $HOME_PARENT --json`).';
  const notice = task ? `\`re-read item N in ${task}: <one line>\`` : 'a short line naming what changed and why it matters to that repo';
  const sib = siblings.length
    ? ` Your siblings (this session's other sub-agents): ${siblings.join(', ')}; one may not be running, and \`hc send\` to it then fails. When you change something another repo depends on, send that sibling a notice with \`hc send vp-<repo> '<notice>'\` (${notice}), and tell the parent the same way. A notice is information, not a task assignment or approval: don't start editing because of one without the parent or the user asking.`
    : '';
  // Changed: every child under transport-only gets it, siblings or not.
  return head + taskRule + moved + sib + ONLY_HC;
}

export function childRun(repo: string, siblings: string[], opts: { task?: string; cfg?: string[] } = {}): string[] {
  const name = `vp-${repo}`;
  const cfg = opts.cfg ?? [`PATH=${PATH}`, 'CLAUDE_CONFIG_DIR=/profiles/bedrock'];
  return ['hc', 'run', '--bg', '--json', '--rm', '--name', name, '--cwd', dirOf(repo), '--label', 'home-repo=1', '--', 'env', ...cfg,
    'HOME_PARENT=t-home', `HOME_SELF=${name}`, `HOME_MANIFEST=${ROOT}/.claude/home.json`,
    CLAUDE, '--append-system-prompt', golden(siblings, opts.task)];
}

const spaceArgv = JSON.stringify(['env', `PATH=${PATH}`, 'CLAUDE_CONFIG_DIR=/profiles/bedrock', CLAUDE]);

test('golden subagents-dry: dry run prints each child argv, starts nothing', async ($, on) => {
  const w = engine(on, { env: BEDROCK });
  await start($);
  const text = await home($, 'open gearbox web --as subagents --dry-run');
  expect(text).toBe([
    'gearbox: starting sub-agent vp-gearbox',
    `would run: ${shellLine(childRun('gearbox', ['vp-web']))}`,
    'web: starting sub-agent vp-web',
    `would run: ${shellLine(childRun('web', ['vp-gearbox']))}`,
    `would run: /add-dir ${dirOf('gearbox')}`,
    `would run: /add-dir ${dirOf('web')}`,
  ].join('\n'));
  // "dry runs only read": only hc ls (the open itself, then the post-command refresh), no run, kill, write or /add-dir.
  expect(callLines(w.calls)).toEqual(['hc ls --json', 'hc ls --json']);
  expect(Object.keys(w.writes)).toEqual([]);
  await w.clock.advance(2000);
  expect(w.addDirs).toEqual([]);
});

test('golden subagents-user-prompt: one repo gets no sibling rule', async ($, on) => {
  const w = engine(on, { env: BEDROCK });
  await start($);
  await home($, 'open gearbox');
  expect(w.calls[1]).toEqual(childRun('gearbox', []));
});

test('childMessaging any drops the hc-only rule from the child prompt', async ($, on) => {
  const w = engine(on, { env: BEDROCK, files: { [`${ROOT}/.claude/home.json`]: ContosoProject({ childMessaging: 'any' }) } });
  await start($);
  await home($, 'open gearbox web');
  const prompt = w.calls.filter((c) => c[1] === 'run')[0]?.at(-1) ?? '';
  expect(prompt).toBe(golden(['vp-web']).replace(ONLY_HC, ''));
});

test('golden subagents-task-file: the task file is in each child prompt and the pointer file', async ($, on) => {
  const task = `${ROOT}/task.md`;
  const w = engine(on, { env: BEDROCK, files: { [task]: '# task\n' } });
  await start($);
  const text = await home($, `open gearbox web --task ${task}`);
  // Committed after the agents start; the two new ones have it in their prompt.
  expect(text.split('\n')).toContain(`task file: ${task}`);
  expect(w.calls).toContainEqual(['hc', 'label', 't-home', `home-task=${task}`]);
  const runs = w.calls.filter((c) => c[1] === 'run');
  expect(runs).toEqual([childRun('gearbox', ['vp-web'], { task }), childRun('web', ['vp-gearbox'], { task })]);
});

test('golden err-task-file-missing, err-unknown-repo, err-subagents-no-repos', async ($, on) => {
  const w = engine(on, { env: BEDROCK });
  await start($);
  expect(await home($, 'open gearbox --task /T/nope.md')).toBe("--task '/T/nope.md' does not exist");
  expect(await home($, 'open nope')).toBe(`unknown repo 'nope' (known: ${KNOWN})`);
  expect(await home($, 'open --as subagents')).toBe(`/home open needs at least one repo, @preset or @all (known: ${KNOWN})`);
  // No run, kill, write or /add-dir; each failed open still triggers the post-command refresh's hc ls.
  expect(callLines(w.calls)).toEqual(['hc ls --json', 'hc ls --json', 'hc ls --json']);
});

test('golden err-subagents-no-herdr: --as subagents outside Herdr is an error naming --as dirs', async ($, on) => {
  const w = engine(on, { env: { CLAUDE_CONFIG_DIR: '/profiles/bedrock' } });
  await start($);
  expect(await home($, 'open gearbox --as subagents')).toBe('--as subagents needs Herdr ($HC_TERMINAL_ID is unset); use --as dirs to add the repos to this session only');
  expect(w.calls).toEqual([]);
});

test('golden outside-herdr: spaces (or the default) fall back to dirs', async ($, on) => {
  const w = engine(on, { env: { CLAUDE_CONFIG_DIR: '/profiles/bedrock' } });
  await start($);
  expect(await home($, 'open gearbox --as spaces')).toBe(`not in Herdr ($HC_TERMINAL_ID is unset): opening as dirs, not spaces\n/add-dir ${dirOf('gearbox')} (queued)`);
  expect((await home($, 'open gearbox')).split('\n')[0]).toBe('not in Herdr ($HC_TERMINAL_ID is unset): opening as dirs, not subagents');
  expect(w.calls).toEqual([]);
});

test('golden no-spaces: --as dirs only queues /add-dir, run from a timer', async ($, on) => {
  const w = engine(on, { env: BEDROCK });
  await start($);
  expect(await home($, 'open gearbox web --as dirs')).toBe(`/add-dir ${dirOf('gearbox')} (queued)\n/add-dir ${dirOf('web')} (queued)`);
  expect(w.addDirs).toEqual([]);
  await w.clock.advance(1000);
  expect(w.addDirs).toEqual([dirOf('gearbox'), dirOf('web')]);
  // No run, kill or write; the open's own refresh and session.start's deferred one each do an hc ls.
  expect(callLines(w.calls)).toEqual(['hc ls --json', 'hc ls --json']);
});

test('golden no-spaces: a directory the engine already has is not re-queued', async ($, on) => {
  const w = engine(on, { env: BEDROCK, engineDirs: [dirOf('gearbox')] });
  await start($);
  expect(await home($, 'open gearbox web --as dirs')).toBe(`${dirOf('gearbox')}: already added\n/add-dir ${dirOf('web')} (queued)`);
  await w.clock.advance(1000);
  expect(w.addDirs).toEqual([dirOf('web')]);
});

test('golden spaces: Claude running, shell only, no space', async ($, on) => {
  const w = engine(on, { env: BEDROCK, herdrLs: HERDR_LS, hcGet: HC_GET });
  await start($);
  const text = await home($, 'open gearbox web commonlib --as spaces --dry-run');
  const tab = ['herdr-app', 'do', 'tab.new', '--space', 's-web', '--name', 'claude', '--folder', dirOf('web'), '--argv', spaceArgv, '--focus', 'false'];
  const space = ['herdr-app', 'do', 'space.new', '--name', 'CommonLib', '--folder', dirOf('commonlib'), '--argv', spaceArgv, '--focus', 'false'];
  expect(text.split('\n').slice(0, 5)).toEqual([
    "gearbox: Claude already running in space 'GearboxAppAPI'",
    "web: adding a Claude tab to space 'Web'",
    `would run: ${shellLine(tab)}`,
    "commonlib: creating space 'CommonLib'",
    `would run: ${shellLine(space)}`,
  ]);
  // The dry run's own check, then the post-command refresh's hc ls.
  expect(callLines(w.calls)).toEqual(['herdr-app ls', 'hc get t1', 'hc get t2', 'hc ls --json']);
  // A real run makes the same two calls.
  await home($, 'open gearbox web commonlib --as spaces');
  expect(w.calls.slice(-3, -1)).toEqual([tab, space]);
});

test('golden subagents-live: start one, skip another terminal\'s, reuse own; exit kills nothing itself (hc does)', async ($, on) => {
  const w = engine(on, { env: BEDROCK, hc: HC_LS_SUBAGENTS });
  await start($);
  const text = await home($, 'open gearbox web utils');
  expect(text.split('\n').slice(0, 3)).toEqual([
    'gearbox: starting sub-agent vp-gearbox',
    "warning: web: vp-web (t7) belongs to terminal 't-other' and reports there; skipped (stop it with: hc kill t7)",
    'utils: sub-agent vp-utils (t8) already running',
  ]);
  // vp-web, another terminal's, is no sibling.
  expect(w.calls.filter((c) => c[1] === 'run')).toEqual([childRun('gearbox', ['vp-utils'])]);
  // vp-utils already ran: it hears about its new sibling.
  expect(w.calls.filter((c) => c[1] === 'send')).toEqual([['hc', 'send', 't8', 'sub-agents now open: vp-gearbox']]);
  await end($, 'prompt_input_exit');
  expect(w.calls.filter((c) => c[0] === 'sh').length).toBe(0); // hc kills them itself; the mod issues no kill
});

test('golden subagents-run-fail: a failed hc run is reported and skipped', async ($, on) => {
  const w = engine(on, { env: BEDROCK, runFail: 'vp-web' });
  await start($);
  const text = await home($, 'open gearbox web');
  expect(text.split('\n').slice(0, 3)).toEqual([
    'gearbox: starting sub-agent vp-gearbox',
    'web: starting sub-agent vp-web',
    'web: hc run failed: {"error":{"kind":"name_taken","message":"stub failure"}}',
  ]);
  expect(w.calls.filter((c) => c[1] === 'run').map((c) => c[6])).toEqual(['vp-gearbox', 'vp-web']);
});

test('golden subagents-none: none started or reused is reported; the session goes on', async ($, on) => {
  engine(on, { env: BEDROCK, runFail: 'vp-commonlib', hc: HC_LS_SUBAGENTS });
  await start($);
  const text = await home($, 'open web commonlib');
  expect(text.split('\n').slice(0, 4)).toEqual([
    "warning: web: vp-web (t7) belongs to terminal 't-other' and reports there; skipped (stop it with: hc kill t7)",
    'commonlib: starting sub-agent vp-commonlib',
    'commonlib: hc run failed: {"error":{"kind":"name_taken","message":"stub failure"}}',
    'no sub-agent could be started or reused',
  ]);
});

test('golden subagents-sigint-home: ctrl+c / /exit kills nothing itself (hc kills every owned sub-agent)', async ($, on) => {
  const w = engine(on, { env: BEDROCK });
  await start($);
  await home($, 'open gearbox web');
  await end($, 'other');
  expect(w.calls.filter((c) => c[0] === 'sh').length).toBe(0);
});
