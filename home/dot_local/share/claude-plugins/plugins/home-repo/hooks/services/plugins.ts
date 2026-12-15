// devPluginDirs: which plugins this session loaded by --plugin-dir.
// No API lists the loaded plugins, so the plugin.register hook (register.ts)
// fills `loaded` with each plugin's root, name and provenance (`<name>@inline`
// for --plugin-dir). It sees only the plugins admitted after this module
// loaded, so a dir seen nowhere is only "may not be loaded live"; one whose
// plugin name was seen from elsewhere (a marketplace) surely isn't. When the
// hook saw nothing at all, nothing is said. `notLive` is pure: `real` gives a
// path's physical form, `nameOf` a plugin dir's plugin.json name.
//
// modInstalledInProfile (below) is a second, unrelated check, for a
// *different* profile than this session's own: whether a child's target
// CLAUDE_CONFIG_DIR has home-repo installed at user scope.

import type { EngineInterface } from 'claude-code';
import { resolvePath } from '../domain/manifest';
import { physical } from '../domain/edits';
import { toast } from './session/ctx';
import { getRoot, loadManifest } from './session/session';

export type Seen = { name: string; provenance: string };
export const loaded = new Map<string, Seen>();

export type NotLive = { dir: string; as?: string };

// The devPluginDirs entries (already absolute) not seen loaded live.
export async function notLive(
  dirs: readonly string[],
  plugins: ReadonlyMap<string, Seen>,
  real: (p: string) => Promise<string>,
  nameOf: (dir: string) => Promise<string | undefined>,
): Promise<NotLive[]> {
  if (!dirs.length || !plugins.size) return [];
  const live = new Set<string>();
  for (const [r, s] of plugins) if (s.provenance.endsWith('@inline')) live.add(await real(r));
  const out: NotLive[] = [];
  for (const d of dirs) {
    if (live.has(await real(d))) continue;
    const name = await nameOf(d);
    out.push({ dir: d, as: [...plugins.values()].find((s) => s.name === name)?.provenance });
  }
  return out;
}

export function notLiveText(given: string, as: string | undefined): string {
  return as
    ? `home-repo: ${given} is loaded as ${as}, not live; start with claude --plugin-dir ${given} to load it`
    : `home-repo: ${given} may not be loaded live; start with claude --plugin-dir ${given} to load it`;
}

// Whether home-repo is installed at user scope in a profile (its
// effectiveConfigDir, or ~/.claude when none), read from that profile's own
// `plugins/installed_plugins.json` (the format Claude Code itself writes).
// Checked at `/home open` time (subagents.ts) to decide whether a child
// needs its rules in argv too (argv.ts): a read or parse failure, or no such
// entry, answers false, the safer default (the argv fallback then carries
// them). This can't see a `--plugin-dir` dev load in that other profile, only
// a user-scope install, which is how this mod expects to run in a repo it
// didn't start in (README: install once per profile at user scope).
export async function modInstalledInProfile($: EngineInterface, configDir: string | undefined, home: string): Promise<boolean> {
  const dir = configDir || `${home}/.claude`;
  const text = await $.fs.read(`${dir}/plugins/installed_plugins.json`).catch(() => undefined);
  if (text === undefined) return false;
  try {
    const plugins = (JSON.parse(text) as { plugins?: Record<string, { scope?: string }[]> }).plugins ?? {};
    return Object.entries(plugins).some(([key, entries]) => key.startsWith('home-repo@') && Array.isArray(entries) && entries.some((e) => e?.scope === 'user'));
  } catch {
    return false;
  }
}

async function pluginName($: EngineInterface, dir: string): Promise<string | undefined> {
  const text = await $.fs.read(`${dir}/.claude-plugin/plugin.json`).catch(() => undefined);
  try {
    const name = text === undefined ? undefined : (JSON.parse(text) as { name?: unknown }).name;
    return typeof name === 'string' ? name : undefined;
  } catch {
    return undefined;
  }
}

// session.start (home role): toast for each devPluginDirs entry not seen
// loaded live, against this session's own manifest.
export async function warnDevPlugins($: EngineInterface): Promise<void> {
  const { manifest: m } = await loadManifest($);
  if (!m) return;
  const home = (await $.env.get('HOME')) ?? '';
  const abs = new Map(m.devPluginDirs.map((d) => [resolvePath(d, getRoot(), home), d]));
  const real = async (p: string) => (await physical($, p)) ?? p;
  for (const n of await notLive([...abs.keys()], loaded, real, (d) => pluginName($, d))) toast($, notLiveText(abs.get(n.dir) ?? n.dir, n.as));
}
