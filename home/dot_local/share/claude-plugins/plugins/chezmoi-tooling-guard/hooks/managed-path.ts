import type { EngineInterface } from 'claude-code';
import { escapeRe } from './env';
import { unmanagedSkillsOrRulesVerdict } from './skills-rules';
import type { Verdict } from './verdict';

// Chezmoi-managed-file/key verdict: decides whether a path is even in scope,
// then whether an Edit/Write should be denied or asked about because it
// targets a file chezmoi manages, or a managed baseline key inside one. See
// the glossary's "managed (file vs. key)" entry for why the two are judged
// differently: a Write to a managed file is always denied; an Edit is denied
// only when a managed key is touched. Also covers a second, Bash-only way
// this same modify_ merge model gets corrupted: `chezmoi add`/`re-add`
// targeting a profile settings.json directly (see checkChezmoiAddCommand),
// and a third, distinct from both -- a brand-new, not-yet-tracked file under
// skills/ or rules/ (see skills-rules.ts).

function dirname(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx <= 0 ? '/' : p.slice(0, idx);
}

function basename(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx === -1 ? p : p.slice(idx + 1);
}

// In scope for this guard at all: under $HOME/.claude*/ (live/deployed).
// Anything else returns false immediately -- no further resolution work
// needed. The chezmoi source tree itself (dot_claude*/, unapplied edits) is
// deliberately not scoped in here: `chezmoi managed` only ever recognizes
// target-tree paths (confirmed live -- it returns empty output for a
// source-tree path), so checkManagedPath's own managed-check below already
// falls through to "not managed" for one regardless. Scoping it in here
// would only buy an extra chezmoiSourceRoot() subprocess spawn on every
// Edit/Write for an outcome this already reaches for free.
function inScope(realPath: string, home: string): boolean {
  return new RegExp(`^${escapeRe(home)}/\\.claude[^/]*/`).test(realPath);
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

// The live settings.json's own record of what chezmoi last applied: a
// per-profile, always-current managed-key list, instead of a hand-maintained
// constant that can (and did) drift from the actual .claude-settings.json
// files -- see claude-settings-modifier's header for what writes this field.
async function liveManagedKeys($: EngineInterface, path: string): Promise<{ keys: string[]; parsed: Record<string, unknown> } | undefined> {
  const text = await $.fs.read(path).catch(() => undefined);
  if (text === undefined) return undefined;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const managed = parsed._chezmoiManaged;
    const keys = typeof managed === 'string' ? Object.keys(JSON.parse(managed)) : [];
    return { keys: [...keys, '_chezmoiManaged'], parsed };
  } catch {
    return undefined;
  }
}

// Whether old_string/new_string touches a managed key -- by naming it
// directly, or via a nested value without the key name itself (e.g. one
// permissions.allow entry) -- compared whitespace-stripped, since old_string
// rarely matches JSON.stringify's own formatting.
function keyTouched(oldString: string, newString: string, keys: string[], parsed: Record<string, unknown>): boolean {
  const haystack = `${oldString}\n${newString}`;
  if (keys.some((key) => haystack.includes(`"${key}"`))) return true;
  if (!oldString) return false;

  const picked: Record<string, unknown> = {};
  for (const key of keys) if (key in parsed) picked[key] = parsed[key];
  const managedNorm = stripWs(JSON.stringify(picked));
  const oldNorm = stripWs(oldString);
  return oldNorm.length > 0 && managedNorm.includes(oldNorm);
}

async function managedFileReason($: EngineInterface, realPath: string, sourcePath: string | undefined): Promise<string> {
  // For a file inside an archive external, source-path prints a path that doesn't exist.
  if (sourcePath !== undefined && !(await $.fs.stat(sourcePath).catch(() => undefined))) {
    return "This file is chezmoi-managed and comes from an external repo. Editing the deployed copy directly gets overwritten on the next chezmoi apply -- edit that repo, then update its pinned commit in the chezmoi source's .chezmoiexternal.toml.tmpl.";
  }
  return `This file is chezmoi-managed (tracked from ${sourcePath ?? `chezmoi source-path "${realPath}"`}). Editing the deployed copy directly gets silently overwritten or reasserted on the next chezmoi apply -- edit the source instead.`;
}

export async function checkManagedPath(
  $: EngineInterface,
  filePath: string,
  tool: 'Edit' | 'Write' | 'Bash',
  home: string,
  editInput?: { old_string?: string; new_string?: string },
): Promise<Verdict | undefined> {
  const realPath = await realPathOf($, filePath);
  if (!inScope(realPath, home)) return undefined;

  const managedResult = await $.process.run(['chezmoi', 'managed', '--path-style', 'absolute', realPath]).catch(() => undefined);
  if (!managedResult) {
    return { decision: 'ask', reason: "chezmoi isn't reachable, so managed-file detection is disabled for this call -- treat this edit with extra care." };
  }
  if (managedResult.exitCode !== 0 || !managedResult.stdout.trim()) return unmanagedSkillsOrRulesVerdict($, realPath, home); // not chezmoi-managed

  const sourceResult = await $.process.run(['chezmoi', 'source-path', realPath]).catch(() => undefined);
  const sourcePath = sourceResult?.exitCode === 0 ? sourceResult.stdout.trim() : undefined;

  // The real test for "does this need the settings.json-specific (full-
  // overwrite / key-level) treatment below": its source is a modify_ script
  // -- not a filename guess, which would misroute a managed *-settings.json
  // with a plain create_/copy source, or miss a modify_ target not literally
  // named settings.json.
  if (sourcePath === undefined || !basename(sourcePath).startsWith('modify_')) {
    return { decision: 'deny', reason: await managedFileReason($, realPath, sourcePath) };
  }

  const editHint = `Edit ${dirname(sourcePath)}/.claude-settings.json (read by ${sourcePath}) instead, then chezmoi apply`;

  if (tool === 'Write') {
    return {
      decision: 'deny',
      reason: `This settings.json is chezmoi-managed. A full overwrite bypasses the modify_ merge model regardless of which keys change -- ${editHint}.`,
    };
  }
  if (tool === 'Bash') {
    // Bash has no old_string/new_string to key-filter against, so this
    // candidate is judged on sight alone -- honestly, as "can't prove
    // read-only", not as the Write tier's "is a full overwrite" (it may just
    // be a read that findUnsafeCandidatePaths couldn't clear, e.g. an
    // unrecognized verb).
    return {
      decision: 'deny',
      reason: `This command touches a chezmoi-managed settings.json and Bash calls here can't be proven read-only -- if it writes, it bypasses the modify_ merge model regardless of which keys change. ${editHint} if you need to change a setting.`,
    };
  }

  const resolved = await liveManagedKeys($, realPath);
  if (!resolved) return undefined; // can't read/parse the live file -- fail lenient, not denied
  if (!keyTouched(editInput?.old_string ?? '', editInput?.new_string ?? '', resolved.keys, resolved.parsed)) return undefined;
  return {
    decision: 'deny',
    reason: `${resolved.keys.join('/')} in settings.json are chezmoi-managed baseline keys, not local toggles. ${editHint} -- a direct edit here drifts from source and gets silently overwritten or reasserted on the next apply.`,
  };
}
