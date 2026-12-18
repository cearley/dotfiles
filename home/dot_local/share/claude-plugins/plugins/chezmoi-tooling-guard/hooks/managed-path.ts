import type { EngineInterface } from 'claude-code';
import { escapeRe } from './env';

// Chezmoi-managed-file/key verdict: decides whether a path is even in scope,
// then whether an Edit/Write should be denied or asked about because it
// targets a file chezmoi manages, or a managed baseline key inside one. See
// the glossary's "managed (file vs. key)" entry for why the two are judged
// differently: a Write to a managed file is always denied; an Edit is denied
// only when a managed key is touched. Also covers a second, Bash-only way
// this same modify_ merge model gets corrupted: `chezmoi add`/`re-add`
// targeting a profile settings.json directly (see checkChezmoiAddCommand).

const MANAGED_KEYS = ['skillOverrides', 'hooks', 'enabledPlugins', 'extraKnownMarketplaces', 'permissions', '_chezmoiManaged'];

function dirname(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx <= 0 ? '/' : p.slice(0, idx);
}

// In scope for this guard at all: under $HOME/.claude*/ (live/deployed) or
// the chezmoi source tree's dot_claude*/ directory (unapplied edits). Anything
// else returns false immediately -- no further resolution work needed.
function inScope(realPath: string, home: string, sourceRoot: string | undefined): boolean {
  if (new RegExp(`^${escapeRe(home)}/\\.claude[^/]*/`).test(realPath)) return true;
  if (sourceRoot && new RegExp(`^${escapeRe(sourceRoot)}/dot_claude[^/]*/`).test(realPath)) return true;
  return false;
}

async function realPathOf($: EngineInterface, path: string): Promise<string> {
  const stat = await $.fs.stat(path, { resolve: true }).catch(() => undefined);
  return stat?.realPath ?? path;
}

function stripWs(s: string): string {
  return s.replace(/\s+/g, '');
}

// `chezmoi add`/`re-add` on a profile settings.json corrupts its modify_
// merge script -- caught before the general Bash write-detection pass.
const ADD_PATTERN = /(^|[\s;&|])chezmoi\s+(\S+\s+)?(add|re-add)\s+[^;&|]*\.claude[\w-]*\/settings\.json/;

export function checkChezmoiAddCommand(command: string): Verdict | undefined {
  if (!ADD_PATTERN.test(command)) return undefined;
  return {
    decision: 'deny',
    reason:
      "A profile settings.json is a chezmoi modify_ target: `chezmoi add` would replace its merge script with a full snapshot of the live file (runtime keys included), and `re-add` does nothing. Edit the .claude-settings.json next to that profile's modify_settings.json.tmpl instead, then chezmoi apply.",
  };
}

// Whether old_string/new_string touches a managed key -- by naming it
// directly, or via a nested value without the key name itself (e.g. one
// permissions.allow entry) -- compared whitespace-stripped, since old_string
// rarely matches JSON.stringify's own formatting.
async function managedKeyTouched($: EngineInterface, oldString: string, newString: string, path: string): Promise<boolean> {
  const haystack = `${oldString}\n${newString}`;
  if (MANAGED_KEYS.some((key) => haystack.includes(`"${key}"`))) return true;
  if (!oldString) return false;

  const text = await $.fs.read(path).catch(() => undefined);
  if (text === undefined) return false;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  const picked: Record<string, unknown> = {};
  for (const key of MANAGED_KEYS) if (key in parsed) picked[key] = parsed[key];
  const managedNorm = stripWs(JSON.stringify(picked));
  const oldNorm = stripWs(oldString);
  return oldNorm.length > 0 && managedNorm.includes(oldNorm);
}

export type Verdict = { decision: 'deny' | 'ask'; reason: string };

export async function checkManagedPath(
  $: EngineInterface,
  filePath: string,
  tool: 'Edit' | 'Write',
  env: { home: string; sourceRoot: string | undefined },
  editInput?: { old_string?: string; new_string?: string },
): Promise<Verdict | undefined> {
  const realPath = await realPathOf($, filePath);
  if (!inScope(realPath, env.home, env.sourceRoot)) return undefined;

  const managedResult = await $.process.run(['chezmoi', 'managed', '--path-style', 'absolute', realPath]).catch(() => undefined);
  if (!managedResult) {
    return { decision: 'ask', reason: "chezmoi isn't reachable, so managed-file detection is disabled for this call -- treat this edit with extra care." };
  }
  if (managedResult.exitCode !== 0 || !managedResult.stdout.trim()) return undefined; // not chezmoi-managed

  const sourceResult = await $.process.run(['chezmoi', 'source-path', realPath]).catch(() => undefined);
  const sourcePath = sourceResult?.exitCode === 0 ? sourceResult.stdout.trim() : `(run: chezmoi source-path "${realPath}")`;

  if (!realPath.endsWith('settings.json')) {
    return {
      decision: 'deny',
      reason: `This file is chezmoi-managed (tracked from ${sourcePath}). Editing the deployed copy directly gets silently overwritten or reasserted on the next chezmoi apply -- edit the source instead.`,
    };
  }

  const editHint = `Edit ${dirname(sourcePath)}/.claude-settings.json (read by ${sourcePath}) instead, then chezmoi apply`;

  if (tool === 'Write') {
    return {
      decision: 'deny',
      reason: `This settings.json is chezmoi-managed. A full overwrite bypasses the modify_ merge model regardless of which keys change -- ${editHint}.`,
    };
  }

  const touched = await managedKeyTouched($, editInput?.old_string ?? '', editInput?.new_string ?? '', realPath);
  if (!touched) return undefined;
  return {
    decision: 'deny',
    reason: `${MANAGED_KEYS.join('/')} in settings.json are chezmoi-managed baseline keys, not local toggles. ${editHint} -- a direct edit here drifts from source and gets silently overwritten or reasserted on the next apply.`,
  };
}
