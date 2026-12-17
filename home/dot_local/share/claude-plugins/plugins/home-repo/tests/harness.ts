import { mock } from 'claude-code/testing';

// A hermetic world for the plugin tests, the port of tests/helpers.bash and
// tests/stubs: files and folders, env, and fake hc / herdr-app answers. Every
// process the plugin runs is logged to `calls`; nothing real runs.
//   /T/home   the home repo, with .claude/home.json (VIEWPOINT below)
//   /T/work   every repo folder of the manifest
//   /T/stubs  on PATH, holding the only `claude`

/* eslint-disable @typescript-eslint/no-explicit-any */
type On = any;

export const T = '/T';
export const ROOT = `${T}/home`;
export const WORK = `${T}/work`;
export const PATH = `${T}/stubs:${T}/tools:/usr/bin:/bin`;
export const CLAUDE = `${T}/stubs/claude`;

export const REPOS = [
  ['gearbox', 'WES.ViewPoint.ExternalIntegration.GearboxAppAPI', 'GearboxAppAPI'],
  ['novaapi', 'WES.ViewPoint.ExternalIntegration.NovaAPI', 'NovaAPI'],
  ['commonlib', 'Willdan-WLE/ViewPointV2/WES.ViewPoint.CommonLib.API', 'CommonLib'],
  ['orionapi', 'WES.ViewPoint.NYDSMF.API', 'NYDSMF.API'],
  ['atlasapi', 'WES.ViewPoint.ConEdMF.API', 'ConEdMF.API'],
  ['oriondb', 'WES.ViewPoint.NYDSMF.DB', 'NYDSMF.DB'],
  ['atlasdb', 'WES.ViewPoint.ConEdMF.DB', 'ConEdMF.DB'],
  ['web', 'WES.ViewPoint.Web', 'Web'],
  ['utils', 'WES.ViewPoint.Utilities.Docs', 'Utilities.Docs'],
] as const;

export const dirOf = (repo: string) => `${WORK}/${REPOS.find((r) => r[0] === repo)?.[1]}`;

export function viewpoint(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    name: 'viewpoint-home',
    workDir: WORK,
    taskDir: 'docs/tasks',
    agentPrefix: 'vp-',
    defaults: { as: 'subagents' },
    repos: REPOS.map(([name, path, space]) => ({ name, path, space })),
    presets: { us10042: { repos: ['gearbox', 'web'], task: 'docs/tasks/2026-12-10-US-10042.md' } },
    ...extra,
  });
}

export type World = {
  env?: Record<string, string | undefined>;
  files?: Record<string, string>;
  dirs?: string[];
  // hc ls terminals; `hc run` adds one, `hc kill` removes it, `hc label` edits one's labels.
  hc?: { address: string; name?: string; parent?: string; state: string; status?: string; labels?: Record<string, string> }[];
  hcGet?: Record<string, object>;
  herdrLs?: object;
  runFail?: string; // a --name whose hc run fails
  now?: number;
  // Symbolic links: a path at or under a key lands under its value.
  links?: Record<string, string>;
  // This process's pid and its parent's, as `sh -c 'echo $PPID'` and
  // `ps -o ppid= -p $PPID` answer them. HC_TERMINAL_ID's foreground pid is
  // `pid` unless hcGet says otherwise, so the terminal is this session's.
  pid?: number;
  ppid?: number;
  // $.agent.list(); a failing edit; a failing hc send to this name.
  agents?: { id: string; teammateId?: string; description: string; type: string; status: string }[];
  editFails?: boolean;
  sendFail?: string;
  // A disk that ignores case (APFS): a path finds its entry in any case, and
  // a resolved path keeps the spelling it was asked in, as realpath does there.
  caseless?: boolean;
  noRealPath?: string[]; // paths whose stat withholds realPath (a dangling link)
  hcLsFails?: boolean;
  dangling?: string[]; // symbolic links that lead nowhere: stat ENOENT, listed as links
  statFails?: string[]; // paths whose stat fails with a refusal, not ENOENT
  agentListThrows?: boolean;
  // Where the session draws ($.session.surfaces(); ['terminal'] when not
  // given, [] as under claude -p), and a reason every $.ui.open is answered
  // unplaced with.
  surfaces?: string[];
  unplaced?: string;
  // Directories the engine already has, as $.state.get({plugin:'engine',key:'rules'}) reports them.
  engineDirs?: string[];
};

const ok = (stdout = '') => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } });
const fail = (code: number, stderr: string) => ({ value: { exitCode: code, stdout: '', stderr, isStdoutTruncated: false, isStderrTruncated: false } });
const enoent = () => Promise.reject(new Error('ENOENT'));
// The tools the guards act on; beneath the plugin they are allowed and run.
const GUARDED = /^(Edit|Write|NotebookEdit|ListAgents|SendFile|SendMessage)$/;

export function engine(on: On, w: World = {}) {
  const env: Record<string, string | undefined> = { HOME: T, PATH, TMPDIR: `${T}/tmp`, ...w.env };
  const files: Record<string, string> = { [`${ROOT}/.claude/home.json`]: viewpoint(), [CLAUDE]: '', ...w.files };
  const dirs = new Set([ROOT, ...REPOS.map((r) => `${WORK}/${r[1]}`), ...(w.dirs ?? [])]);
  const hc = [...(w.hc ?? [])];
  const calls: string[][] = [];
  const probes: string[][] = []; // the terminal-ownership check's calls
  const pid = w.pid ?? 500;
  const hcGet: Record<string, object> = { ...w.hcGet };
  if (env.HC_TERMINAL_ID && !hcGet[env.HC_TERMINAL_ID]) hcGet[env.HC_TERMINAL_ID] = { foreground: { pid, argv: ['claude'], cwd: ROOT } };
  // As the kernel reads a path: a link is followed first, then `..` applies
  // to where it led (so `lnk/..` is the link target's parent).
  const fold = (p: string) => {
    const out: string[] = [];
    for (const seg of p.split('/')) {
      if (seg === '..') out.pop();
      else if (seg !== '.' && seg !== '') out.push(seg);
    }
    return `/${out.join('/')}`;
  };
  const linked = (p: string): string => {
    const segs = p.split('/');
    for (let i = segs.length; i > 1; i--) {
      const head = segs.slice(0, i).join('/');
      const to = w.links?.[head];
      if (to !== undefined) return linked(fold(`${to}/${segs.slice(i).join('/')}`));
    }
    return p.includes('/..') || p.includes('/./') ? fold(p) : p;
  };
  // The entry a path names: as linked, then (caseless) in any case.
  const real = (p: string) => {
    const r = linked(p);
    if (!w.caseless || r in files || dirs.has(r)) return r;
    const lc = r.toLowerCase();
    return [...Object.keys(files), ...dirs].find((k) => k.toLowerCase() === lc) ?? r;
  };
  const writes: Record<string, string> = {};
  const registered: string[] = [];
  const tools: string[] = [];
  const addDirs: string[] = [];
  const toasts: string[] = [];
  const clock = mock.clock(on, { now: w.now ?? Date.UTC(2026, 11, 10, 12) });
  const agents = [...(w.agents ?? [])];
  const delivered: string[] = []; // session.send recipients that got past the plugin
  const toolsRun: string[] = []; // tool.call names that got past the plugin

  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }));
  on('session.end', () => ({ sessionId: 'sess-1' }));
  on('session.root', () => ({ value: ROOT }));
  on('session.id', () => ({ value: 'sess-1' }));
  on('env.get', (_: unknown, e: { name: string }) => ({ value: env[e.name] }));
  on('fs.stat', (_: unknown, e: { path: string; resolve: boolean }) => {
    if ((w.statFails ?? []).includes(e.path)) return Promise.reject(new Error(`stat ${e.path} failed: EACCES`));
    const r = real(e.path);
    const kind = r in files ? 'file' : dirs.has(r) ? 'dir' : undefined;
    if (!kind) return enoent();
    // Caseless: realPath keeps the asked spelling, but for the links followed.
    const realPath = w.caseless ? linked(e.path) : r;
    const withheld = (w.noRealPath ?? []).includes(e.path);
    return { value: { kind, size: 0, mtimeMs: 0, isLink: r !== e.path, ...(e.resolve && !withheld ? { realPath } : {}) } };
  });
  // A directory's entries: the files, folders, links and dangling links
  // directly in it.
  on('fs.list', (_: unknown, e: { path: string }) => {
    const dir = real(e.path);
    if (!dirs.has(dir)) return enoent();
    const kids = new Map<string, boolean>();
    for (const k of [...Object.keys(files), ...dirs, ...Object.keys(w.links ?? {})]) {
      if (k.startsWith(`${dir}/`) && !k.slice(dir.length + 1).includes('/')) kids.set(k.slice(dir.length + 1), k in (w.links ?? {}));
    }
    for (const d of w.dangling ?? []) if (d.slice(0, d.lastIndexOf('/')) === dir) kids.set(d.slice(d.lastIndexOf('/') + 1), true);
    return { value: [...kids].map(([name, isLink]) => ({ name, kind: isLink ? 'other' : 'file', size: 0, mtimeMs: 0, isLink })) };
  });
  on('fs.exists', (_: unknown, e: { path: string }) =>
    (w.statFails ?? []).includes(e.path) ? Promise.reject(new Error('refused')) : { value: real(e.path) in files || dirs.has(real(e.path)) },
  );
  on('fs.read', (_: unknown, e: { path: string }) => (real(e.path) in files ? { value: files[real(e.path)] } : enoent()));
  on('fs.write', (_: unknown, e: { path: string; text: string }) => {
    writes[e.path] = files[e.path] = e.text;
    return { value: undefined };
  });
  on('ui.toast', (_: unknown, e: { text?: string }) => (toasts.push(e.text ?? ''), { value: undefined }));
  on('command.register', (_: unknown, e: { name: string }) => (registered.push(e.name), { value: { command: e.name } }));
  on('tool.register', (_: unknown, e: { name: string }) => (tools.push(e.name), { value: { tool: `mcp__home-repo__${e.name}` } }));
  // Beneath the plugin, a permission check that nobody settled asks; the
  // file tools the guards test are allowed, as the user's settings would.
  on('tool.check', (_: unknown, e: { tool: string }) => ({ decision: GUARDED.test(e.tool) ? 'allow' : 'ask' }));
  on('agent.list', () => (w.agentListThrows ? Promise.reject(new Error('agent.list failed')) : { value: agents }));
  on('session.send', (_: unknown, e: { to: string }) => (delivered.push(e.to), { isDelivered: true }));
  on('prompt.compose', () => ({ sections: [{ id: 'core', text: 'core', scope: 'shared' }] }));
  // `dropNext`: the next prompt is dropped beneath the plugin, once.
  const prompts = { dropNext: false };
  // Set .fail to change it mid-test; .delayNext (ms) answers the next
  // `hc ls` that late on the mock clock.
  const hcLs = { fail: w.hcLsFails ?? false, delayNext: 0 };
  on('prompt.submit', (_: unknown, e: object) => (prompts.dropNext ? ((prompts.dropNext = false), { drop: 'dropped by the test' }) : e));
  on('session.compact', (_: unknown, e: { messages: object[] }) => ({ messages: e.messages }));
  on('agent.spawn', () => ({ agentId: `a-${agents.length + 1}`, model: 'm' }));
  // Beneath the plugin's tool.call hooks: the tool itself.
  on('tool.run', { tool: GUARDED }, (_: unknown, e: { tool: string }) => {
    toolsRun.push(e.tool);
    return w.editFails && /^(Edit|Write|NotebookEdit)$/.test(e.tool) ? { result: 'failed', text: 'failed', isError: true } : { result: 'ok', text: 'ok' };
  });
  // Panes and the status line: `panes` the open ids, `statuses` every
  // $.ui.status text in order (undefined: cleared).
  const panes: string[] = [];
  const statuses: (string | undefined)[] = [];
  on('session.surfaces', () => ({ value: w.surfaces ?? ['terminal'] }));
  on('ui.panes', () => ({ value: panes.map((id) => ({ id, title: id, isShown: true, isFocused: false, isPlaced: !w.unplaced })) }));
  on('ui.open', (_: unknown, e: { id: string }) => {
    if (!panes.includes(e.id)) panes.push(e.id);
    return { value: w.unplaced ? { isPlaced: false, reason: w.unplaced } : { isPlaced: true } };
  });
  on('ui.close', (_: unknown, e: { id: string }) => {
    const i = panes.indexOf(e.id);
    if (i >= 0) panes.splice(i, 1);
    return { value: undefined };
  });
  on('ui.status', (_: unknown, e: { text?: string }) => (statuses.push(e.text), { value: undefined }));
  on('command.run', { command: 'add-dir' }, (_: unknown, e: { args: string }) => (addDirs.push(e.args), { value: {} }));
  on('state.get', { plugin: 'engine', key: 'rules' }, () => ({
    value: { value: { rules: [], directories: (w.engineDirs ?? []).map((path) => ({ path, source: 'session' })) }, version: 1 },
  }));
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    const a = e.argv;
    const [bin, sub] = a;
    if (bin === 'hc' && sub === 'get' && a[3] === '--json') {
      probes.push(a);
      return hcGet[a[2] as string] ? ok(JSON.stringify(hcGet[a[2] as string])) : fail(3, '{"error":{"kind":"not_found"}}');
    }
    if (bin === 'sh' && a[2] === 'echo $PPID') return probes.push(a), ok(`${pid}\n`);
    if (bin === 'sh' && a[2] === 'ps -o ppid= -p $PPID') return probes.push(a), ok(`${w.ppid ?? 400}\n`);
    calls.push(a);
    if (bin === 'hc' && sub === 'ls' && hcLs.fail) return fail(1, 'hc: server not running');
    if (bin === 'hc' && sub === 'ls' && hcLs.delayNext) {
      const ms = hcLs.delayNext;
      hcLs.delayNext = 0;
      return clock.sleep(ms).then(() => ok(JSON.stringify({ terminals: hc })));
    }
    if (bin === 'hc' && sub === 'ls') return ok(JSON.stringify({ terminals: hc }));
    if (bin === 'hc' && sub === 'get') return hcGet[a[2] as string] ? ok(JSON.stringify(hcGet[a[2] as string])) : fail(3, '{"error":{"kind":"not_found"}}');
    if (bin === 'hc' && sub === 'run') {
      const name = a[a.indexOf('--name') + 1] as string;
      if (name === w.runFail) return fail(1, '{"error":{"kind":"name_taken","message":"stub failure"}}');
      const labels: Record<string, string> = {};
      for (let i = a.indexOf('--label'); i >= 0; i = a.indexOf('--label', i + 1)) {
        const [k, v] = (a[i + 1] as string).split('=');
        if (k) labels[k] = v ?? '';
      }
      hc.push({ address: `t-${name}`, name, parent: env.HC_TERMINAL_ID, state: 'live', ...(Object.keys(labels).length ? { labels } : {}) });
      return ok(JSON.stringify({ address: `t-${name}`, name, state: 'live' }));
    }
    if (bin === 'hc' && sub === 'label') {
      const address = a[2] as string;
      const g = hcGet[address] as { labels?: Record<string, string> } | undefined;
      if (g) g.labels ??= {};
      const entry = hc.find((t) => t.address === address);
      for (const kv of a.slice(3)) {
        const [k, v] = kv.split('=');
        if (!k) continue;
        if (!v) {
          delete g?.labels?.[k];
          delete entry?.labels?.[k];
        } else {
          if (g) g.labels![k] = v;
          if (entry) (entry.labels ??= {})[k] = v;
        }
      }
      return ok('{}');
    }
    if (bin === 'hc' && sub === 'kill') {
      const i = hc.findIndex((t) => t.address === a[2]);
      if (i < 0) return fail(3, `{"error":{"kind":"not_found","message":"${a[2]} not found"}}`);
      // As hc does for a --rm terminal: removed as it dies, then not_found.
      hc.splice(i, 1);
      return fail(3, `{"error":{"hint":"see \`hc ls --all\`","kind":"not_found","message":"${a[2]} was removed"}}`);
    }
    if (bin === 'hc' && sub === 'send') return a[2] === w.sendFail ? fail(3, '{"error":{"kind":"not_found"}}') : ok('{}');
    if (bin === 'herdr-app' && sub === 'ls') return w.herdrLs ? ok(JSON.stringify(w.herdrLs)) : fail(1, 'no herdr');
    if (bin === 'herdr-app' && sub === 'do') return ok('{"pane":"p-new","terminal":"t-new"}');
    if (bin === 'sh') return ok();
    return fail(99, `stub: unexpected ${a.join(' ')}`);
  });
  return { env, files, writes, calls, probes, hcGet, registered, tools, addDirs, toasts, clock, hc, agents, delivered, toolsRun, prompts, hcLs, panes, statuses };
}

export const start = ($: any) => $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true });
export const end = ($: any, reason: string) => $.session.end({ reason, sessionId: 'sess-1' });
export const home = async ($: any, args: string): Promise<string> => (await $.command.run({ command: 'home', args })).text;

// The calls a test cares about, as shell-ish lines (`hc run ...` argv joined).
export const callLines = (calls: string[][]) => calls.map((c) => c.join(' '));

// The fixtures of tests/fixtures, with /T/work for @WORK@.
export const HERDR_LS = {
  spaces: [
    { id: 's-gearbox', name: 'GearboxAppAPI', machine: null, tabs: [{ terminals: [{ terminal: 't1' }] }] },
    { id: 's-web', name: 'Web', machine: null, tabs: [{ terminals: [{ terminal: 't2' }] }] },
    { id: 's-remote', name: 'remote', machine: 'vps', tabs: [{ terminals: [{ terminal: 't9' }] }] },
  ],
};
export const HC_GET = {
  t1: { status: { app: 'claude-code', state: 'idle' }, foreground: { cwd: dirOf('gearbox'), argv: ['claude'] } },
  t2: { status: null, foreground: { cwd: `${dirOf('web')}/src`, argv: ['/bin/zsh', '-l'] } },
};
export const HC_LS_SUBAGENTS = [
  { name: 'vp-gearbox', address: 't5', state: 'finished', parent: 't-home' },
  { name: 'vp-web', address: 't7', state: 'live', parent: 't-other' },
  { name: 'vp-utils', address: 't8', state: 'live', parent: 't-home' },
  { address: 't-other', state: 'live' },
];
