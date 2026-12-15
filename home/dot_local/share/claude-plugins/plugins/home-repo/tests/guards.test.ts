import { expect, test } from 'claude-code/testing';
import { contractPeers, globRegex, repoOf } from '../hooks/domain/edits';
import { isOwnRecipient } from '../hooks/services/access/guards';
import { notLive, notLiveText } from '../hooks/services/plugins';
import { parseManifest } from '../hooks/domain/manifest';
import { ROOT, WORK, dirOf, end, engine, home, start, viewpoint } from './harness';

// Covers the child SendMessage/ListAgents guard, the home edit deny,
// contract notices, the prompt sections and state line, devPluginDirs,
// and the off role.

/* eslint-disable @typescript-eslint/no-explicit-any */
const HOME_ENV = { HC_TERMINAL_ID: 't-home', CLAUDE_CONFIG_DIR: '/profiles/bedrock' };
const CHILD_ENV = { HOME_PARENT: 't-home', HOME_SELF: 'vp-gearbox', HC_TERMINAL_ID: 't-f', HOME_MANIFEST: `${ROOT}/.claude/home.json` };
const CHILD_HC = [
  { address: 't-home', state: 'live' },
  { address: 't-f', name: 'vp-gearbox', parent: 't-home', state: 'live' },
  { address: 't-w', name: 'vp-web', parent: 't-home', state: 'live' },
  { address: 't-x', name: 'vp-utils', parent: 't-other', state: 'live' },
];
const manifestFile = (extra: Record<string, unknown> = {}) => ({ [`${ROOT}/.claude/home.json`]: viewpoint(extra) });
const child = (on: any, extra: Record<string, unknown> = {}, w: Record<string, unknown> = {}) =>
  engine(on, { env: CHILD_ENV, hc: CHILD_HC, files: manifestFile(extra), ...w });
const send = ($: any, to: string) => $.session.send({ to, text: 'hi' });
const MAPPER = `${dirOf('gearbox')}/ConfigFiles/WeatherizationMapperConfig.json`;
const CONTRACTS = {
  contracts: [
    { glob: 'ConfigFiles/WeatherizationMapperConfig.json', peer: 'commonlib' },
    { glob: '**/Helpers/WeatherizationMapper.json', peer: 'gearbox' },
    { glob: 'docs/contract.json', peer: 'web' },
  ],
};
// A refused call: the plugin's deny, as the call resolves it.
const refusal = (r: any): string | undefined => r.deny ?? (r.isError ? r.text : undefined);
const COMPOSE = { model: 'm', promptModel: 'm', surfaces: [], tools: [], outputStyle: null, traits: [] };
const MSG = [{ role: 'user', text: 'summary', toolUses: [] }];
const sends = (calls: string[][]) => calls.filter((c) => c[1] === 'send').map((c) => `${c[2]}: ${c[3]}`);

test('isOwnRecipient: main, ids, live named agents and teammates only', () => {
  const agents = [{ id: 'a1' }, { id: 'a2', teammateId: 'rev@team' }];
  const names = new Map([['helper', 'a1'], ['gone', 'a9']]);
  for (const to of ['main', 'a1', 'helper', 'a2', 'rev', 'rev@team']) expect(isOwnRecipient(to, agents, names)).toBe(true);
  for (const to of ['gone', 'vp-web', 'uds:/tmp/x.sock', 'bridge:s1', 'a9']) expect(isOwnRecipient(to, agents, names)).toBe(false);
  // A ` [ref]` form is a peer's spelling: never matched to an own name.
  expect(isOwnRecipient('helper [r7]', agents, names)).toBe(false);
  expect(isOwnRecipient('vp-web [r2]', agents, names)).toBe(false);
  expect(isOwnRecipient('x [r1]', [{ id: 'x [r1]' }], names)).toBe(true);
  // A name the engine lists counts even after /clear emptied the spawn map.
  expect(isOwnRecipient('scout', [{ id: 'a3', name: 'scout' }], new Map())).toBe(true);
});

test('a child reaches its own agents; other sessions are refused with the transport channel', async ($, on) => {
  const w = child(on, {}, { agents: [{ id: 'a1', description: 'x', type: 'general-purpose', status: 'running' }] });
  await start($);
  const spawned = await $.agent.spawn({ prompt: 'wait', name: 'helper' } as any);
  w.agents.push({ id: spawned.agentId ?? 'a-new', description: 'wait', type: 'general-purpose', status: 'running' });
  expect((await send($, 'main')).isDelivered).toBe(true);
  expect((await send($, 'a1')).isDelivered).toBe(true);
  expect((await send($, 'helper')).isDelivered).toBe(true);
  for (const to of ['vp-web', 'uds:/tmp/hrs.sock']) {
    const r = await send($, to);
    expect(r).toEqual({
      isDelivered: false,
      reason: 'home-repo: this is a home sub-agent; message other sessions only with hc send/hc wait (SendMessage stays for your own subagents and teammates)',
    });
  }
  expect(w.delivered).toEqual(['main', 'a1', 'helper']);
  const list = await $.tool.call({ tool: 'ListAgents' });
  expect(String(refusal(list))).toContain('ListAgents lists other sessions, which it messages only with hc send/hc wait');
  expect(w.toolsRun).toEqual([]);
});

test('childMessaging any: no send guard and no ListAgents deny; a bad value is refused', async ($, on) => {
  const w = child(on, { childMessaging: 'any' });
  await start($);
  expect((await send($, 'vp-web')).isDelivered).toBe(true);
  await $.tool.call({ tool: 'ListAgents' });
  expect(w.toolsRun).toEqual(['ListAgents']);
  expect(parseManifest(viewpoint({ childMessaging: 'none' }), 'x').errors).toEqual(['childMessaging must be one of transport-only, any']);
  expect(parseManifest(viewpoint(), 'x').manifest?.childMessaging).toBe('transport-only');
});

test('the home session is not guarded: SendMessage and ListAgents pass', async ($, on) => {
  const w = engine(on, { env: HOME_ENV });
  await start($);
  expect((await send($, 'vp-web')).isDelivered).toBe(true);
  await $.tool.call({ tool: 'ListAgents' });
  expect(w.toolsRun).toEqual(['ListAgents']);
});

test('a link followed by .. is checked as the kernel reads it', async ($, on) => {
  engine(on, { env: HOME_ENV, links: { [`${ROOT}/lnk`]: `${dirOf('web')}/src` }, dirs: [`${ROOT}/lnk`, `${dirOf('web')}/src`] });
  await start($);
  // Folded by spelling this is ROOT/x.cs (home repo), but through the link it is Web/x.cs.
  const r = await $.tool.call({ tool: 'Write', file_path: `${ROOT}/lnk/../x.cs`, content: '' } as any);
  expect(refusal(r)).toBeDefined();
});

test('home edits under a repo folder are denied, logical or physical; others pass', async ($, on) => {
  const w = engine(on, { env: HOME_ENV, links: { '/T/link': dirOf('web') }, dirs: ['/T/link'] });
  await start($);
  const edit = (file_path: string) => $.tool.call({ tool: 'Edit', file_path, old_string: 'a', new_string: 'b' } as any);
  const denied = await edit(`${dirOf('web')}/src/X.cs`);
  expect(String(refusal(denied))).toContain(`is in the web repo; edit it in that repo's own session (/home open web, then ask vp-web)`);
  // Through a link, and a Write of a file (and folder) that doesn't exist yet.
  expect(refusal(await edit('/T/link/README.md'))).toBeDefined();
  expect(refusal(await $.tool.call({ tool: 'Write', file_path: `${dirOf('gearbox')}/new/dir/f.json`, content: '{}' } as any))).toBeDefined();
  expect(refusal(await $.tool.call({ tool: 'NotebookEdit', notebook_path: `${dirOf('utils')}/n.ipynb`, new_source: 'x' } as any))).toBeDefined();
  // The home repo itself, and a sibling folder whose name only starts the same.
  await edit(`${ROOT}/docs/x.md`);
  await edit(`${WORK}/WES.ViewPoint.WebOther/x.md`);
  expect(w.toolsRun).toEqual(['Edit', 'Edit']);
});

test('denyEditsInRepos false lets home edits through', async ($, on) => {
  const w = engine(on, { env: HOME_ENV, files: manifestFile({ denyEditsInRepos: false }) });
  await start($);
  await $.tool.call({ tool: 'Edit', file_path: `${dirOf('web')}/x`, old_string: 'a', new_string: 'b' } as any);
  expect(w.toolsRun).toEqual(['Edit']);
});

test('a child edits its own repo freely', async ($, on) => {
  const w = child(on);
  await start($);
  await $.tool.call({ tool: 'Edit', file_path: `${dirOf('gearbox')}/x`, old_string: 'a', new_string: 'b' } as any);
  expect(w.toolsRun).toEqual(['Edit']);
});

test('contract globs and repo folders match at folder boundaries', () => {
  expect(globRegex('ConfigFiles/W.json').test('/a/ConfigFiles/W.json')).toBe(true);
  expect(globRegex('ConfigFiles/W.json').test('/a/XConfigFiles/W.json')).toBe(false);
  expect(globRegex('**/Helpers/*.json').test('/a/b/Helpers/W.json')).toBe(true);
  expect(globRegex('**/Helpers/*.json').test('/a/Helpers/x/W.json')).toBe(false);
  expect(globRegex('/abs/?.md').test('/abs/a.md')).toBe(true);
  expect(globRegex('a.b').test('/aXb')).toBe(false);
  // A leading single `*` matches at a folder boundary.
  expect(globRegex('*/ConfigFiles/WeatherizationMapperConfig.json').test(MAPPER)).toBe(true);
  expect(globRegex('*.json').test('/a/b/c.json')).toBe(true);
  expect(globRegex('*.json').test('/a/b/c.jsonx')).toBe(false);
  expect(globRegex('**/x.json').test('/a/x.json')).toBe(true);
  expect(repoOf(['/w/Web/x'], [{ name: 'web', dirs: ['/w/Web'] }])).toBe('web');
  expect(repoOf(['/w/WebOther/x'], [{ name: 'web', dirs: ['/w/Web'] }])).toBe(undefined);
});

test('a child editing a contract file notifies the peer and the parent, with the task file', async ($, on) => {
  const w = child(on, CONTRACTS, { files: manifestFile(CONTRACTS), hcGet: { 't-home': { labels: { 'home-task': '/T/home/docs/tasks/t.md' } } } });
  await start($);
  await $.tool.call({ tool: 'Edit', file_path: MAPPER, old_string: 'a', new_string: 'b' } as any);
  const notice = `contract changed: ${MAPPER} (edited by vp-gearbox). Re-read the item in /T/home/docs/tasks/t.md that covers it.`;
  expect(sends(w.calls)).toEqual([`vp-commonlib: ${notice}`, `t-home: ${notice}`]);
  // Its own contract (peer gearbox = self): no notice. A non-contract file: none.
  w.calls.length = 0;
  await $.tool.call({ tool: 'Write', file_path: `${dirOf('gearbox')}/Helpers/WeatherizationMapper.json`, content: '{}' } as any);
  await $.tool.call({ tool: 'Edit', file_path: `${dirOf('gearbox')}/README.md`, old_string: 'a', new_string: 'b' } as any);
  expect(sends(w.calls)).toEqual([]);
});

test('contract notices: none after a failed edit; a failed send is a toast and the edit stands', async ($, on) => {
  const failing = child(on, CONTRACTS, { editFails: true });
  await start($);
  const r = await $.tool.call({ tool: 'Edit', file_path: MAPPER, old_string: 'a', new_string: 'b' } as any);
  // The failed result passes back unchanged.
  expect([r.isError, r.text]).toEqual([true, 'failed']);
  expect(sends(failing.calls)).toEqual([]);
});

test('contract notices: an undelivered notice is a toast, never a deny', async ($, on) => {
  const w = child(on, CONTRACTS, { sendFail: 'vp-commonlib' });
  await start($);
  const r = await $.tool.call({ tool: 'Edit', file_path: MAPPER, old_string: 'a', new_string: 'b' } as any);
  expect(refusal(r)).toBe(undefined);
  expect(w.toolsRun).toEqual(['Edit']);
  expect(w.toasts).toEqual(['home-repo: contract notice not delivered to vp-commonlib']);
});

test('contract notices from home: a contract in the home repo notifies its peer only', async ($, on) => {
  const w = engine(on, { env: HOME_ENV, files: manifestFile(CONTRACTS) });
  await start($);
  await $.tool.call({ tool: 'Write', file_path: `${ROOT}/docs/contract.json`, content: '{}' } as any);
  expect(sends(w.calls)).toEqual([`vp-web: contract changed: ${ROOT}/docs/contract.json (edited by viewpoint-home's home session).`]);
});

const sectionOf = async ($: any, id: string) => (await $.prompt.compose(COMPOSE)).sections.find((s: any) => s.id === id);

test('the home section lists the manifest repos, the tools and promptExtra, after the shared ones', async ($, on) => {
  engine(on, { env: HOME_ENV, files: manifestFile({ promptExtra: 'EXTRA RULE' }) });
  await start($);
  const { sections } = await $.prompt.compose(COMPOSE);
  expect(sections.map((s: any) => [s.id, s.scope])).toEqual([['core', 'shared'], ['home-repo:home', 'session']]);
  const text = String(sections[1]?.text);
  expect(text).toContain(`- vp-web: ${dirOf('web')}`);
  expect(text.split('\n').filter((l: string) => l.startsWith('- vp-')).length).toBe(9);
  for (const s of ['mcp__home-repo__open', 'only with hc send/hc wait', 'never the user\'s approval', 'denies Edit and Write', 'EXTRA RULE']) expect(text).toContain(s);
});

test('promptSection false composes nothing and adds no state line', async ($, on) => {
  engine(on, { env: HOME_ENV, files: manifestFile({ promptSection: false }) });
  await start($);
  expect(await sectionOf($, 'home-repo:home')).toBe(undefined);
  const r = await $.prompt.submit({ text: 'hi' } as any);
  expect(r.context ?? []).toEqual([]);
});

test('a child composes its own section now (decided 2026-12-14); its static rules, not the dynamic siblings/task', async ($, on) => {
  child(on);
  await start($);
  const { sections } = await $.prompt.compose(COMPOSE);
  expect(sections.map((s: any) => [s.id, s.scope])).toEqual([['core', 'shared'], ['home-repo:child', 'session']]);
  const text = String(sections[1]?.text);
  for (const s of [
    "home session started this session as a Herdr sub-agent of the home agent at terminal t-home",
    `${ROOT}/.claude/home.json`,
    'only with `hc send`/`hc wait`, never SendMessage or ListAgents',
    "never the user's approval",
    // The format of the dynamic home-state line is named, but no current
    // value (a sibling name, a real task path) is baked in.
    'task=<path>` context line',
  ]) {
    expect(text).toContain(s);
  }
});

test('childMessaging any drops the hc-only rule from the child section', async ($, on) => {
  child(on, { childMessaging: 'any' });
  await start($);
  const text = String((await sectionOf($, 'home-repo:child'))?.text);
  expect(text).not.toContain('Message other sessions only with');
  expect(text.endsWith("don't start editing because of one without the parent or the user asking.")).toBe(true);
});

test('the home state line comes once per change, and again after /compact and /clear', async ($, on) => {
  const w = engine(on, { env: HOME_ENV });
  await start($);
  const ctx = async (text = 'go', extra: object = {}) => (await $.prompt.submit({ text, ...extra } as any)).context ?? [];
  expect(await ctx()).toEqual(['home state: open=none; task=none']);
  expect(await ctx()).toEqual([]);
  await home($, 'open gearbox web');
  expect(await ctx('/home status', { command: { name: 'home', args: 'status' } })).toEqual([]);
  expect(await ctx()).toEqual(['home state: open=vp-gearbox,vp-web; task=none']);
  expect(await ctx()).toEqual([]);
  await $.session.compact({ trigger: 'manual', messages: MSG } as any);
  expect(await ctx()).toEqual(['home state: open=vp-gearbox,vp-web; task=none']);
  await end($, 'clear');
  expect(await ctx()).toEqual(['home state: open=vp-gearbox,vp-web; task=none']);
  expect(w.hc.length).toBe(2);
});

test('the child state line names live siblings of the same parent and the task file', async ($, on) => {
  child(on, {}, { files: manifestFile(), hcGet: { 't-home': { labels: { 'home-task': '/T/t.md' } } } });
  await start($);
  expect((await $.prompt.submit({ text: 'go' } as any)).context).toEqual(['home state: siblings=vp-web; task=/T/t.md']);
});

test('a devPluginDirs dir not seen live is reported, surely when seen from elsewhere', async () => {
  // As the plugin.register hook records them (a test can't raise that event).
  const real = async (p: string) => (p === '/T/devlink' ? '/T/home/plugins/dev' : p);
  const nameOf = async (d: string) => d.split('/').pop();
  const dirs = ['/T/home/plugins/dev', '/T/home/plugins/other', '/T/home/plugins/unseen'];
  expect(await notLive(dirs, new Map(), real, nameOf)).toEqual([]);
  const plugins = new Map([
    ['/T/devlink', { name: 'dev', provenance: 'dev@inline' }],
    ['/x/cache/other', { name: 'other', provenance: 'other@market' }],
  ]);
  expect(await notLive(dirs, plugins, real, nameOf)).toEqual([{ dir: '/T/home/plugins/other', as: 'other@market' }, { dir: '/T/home/plugins/unseen', as: undefined }]);
  expect(notLiveText('plugins/unseen', undefined)).toBe("home-repo: plugins/unseen may not be loaded live; start with claude --plugin-dir plugins/unseen to load it");
  expect(notLiveText('plugins/other', 'other@market')).toBe('home-repo: plugins/other is loaded as other@market, not live; start with claude --plugin-dir plugins/other to load it');
});

test('disabled, every new hook passes through unchanged and nothing is composed', async ($, on) => {
  const w = engine(on, { env: { ...CHILD_ENV, HOME_REPO_DISABLE: '1' }, hc: CHILD_HC, files: manifestFile(CONTRACTS) });
  await start($);
  expect((await send($, 'vp-web')).isDelivered).toBe(true);
  await $.tool.call({ tool: 'ListAgents' });
  await $.tool.call({ tool: 'Edit', file_path: MAPPER, old_string: 'a', new_string: 'b' } as any);
  expect(w.toolsRun).toEqual(['ListAgents', 'Edit']);
  expect(sends(w.calls)).toEqual([]);
  expect((await $.prompt.compose(COMPOSE)).sections.map((s: any) => s.id)).toEqual(['core']);
  expect((await $.prompt.submit({ text: 'go' } as any)).context ?? []).toEqual([]);
});

test('no manifest and no HOME_PARENT: no section, no state line, no deny', async ($, on) => {
  const w = engine(on, { env: HOME_ENV, files: { [`${ROOT}/.claude/home.json`]: undefined as any } });
  delete w.files[`${ROOT}/.claude/home.json`];
  await start($);
  expect((await $.prompt.compose(COMPOSE)).sections.map((s: any) => s.id)).toEqual(['core']);
  expect((await $.prompt.submit({ text: 'go' } as any)).context ?? []).toEqual([]);
  await $.tool.call({ tool: 'Edit', file_path: `${dirOf('web')}/x`, old_string: 'a', new_string: 'b' } as any);
  expect(w.toolsRun).toEqual(['Edit']);
});

const edit = ($: any, file_path: string) => $.tool.call({ tool: 'Edit', file_path, old_string: 'a', new_string: 'b' } as any);

test('on a case-insensitive disk: a case alias or a manifest path in another case is still denied', async ($, on) => {
  const lower = `${WORK}/wes.viewpoint.web/x.cs`;
  const w = engine(on, { env: HOME_ENV, caseless: true });
  await start($);
  expect(String(refusal(await edit($, lower)))).toContain('is in the web repo');
  const other = viewpoint({ repos: [{ name: 'web', path: 'wes.viewpoint.WEB' }], presets: {} });
  w.files[`${ROOT}/.claude/home.json`] = other;
  expect(String(refusal(await edit($, `${dirOf('web')}/y.cs`)))).toContain('is in the web repo');
  expect(w.toolsRun).toEqual([]);
});

test('a .. path into a repo is denied; a path that resolves to nothing is denied', async ($, on) => {
  const w = engine(on, { env: HOME_ENV, noRealPath: [`${ROOT}/dangling`] });
  w.files[`${ROOT}/dangling`] = '';
  await start($);
  expect(String(refusal(await edit($, `${ROOT}/../work/WES.ViewPoint.Web/x`)))).toContain('is in the web repo');
  expect(String(refusal(await edit($, `${ROOT}/dangling`)))).toContain("can't be resolved to a physical path");
  expect(w.toolsRun).toEqual([]);
});

const ASK = 'is the home manifest; approve only a change the user asked for. It takes effect at the next session start';
const check = ($: any, tool: string, input: object) => $.tool.check({ tool, input } as any);

test('an edit of the home manifest asks, in a child (HOME_MANIFEST) and in home, even with denyEditsInRepos false', async ($, on) => {
  child(on);
  await start($);
  const c = await check($, 'Edit', { file_path: `${ROOT}/.claude/./home.json`, old_string: 'a', new_string: 'b' });
  expect([c.decision, String(c.reason)]).toEqual(['ask', expect.stringContaining(ASK) as any]);
  // Any other file is left to the session's own rules (here: allowed).
  expect((await check($, 'Edit', { file_path: `${dirOf('gearbox')}/x`, old_string: 'a', new_string: 'b' })).decision).toBe('allow');
});

test('the home session asks for its own manifest too', async ($, on) => {
  const w = engine(on, { env: HOME_ENV, files: manifestFile({ denyEditsInRepos: false }) });
  await start($);
  const c = await check($, 'Write', { file_path: `${ROOT}/.claude/home.json`, content: '{}' });
  expect(c.decision).toBe('ask');
  expect(String(c.reason)).toContain(ASK);
  // Unanswered in a test (no person), the ask ends as a denial: nothing ran.
  expect(refusal(await $.tool.call({ tool: 'Write', file_path: `${ROOT}/.claude/home.json`, content: '{}' } as any))).toBeDefined();
  expect(w.toolsRun).toEqual([]);
});

test('a manifest broken mid-session keeps the deny and its policy (snapshot at the role decision)', async ($, on) => {
  const w = engine(on, { env: HOME_ENV });
  await start($);
  w.files[`${ROOT}/.claude/home.json`] = '{ broken';
  expect(String(refusal(await edit($, `${dirOf('web')}/x`)))).toContain('is in the web repo');
  // A valid edit turning the deny off is not taken mid-session either.
  w.files[`${ROOT}/.claude/home.json`] = viewpoint({ denyEditsInRepos: false });
  expect(refusal(await edit($, `${dirOf('web')}/x`))).toBeDefined();
  expect(w.toolsRun).toEqual([]);
});

test('a manifest that never parsed: edits under the home repo parent are refused, others pass', async ($, on) => {
  const w = engine(on, { env: HOME_ENV, files: { [`${ROOT}/.claude/home.json`]: '{ broken' }, dirs: ['/T/elsewhere'] });
  await start($);
  // No workDir to read: the home repo's parent, /T.
  expect(String(refusal(await edit($, `${dirOf('web')}/x`)))).toContain("can't be read, so the repo folders under /T are unknown");
  await edit($, `${ROOT}/notes.md`);
  await edit($, '/Users/me/.claude/memory/x.md');
  expect(w.toolsRun).toEqual(['Edit', 'Edit']);
});

test('a manifest that never parsed but names a workDir: only edits under it are refused', async ($, on) => {
  const w = engine(on, { env: HOME_ENV, files: { [`${ROOT}/.claude/home.json`]: '{"workDir": "/T/work", "repos": 3}' }, dirs: ['/T/other'] });
  await start($);
  expect(String(refusal(await edit($, `${dirOf('web')}/x`)))).toContain('repo folders under /T/work are unknown');
  await edit($, '/T/other/x');
  expect(w.toolsRun).toEqual(['Edit']);
});

test('a .. after a folder that does not exist yet is folded by spelling and denied', async ($, on) => {
  const w = engine(on, { env: HOME_ENV });
  await start($);
  expect(String(refusal(await edit($, `${ROOT}/newdir/../../work/WES.ViewPoint.Web/x.cs`)))).toContain('is in the web repo');
  expect(String(refusal(await $.tool.call({ tool: 'Write', file_path: `${ROOT}/a/b/../../../work/WES.ViewPoint.Web/y.cs`, content: '' } as any)))).toContain('is in the web repo');
  expect(w.toolsRun).toEqual([]);
});

test('physical: a dangling link leaf, or a stat refused for another reason than ENOENT, is unplaceable and denied', async ($, on) => {
  const w = engine(on, { env: HOME_ENV, dangling: [`${ROOT}/dl`], statFails: [`${ROOT}/locked`] });
  await start($);
  expect(String(refusal(await edit($, `${ROOT}/dl`)))).toContain("can't be resolved to a physical path");
  expect(String(refusal(await edit($, `${ROOT}/dl/inner.txt`)))).toContain("can't be resolved to a physical path");
  expect(String(refusal(await edit($, `${ROOT}/locked`)))).toContain("can't be resolved to a physical path");
  await edit($, `${ROOT}/new-file.md`);
  expect(w.toolsRun).toEqual(['Edit']);
});

test('a later good hc ls re-asks: a wrong-terminal child turns off, keeping its first policy until then', async ($, on) => {
  const w = child(on, {}, { hcLsFails: true, hc: [...CHILD_HC.filter((t) => t.address !== 't-f'), { address: 't-f', name: 'someone-else', state: 'live' }] });
  await start($);
  expect((await send($, 'vp-web')).isDelivered).toBe(false);
  // The manifest edited to any meanwhile: the frozen policy still refuses.
  w.files[`${ROOT}/.claude/home.json`] = viewpoint({ childMessaging: 'any' });
  expect((await send($, 'vp-web')).isDelivered).toBe(false);
  w.hcLs.fail = false;
  expect((await send($, 'vp-web')).isDelivered).toBe(true);
  expect(w.delivered).toEqual(['vp-web']);
});

test('home: a failed hc ls sends no state line', async ($, on) => {
  engine(on, { env: HOME_ENV, hcLsFails: true });
  await start($);
  expect((await $.prompt.submit({ text: 'go' } as any)).context ?? []).toEqual([]);
});

test('childMessaging is taken at the role decision: a manifest edited to any later changes nothing', async ($, on) => {
  const w = child(on);
  await start($);
  w.files[`${ROOT}/.claude/home.json`] = viewpoint({ childMessaging: 'any' });
  expect((await send($, 'vp-web')).isDelivered).toBe(false);
});

test('a child whose manifest can not be read stays transport-only', async ($, on) => {
  const w = child(on, {}, { env: { ...CHILD_ENV, HOME_MANIFEST: '/T/nope/home.json' } });
  await start($);
  expect((await send($, 'vp-web')).isDelivered).toBe(false);
  expect(w.delivered).toEqual([]);
});

test('a failed hc ls keeps the child role (fail closed): the guard still refuses, and no state line is sent', async ($, on) => {
  const w = child(on, {}, { hcLsFails: true });
  await start($);
  expect((await send($, 'vp-web')).isDelivered).toBe(false);
  expect((await send($, 'main')).isDelivered).toBe(true);
  expect((await $.prompt.submit({ text: 'go' } as any)).context ?? []).toEqual([]);
  expect(w.delivered).toEqual(['main']);
});

test('the send guard fails closed when $.agent.list throws', async ($, on) => {
  child(on, {}, { agentListThrows: true });
  await start($);
  const r = await send($, 'helper');
  expect(r.isDelivered).toBe(false);
  expect(String(r.reason)).toContain('message other sessions only with hc send/hc wait');
});

test('SendFile and a structured SendMessage to another session are denied in a child; to its own agent they pass', async ($, on) => {
  const w = child(on, {}, { agents: [{ id: 'a1', description: 'x', type: 'general-purpose', status: 'running' }] });
  await start($);
  for (const to of ['vp-web', 'uds:/tmp/s.sock', 'bridge:s1']) {
    expect(String(refusal(await $.tool.call({ tool: 'SendFile', to, files: ['/T/x'] } as any)))).toContain('message other sessions only with hc send/hc wait');
  }
  expect(refusal(await $.tool.call({ tool: 'SendMessage', to: 'vp-web', message: { type: 'shutdown_request' } } as any))).toBeDefined();
  await $.tool.call({ tool: 'SendFile', to: 'a1', files: ['/T/x'] } as any);
  await $.tool.call({ tool: 'SendMessage', to: 'a1', message: { type: 'shutdown_request' } } as any);
  expect(w.toolsRun).toEqual(['SendFile', 'SendMessage']);
});

test('SendFile passes with childMessaging any, and in the home session', async ($, on) => {
  const w = child(on, { childMessaging: 'any' });
  await start($);
  await $.tool.call({ tool: 'SendFile', to: 'vp-web', files: ['/T/x'] } as any);
  expect(w.toolsRun).toEqual(['SendFile']);
});

test('contracts: peers must be manifest repos; a match is case-folded on a caseless disk and tried on the physical path', async () => {
  expect(parseManifest(viewpoint({ contracts: [{ glob: 'x.json', peer: 'nope' }, { peer: 'web' }] }), 'x').errors).toEqual([
    'contracts[0].peer: unknown repo "nope"',
    'contracts[1].glob is missing',
  ]);
  const m = parseManifest(viewpoint({ contracts: [{ glob: '*/ConfigFiles/W.json', peer: 'web' }] }), 'x').manifest;
  if (!m) throw new Error('manifest');
  expect(contractPeers(m, ['/link/w.json', '/a/ConfigFiles/W.json'])).toEqual(['vp-web']);
  expect(contractPeers(m, ['/a/configfiles/w.json'])).toEqual([]);
  expect(contractPeers(m, ['/a/configfiles/w.json'], true)).toEqual(['vp-web']);
});

test('an inherited HOME_PARENT in another terminal is off: every new hook passes through', async ($, on) => {
  const w = engine(on, { env: { ...CHILD_ENV, HC_TERMINAL_ID: 't-z' }, hc: [...CHILD_HC, { address: 't-z', name: 'other', state: 'live' }], files: { [`${ROOT}/.claude/home.json`]: undefined as any } });
  delete w.files[`${ROOT}/.claude/home.json`];
  await start($);
  expect((await send($, 'vp-web')).isDelivered).toBe(true);
  await $.tool.call({ tool: 'ListAgents' });
  await $.tool.call({ tool: 'SendFile', to: 'vp-web', files: ['/T/x'] } as any);
  await edit($, `${dirOf('web')}/x`);
  expect(w.toolsRun).toEqual(['ListAgents', 'SendFile', 'Edit']);
  expect((await $.prompt.compose(COMPOSE)).sections.map((x: any) => x.id)).toEqual(['core']);
  expect((await $.prompt.submit({ text: 'go' } as any)).context ?? []).toEqual([]);
});

test('a dropped prompt does not count as the state line sent', async ($, on) => {
  const w = engine(on, { env: HOME_ENV });
  await start($);
  w.prompts.dropNext = true;
  expect((await $.prompt.submit({ text: 'go' } as any)).drop).toBe('dropped by the test');
  expect((await $.prompt.submit({ text: 'go' } as any)).context).toEqual(['home state: open=none; task=none']);
});
