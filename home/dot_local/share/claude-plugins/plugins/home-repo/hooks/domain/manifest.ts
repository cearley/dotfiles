// The home manifest, `.claude/home.json`: its shape, and a validator that
// returns every problem at once so `/home list` can show them together.
// Pure: no `$` here, so the tests call it directly.

export type OpenAs = 'subagents' | 'spaces' | 'dirs';

// transport-only: a child's SendMessage reaches only its own subagents,
// teammates and `main`, and ListAgents is off (guards.ts); any: no guard.
export type ChildMessaging = 'transport-only' | 'any';

export type Repo = {
  name: string;
  path: string;
  space?: string;
  agent?: string;
  addDir?: boolean;
  CLAUDE_CONFIG_DIR?: string;
};

export type Preset = { repos: string[]; task?: string };

export type Manifest = {
  name: string;
  workDir: string;
  taskDir: string;
  agentPrefix: string;
  defaults: { as: OpenAs };
  devPluginDirs: string[];
  repos: Repo[];
  presets: Record<string, Preset>;
  promptSection: boolean;
  denyEditsInRepos: boolean;
  contracts: { glob: string; peer: string }[];
  childMessaging: ChildMessaging;
  promptExtra?: string;
};

export type Parsed = { manifest: Manifest; errors: [] } | { manifest?: undefined; errors: string[] };

// hc terminal names: 1-32 of a-z 0-9 - _ . starting with a letter or digit.
export const HC_NAME = /^[a-z0-9][a-z0-9._-]{0,31}$/;
const OPEN_AS: readonly string[] = ['subagents', 'spaces', 'dirs'];
const CHILD_MESSAGING: readonly string[] = ['transport-only', 'any'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback: string) => (typeof v === 'string' && v !== '' ? v : fallback);

function repoErrors(raw: unknown, i: number, prefix: string, seen: Set<string>): string[] {
  if (!isObj(raw)) return [`repos[${i}] is not an object`];
  const errs: string[] = [];
  const name = raw.name;
  if (typeof name !== 'string' || !HC_NAME.test(prefix + name)) {
    errs.push(`repos[${i}].name ${JSON.stringify(name)}: "${prefix}<name>" must be 1-32 of a-z 0-9 - _ . (an hc name)`);
  } else if (seen.has(name)) errs.push(`repos[${i}].name "${name}" is listed twice`);
  else seen.add(name);
  if (typeof raw.path !== 'string' || raw.path === '') errs.push(`repos[${i}].path is missing`);
  if ('CLAUDE_CONFIG_DIR' in raw && typeof raw.CLAUDE_CONFIG_DIR !== 'string') errs.push(`repos[${i}].CLAUDE_CONFIG_DIR must be a path`);
  return errs;
}

function presetErrors(presets: unknown, names: Set<string>): string[] {
  if (presets === undefined) return [];
  if (!isObj(presets)) return ['presets is not an object'];
  return Object.entries(presets).flatMap(([key, p]) => {
    if (key === 'all') return ['presets: "all" is reserved (@all opens every repo)'];
    if (!isObj(p) || !Array.isArray(p.repos)) return [`presets.${key}.repos is missing`];
    return p.repos.filter((r) => !names.has(r as string)).map((r) => `presets.${key}: unknown repo ${JSON.stringify(r)}`);
  });
}

function contractErrors(contracts: unknown, names: Set<string>): string[] {
  if (contracts === undefined) return [];
  if (!Array.isArray(contracts)) return ['contracts must be a list'];
  return contracts.flatMap((c, i) => {
    if (!isObj(c) || typeof c.glob !== 'string' || c.glob === '') return [`contracts[${i}].glob is missing`];
    return names.has(c.peer as string) ? [] : [`contracts[${i}].peer: unknown repo ${JSON.stringify(c.peer)}`];
  });
}

export function parseManifest(text: string, fallbackName: string): Parsed {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { errors: [`not valid JSON: ${(err as Error).message}`] };
  }
  if (!isObj(raw)) return { errors: ['the manifest is not a JSON object'] };
  const prefix = str(raw.agentPrefix, '');
  const repos = Array.isArray(raw.repos) ? raw.repos : [];
  const seen = new Set<string>();
  const errors = [
    ...(Array.isArray(raw.repos) ? [] : ['repos must be a list']),
    ...repos.flatMap((r, i) => repoErrors(r, i, prefix, seen)),
    ...presetErrors(raw.presets, seen),
    ...contractErrors(raw.contracts, seen),
    ...(isObj(raw.defaults) && raw.defaults.as !== undefined && !OPEN_AS.includes(raw.defaults.as as string)
      ? [`defaults.as must be one of ${OPEN_AS.join(', ')}`]
      : []),
    ...(raw.childMessaging !== undefined && !CHILD_MESSAGING.includes(raw.childMessaging as string)
      ? [`childMessaging must be one of ${CHILD_MESSAGING.join(', ')}`]
      : []),
  ];
  if (errors.length) return { errors };
  return { manifest: withDefaults(raw, fallbackName, prefix, repos as Repo[]), errors: [] };
}

function withDefaults(raw: Record<string, unknown>, fallbackName: string, agentPrefix: string, repos: Repo[]): Manifest {
  const defaults = isObj(raw.defaults) ? raw.defaults : {};
  return {
    name: str(raw.name, fallbackName),
    workDir: str(raw.workDir, '..'),
    taskDir: str(raw.taskDir, 'docs/tasks'),
    agentPrefix,
    defaults: { as: (defaults.as as OpenAs) ?? 'subagents' },
    devPluginDirs: Array.isArray(raw.devPluginDirs) ? (raw.devPluginDirs as string[]) : [],
    repos,
    presets: isObj(raw.presets) ? (raw.presets as Record<string, Preset>) : {},
    promptSection: raw.promptSection !== false,
    denyEditsInRepos: raw.denyEditsInRepos !== false,
    contracts: Array.isArray(raw.contracts) ? (raw.contracts as Manifest['contracts']) : [],
    childMessaging: (raw.childMessaging as ChildMessaging) ?? 'transport-only',
    promptExtra: typeof raw.promptExtra === 'string' ? raw.promptExtra : undefined,
  };
}

// `~` and relative paths, resolved against $HOME and the home repo's root;
// `.` and `..` are folded by spelling, absolute paths included, so
// `/a/new/../../b` is `/b` whether or not `new` exists.
export function resolvePath(p: string, base: string, home: string): string {
  const abs = p === '~' || p.startsWith('~/') ? home + p.slice(1) : p;
  const parts = abs.startsWith('/') ? [''] : base.split('/');
  for (const seg of abs.split('/')) {
    if (seg === '..') {
      if (parts.length > 1) parts.pop();
    } else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return parts.join('/') || '/';
}

// The CLAUDE_CONFIG_DIR a repo's agent runs under: the repo's key, else the
// home session's, else none (the child argv then says `-u CLAUDE_CONFIG_DIR`).
export function effectiveConfigDir(repo: Repo, homeValue: string | undefined, home: string): string | undefined {
  if (repo.CLAUDE_CONFIG_DIR) return resolvePath(repo.CLAUDE_CONFIG_DIR, home, home);
  return homeValue || undefined;
}
