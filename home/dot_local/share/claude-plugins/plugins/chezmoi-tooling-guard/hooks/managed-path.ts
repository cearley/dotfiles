import type { EngineInterface } from 'claude-code';
import { dirname, inScope, realPathOf } from './env';

// Chezmoi-managed-file/key verdict: given a path env.ts has already confirmed
// is in scope, decide whether an Edit/Write should be denied or asked about
// because it targets a file chezmoi manages, or a managed baseline key inside
// one. See the glossary's "managed (file vs. key)" entry for why the two are
// judged differently: a Write to a managed file is always denied; an Edit is
// denied only when a managed key is touched.

const MANAGED_KEYS = ['skillOverrides', 'hooks', 'enabledPlugins', 'extraKnownMarketplaces', 'permissions', '_chezmoiManaged'];

function stripWs(s: string): string {
  return s.replace(/\s+/g, '');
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
    reason: `skillOverrides/hooks/enabledPlugins/extraKnownMarketplaces/permissions/_chezmoiManaged in settings.json are chezmoi-managed baseline keys, not local toggles. ${editHint} -- a direct edit here drifts from source and gets silently overwritten or reasserted on the next apply.`,
  };
}
