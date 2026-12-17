import { expect, test } from 'claude-code/testing';
import { countStatuses, parseTaskFile } from '../hooks/domain/taskfile';
import { ROOT, end, engine, home, start } from './harness';

// Covers the task file parser, bare /home (pane or text), the pane's
// rows, the status line and its poll, and the roles that get neither.

const BEDROCK = { HC_TERMINAL_ID: 't-home', CLAUDE_CONFIG_DIR: '/profiles/bedrock' };
const TASK = `${ROOT}/docs/tasks/2026-12-10-US-1.md`;
const lsCount = (calls: string[][]) => calls.filter((c) => c[0] === 'hc' && c[1] === 'ls').length;

// Shaped like viewpoint-home's docs/tasks files: prose, then a table.
const TASK_TEXT = [
  '# US 1',
  '',
  'Writer: home agent only. Sub-agents report `item N: done|blocked: <one line>`.',
  '',
  '| # | Owner | Status | Item | Outcome |',
  '|---|-------|--------|------|---------|',
  '| 1 | vp-oriondb | done | Draft the script. | 2026-12-10: drafted, not run. |',
  '| 2 | human (Alex) | todo | Renew the token \\| before Monday. | |',
  '| 3 | vp-gearbox + vp-web | **doing** | Phase 3 normalizer. | ready, uncommitted |',
  '| 4 | vp-web | blocked | Web media. | waits on item 3 |',
  '| x | vp-web | done | not a number | |',
  '| 5 | vp-web | later | not a status | |',
  '| 6 | vp-web |',
  '',
].join('\n');

const PANE = {
  plugin: 'home-repo',
  component: 'Pane',
  requestId: 'home',
  surface: 'terminal',
  props: { title: 'home: viewpoint-home', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const;

test('the task parser reads table rows by their header and skips the rest', () => {
  const items = parseTaskFile(TASK_TEXT, 'vp-');
  expect(items.map((i) => [i.n, i.owner, i.status])).toEqual([
    [1, 'vp-oriondb', 'done'],
    [2, 'human (Alex)', 'todo'],
    [3, 'vp-gearbox + vp-web', 'doing'],
    [4, 'vp-web', 'blocked'],
  ]);
  expect(items[0]?.outcome).toBe('2026-12-10: drafted, not run.');
  expect(items[1]?.text).toBe('Renew the token | before Monday.');
  expect(countStatuses(items)).toEqual({ todo: 1, doing: 1, blocked: 1, done: 1 });
});

test('the task parser reads numbered lists, skips code fences, keeps the first of a number', () => {
  const text = [
    '1. [doing] vp-web: wire the pane — half done',
    '2) status: done; owner: vp-gearbox; register the form',
    '- 3. `blocked` vp-db waits on the DBA',
    '4. no status word here',
    '6. done is a bare word here, not a marker',
    '```',
    '5. [todo] inside a fence',
    '```',
    '1. [done] a repeated number',
    'Plain prose with todo in it.',
  ].join('\n');
  const items = parseTaskFile(text, 'vp-');
  expect(items).toEqual([
    { n: 1, owner: 'vp-web', status: 'doing', text: 'vp-web: wire the pane', outcome: 'half done' },
    { n: 2, owner: 'vp-gearbox', status: 'done', text: 'register the form', outcome: '' },
    { n: 3, owner: 'vp-db', status: 'blocked', text: 'vp-db waits on the DBA', outcome: '' },
  ]);
  expect(parseTaskFile('')).toEqual([]);
  expect(parseTaskFile('| # | Status |\n|---|---|\n| 1 | done |')).toEqual([{ n: 1, owner: '', status: 'done', text: '', outcome: '' }]);
});

test('a numbered preamble before the table gives way to the table rows', () => {
  const text = [
    'Rules:',
    '1. Mark an item done only when verified.',
    '2. A blocked item names what it waits on.',
    '',
    '| # | Owner | Status | Item | Outcome |',
    '|---|---|---|---|---|',
    '| 1 | vp-web | todo | one | |',
    '| 2 | vp-web | doing | two | |',
    '| 3 | vp-web | blocked | three | |',
  ].join('\n');
  expect(parseTaskFile(text, 'vp-').map((i) => [i.n, i.status, i.text])).toEqual([
    [1, 'todo', 'one'],
    [2, 'doing', 'two'],
    [3, 'blocked', 'three'],
  ]);
});

test('bare /home where nothing draws (claude -p) answers the /home status line, opens no pane', async ($, on) => {
  const w = engine(on, { env: BEDROCK, surfaces: [] });
  await start($);
  const status = await home($, 'status');
  expect(await home($, '')).toBe(status);
  expect(status).toBe('viewpoint-home: open none; task none; via hc');
  expect(w.panes).toEqual([]);
});

test('bare /home with the pane unplaced answers the status line and leaves no pane waiting', async ($, on) => {
  const w = engine(on, { env: BEDROCK, unplaced: 'no-surface' });
  await start($);
  expect(await home($, '')).toBe('viewpoint-home: open none; task none; via hc');
  expect(w.panes).toEqual([]);
});

test('bare /home toggles the pane, which lists each repo agent and the task counts', async ($, on) => {
  const w = engine(on, {
    env: BEDROCK,
    files: { [TASK]: TASK_TEXT },
    hcGet: { 't-home': { foreground: { pid: 500, argv: ['claude'], cwd: ROOT }, labels: { 'home-task': TASK } } },
    hc: [
      { address: 't7', name: 'vp-web', parent: 't-home', state: 'live', status: 'working' },
      { address: 't9', name: 'vp-utils', parent: 't-other', state: 'live' },
    ],
  });
  await start($);
  expect(await home($, '')).toBe('home pane open; /home closes it.');
  expect(w.panes).toEqual(['home']);
  const ui = await $.ui.mount(PANE);
  expect((await ui.find({ type: 'Text', text: /via/ }))?.text).toBe('viewpoint-home · via hc');
  expect((await ui.find({ type: 'Text', text: /^task:/ }))?.text).toBe(`task: ${TASK}`);
  expect((await ui.find({ type: 'Text', text: /^Sub-agents/ }))?.text).toBe('Sub-agents 1/9 open');
  expect((await ui.find({ type: 'Text', text: /^web / }))?.text).toMatch(/^web\s+open t7 working$/);
  expect((await ui.find({ type: 'Text', text: /^utils / }))?.text).toMatch(/^utils\s+elsewhere t9$/);
  expect((await ui.find({ type: 'Text', text: /^gearbox / }))?.text).toMatch(/^gearbox\s+closed$/);
  expect((await ui.find({ type: 'Text', text: /^Tasks:/ }))?.text).toBe('Tasks: 1 todo · 1 doing · 1 blocked · 1 done');
  expect((await ui.find({ type: 'Text', text: /blocked vp-web/ }))?.text).toBe(' 4 blocked vp-web: waits on item 3');
  expect(await ui.find({ type: 'Text', text: /Draft the script/ })).toBe(undefined);
  await ui.unmount();
  expect(await home($, '')).toBe('home pane closed.');
  expect(w.panes).toEqual([]);
});

test('the status line counts open agents and open task items, polls, and clears when nothing is left', async ($, on) => {
  const w = engine(on, { env: BEDROCK, files: { [TASK]: TASK_TEXT } });
  await start($);
  await w.clock.advance(1000);
  // Nothing open and no task file: cleared, after the one hc ls that found it so.
  expect(w.statuses).toEqual([undefined]);
  expect(w.calls).toEqual([['hc', 'ls', '--json']]);
  await home($, `task ${TASK}`);
  expect(w.statuses.at(-1)).toBe('home: 0/9 open · task 1 todo 1 doing 1 blocked');
  await home($, 'open web');
  expect(w.statuses.at(-1)).toBe('home: 1/9 open · task 1 todo 1 doing 1 blocked');
  w.files[TASK] = TASK_TEXT.replace('| 4 | vp-web | blocked |', '| 4 | vp-web | done |');
  const before = lsCount(w.calls);
  await w.clock.advance(5000);
  expect(lsCount(w.calls)).toBe(before + 1);
  expect(w.statuses.at(-1)).toBe('home: 1/9 open · task 1 todo 1 doing');
  await home($, 'close web');
  await home($, 'task clear');
  expect(w.statuses.at(-1)).toBe(undefined);
  const after = lsCount(w.calls);
  await w.clock.advance(20000);
  expect(lsCount(w.calls)).toBe(after);
});

test('a blocked repo agent is called out in the status line, not just buried in the pane; one another terminal owns is not', async ($, on) => {
  const w = engine(on, {
    env: BEDROCK,
    hc: [
      { address: 't7', name: 'vp-web', parent: 't-home', state: 'live', status: 'blocked' },
      { address: 't8', name: 'vp-gearbox', parent: 't-other', state: 'live', status: 'blocked' },
    ],
  });
  await start($);
  await home($, '');
  expect(w.statuses.at(-1)).toBe('home: 1/9 open · 1 waiting on you');
  const ui = await $.ui.mount(PANE);
  expect((await ui.find({ type: 'Text', text: /^web / }))?.text).toMatch(/^web\s+open t7 blocked$/);
  expect((await ui.find({ type: 'Text', text: /^gearbox / }))?.text).toMatch(/^gearbox\s+elsewhere t8 blocked$/);
  await ui.unmount();
});

test('a child shows which home terminal it reports to, once, and never polls', async ($, on) => {
  const w = engine(on, { env: { HOME_PARENT: 't-home', HOME_SELF: 'vp-web', HC_TERMINAL_ID: 't7' }, hc: [{ address: 't7', name: 'vp-web', parent: 't-home', state: 'live' }] });
  await start($);
  const ls = lsCount(w.calls);
  await w.clock.advance(20000);
  expect(w.statuses).toEqual(['vp-web → t-home']);
  expect(lsCount(w.calls)).toBe(ls);
  expect(await home($, '')).toBe('this session is vp-web, a sub-agent of t-home.');
  expect(w.panes).toEqual([]);
});

test('off and HOME_REPO_DISABLE=1: no status, no poll, and the pane draw goes to the engine', async ($, on) => {
  const w = engine(on, { env: { ...BEDROCK, HOME_REPO_DISABLE: '1' }, files: { [TASK]: TASK_TEXT } });
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e);
    return <Text>engine</Text>;
  });
  await start($);
  await w.clock.advance(20000);
  expect(w.statuses).toEqual([]);
  expect(w.calls).toEqual([]);
  const ui = await $.ui.mount(PANE);
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine');
  await ui.unmount();
});

test('off for want of a manifest: no status and no poll', async ($, on) => {
  const w = engine(on, { env: BEDROCK, files: { [`${ROOT}/.claude/home.json`]: '' } });
  delete w.files[`${ROOT}/.claude/home.json`];
  await start($);
  await w.clock.advance(20000);
  expect(await home($, '')).toMatch(/^home-repo is off here \(no \.claude\/home\.json\)/);
  expect(w.statuses).toEqual([]);
  expect(w.calls).toEqual([]);
  expect(w.panes).toEqual([]);
});

const withState = (state: { task?: string }): { files: Record<string, string>; hcGet: Record<string, object> } => ({
  files: { [TASK]: TASK_TEXT },
  hcGet: state.task ? { 't-home': { foreground: { pid: 500, argv: ['claude'], cwd: ROOT }, labels: { 'home-task': state.task } } } : {},
});

test('a draw with no poll (a reloaded copy) starts exactly one', async ($, on) => {
  const w = engine(on, { env: BEDROCK });
  w.panes.push('home'); // the engine kept the pane through the reload
  for (let i = 0; i < 2; i++) {
    const ui = await $.ui.mount(PANE);
    await ui.unmount();
  }
  await w.clock.settle();
  expect(lsCount(w.calls)).toBe(1);
  await w.clock.advance(5000);
  expect(lsCount(w.calls)).toBe(2);
});

test('closing the pane keeps the poll for a task status line, and stops it without one', async ($, on) => {
  const w = engine(on, { env: BEDROCK, ...withState({ task: TASK }) });
  await start($);
  await w.clock.advance(1000); // the refresh session.start queues
  await home($, '');
  expect(await home($, '')).toBe('home pane closed.');
  let n = lsCount(w.calls);
  await w.clock.advance(5000);
  expect(lsCount(w.calls)).toBe(n + 1);
  await home($, 'task clear');
  await home($, '');
  await home($, '');
  n = lsCount(w.calls);
  await w.clock.advance(20000);
  expect(lsCount(w.calls)).toBe(n);
  expect(w.statuses.at(-1)).toBe(undefined);
});

test('an unplaced pane leaves no poll behind', async ($, on) => {
  const w = engine(on, { env: BEDROCK, unplaced: 'narrow' });
  await start($);
  await w.clock.advance(1000); // the refresh session.start queues
  await home($, '');
  const n = lsCount(w.calls);
  await w.clock.advance(20000);
  expect(lsCount(w.calls)).toBe(n);
});

test('hc ls failing: ? rows and ?/9 open, and the poll backs off to 30 s after 3 failures', async ($, on) => {
  const w = engine(on, { env: BEDROCK, hcLsFails: true, ...withState({ task: TASK }) });
  await start($);
  await w.clock.advance(1000); // the refresh session.start queues
  await home($, '');
  expect(w.statuses.at(-1)).toBe('home: ?/9 open · task 1 todo 1 doing 1 blocked');
  const ui = await $.ui.mount(PANE);
  expect((await ui.find({ type: 'Text', text: /^Sub-agents/ }))?.text).toBe('Sub-agents ?/9 open (hc ls failed)');
  expect((await ui.find({ type: 'Text', text: /^web / }))?.text).toMatch(/^web\s+\?$/);
  await ui.unmount();
  // Failures 1 and 2 at 1 s (start, /home), 3 at the 6 s tick: from there
  // every 30 s, so nothing until 36 s.
  await w.clock.advance(10000);
  const n = lsCount(w.calls);
  await w.clock.advance(24000);
  expect(lsCount(w.calls)).toBe(n);
  w.hcLs.fail = false;
  await w.clock.advance(5000);
  expect(lsCount(w.calls)).toBe(n + 1);
  await w.clock.advance(5000);
  expect(lsCount(w.calls)).toBe(n + 2);
});

test('an unreadable task file shows task unreadable', async ($, on) => {
  const w = engine(on, { env: BEDROCK, ...withState({ task: `${ROOT}/gone.md` }) });
  await start($);
  await w.clock.advance(1000);
  expect(w.statuses.at(-1)).toBe('home: 0/9 open · task unreadable');
});

test('an older refresh that finishes after a newer one neither writes nor restarts the poll', async ($, on) => {
  const w = engine(on, { env: BEDROCK, ...withState({ task: TASK }) });
  await start($);
  await w.clock.advance(1000);
  expect(w.statuses.at(-1)).toBe('home: 0/9 open · task 1 todo 1 doing 1 blocked');
  w.hcLs.delayNext = 3000; // the next tick's hc ls answers 3 s late
  await w.clock.advance(5000);
  await home($, 'task clear');
  const shown = w.statuses.length;
  expect(w.statuses.at(-1)).toBe(undefined);
  await w.clock.advance(20000);
  expect(w.statuses.length).toBe(shown);
  expect(lsCount(w.calls)).toBe(4); // start, the late tick, task clear's own notify + its refresh: no poll after
});

test('session.end stops the poll, whatever the reason', async ($, on) => {
  const w = engine(on, { env: BEDROCK, ...withState({ task: TASK }) });
  await start($);
  await w.clock.advance(1000);
  await end($, 'clear');
  const n = lsCount(w.calls);
  await w.clock.advance(20000);
  expect(lsCount(w.calls)).toBe(n);
});

test('a tick in flight at session.end does not start the poll again', async ($, on) => {
  const w = engine(on, { env: BEDROCK, ...withState({ task: TASK }) });
  await start($);
  await w.clock.advance(1000);
  w.hcLs.delayNext = 3000; // the 6 s tick waits on hc ls until 9 s
  await w.clock.advance(5000);
  await end($, 'clear');
  await w.clock.advance(4000); // the late answer lands
  const n = lsCount(w.calls);
  await w.clock.advance(20000);
  expect(lsCount(w.calls)).toBe(n);
});

test('a child copy that missed session.start sets its status line on the next prompt, once', async ($, on) => {
  const w = engine(on, { env: { HOME_PARENT: 't-home', HOME_SELF: 'vp-web', HC_TERMINAL_ID: 't7' }, hc: [{ address: 't7', name: 'vp-web', parent: 't-home', state: 'live' }] });
  await $.prompt.submit({ text: 'hi' } as any);
  await $.prompt.submit({ text: 'again' } as any);
  await w.clock.settle();
  expect(w.statuses).toEqual(['vp-web → t-home']);
});

test('a tick is skipped while the previous one is still waiting on hc ls', async ($, on) => {
  const w = engine(on, { env: BEDROCK, ...withState({ task: TASK }) });
  await start($);
  await w.clock.advance(1000);
  w.hcLs.delayNext = 8000; // the 6 s tick waits until 14 s
  await w.clock.advance(5000);
  await w.clock.advance(5000); // the 11 s tick finds it in flight
  expect(lsCount(w.calls)).toBe(2);
  await w.clock.advance(5000); // 16 s: polling again
  expect(lsCount(w.calls)).toBe(3);
});
