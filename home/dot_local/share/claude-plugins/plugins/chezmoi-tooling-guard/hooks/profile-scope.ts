import type { EngineInterface } from 'claude-code';
import { escapeRe } from './env';

// Bash profile-scope nudge: `claude plugin install/uninstall/update/enable/
// disable <name>[@marketplace]` naming exactly one profile explicitly (via a
// CLAUDE_CONFIG_DIR assignment) for a plugin packages.yaml's global list
// declares machine-wide gets an `ask`, never a `deny`. A bare command naming
// no profile (the session's own ambient CLAUDE_CONFIG_DIR) is always left
// alone -- that's the ordinary case, not the mistake this exists to catch.
//
// Only fires on a command Claude itself just typed into one Bash tool call
// -- never a script-file line (the real for_each_claude_env/run_claude_in_env
// automation in shared-utils.sh always emits one bare `CLAUDE_CONFIG_DIR=
// <dir> claude plugin <verb> ...` per profile, never a chain). So, unlike
// shell-scan.ts's segmentBoundaries (sized for bash-write-detection.ts's
// fail-closed security guarantee, must survive adversarial syntax), a missed
// boundary here only costs a missed reminder: `;`, newline, `&&`, `||` and a
// lone `|` -- what a hand-typed chain realistically uses -- is enough.
// shortcut: a lone `&` and redirect forms (`2>&1`, `0<&3`) aren't recognized
// as boundaries; no real automation or doc here backgrounds a `claude
// plugin` call, so this is accepted, not a gap to close. Unlike
// shell-scan.ts's version, this doesn't mask quoted spans first either: the
// only values ever read across a boundary -- a CLAUDE_CONFIG_DIR path, a
// plugin@marketplace name -- never contain `;`/`&&`/`||`/`|`/newline
// themselves, quoted or not.
const BOUNDARY_OPERATOR = /;|\n|&&|\|\|?/g;

function segmentBoundaries(command: string): number[] {
  const bounds = [0];
  for (const m of command.matchAll(BOUNDARY_OPERATOR)) bounds.push((m.index ?? 0) + m[0].length);
  return bounds;
}

const STATE_CHANGING_VERBS = new Set(['install', 'i', 'uninstall', 'remove', 'update', 'enable', 'disable']);
const CLAUDE_PLUGIN_CMD = /\bclaude\s+plugins?\s+(\S+)/;
// Only a `CLAUDE_CONFIG_DIR=` assignment decides which profile `claude
// plugin` actually writes to -- a `.claude-<name>` path appearing anywhere
// else in the command (a `cat`, `cd`, or any other unrelated reference) names
// nothing, so the match is scoped to the assignment's own value rather than
// scanned for anywhere. That scoping is what rules out a `.claude-plugin/`
// manifest folder or a profile's own `.claude-settings.json` filename as
// "another profile" too: neither can appear inside the assignment itself.
const NAMED_PROFILE = /(?<![\w])CLAUDE_CONFIG_DIR=['"]?[^\s'"]*?\.claude-([a-zA-Z0-9][\w-]*)(?![\w.-])/g;
// A `for ... in ...` loop already means the command is deliberately iterating
// profiles itself -- the same shape the install/uninstall-everywhere scripts
// use. Checked against the whole command (a loop's `for x in ...` and its
// body are different segments), not scoped to one. shortcut: an unrelated
// "for X in" substring elsewhere could still suppress the check -- a rare
// false negative this heuristic scanner accepts rather than parsing
// `do`/`done` structure for real.
const PROFILE_LOOP = /\bfor\s+\w+\s+in\b/;

export type ScopeVerdict = { decision: 'ask'; reason: string };

function namedProfiles(command: string): Set<string> {
  const names = new Set<string>();
  for (const m of command.matchAll(NAMED_PROFILE)) names.add(m[1]);
  return names;
}

// Bare plugin name from each real `- 'name@marketplace'` (or `"..."`) list
// item under the actual `plugins:` key within `claude_code:` -- not the whole
// file, which declares other `name@value`-shaped lists (skills,
// marketplaces) that must never count as "installed everywhere" just
// because they share that shape, and not a commented-out entry (`#
// - '...'`), which was never actually installed anywhere. List items share
// the `plugins:` key's own indentation in this file's style, so a real
// sibling key (not a list item, not a comment) at that same indentation is
// what ends the block -- a plain indentation cutoff can't tell a sibling key
// apart from a list item at the same level.
const PLUGIN_ITEM = /^-\s*['"]([^'"@]+)@[\w-]+['"]/;

// The first `plugins:` key after claude_code: that's still nested inside it
// -- more indented than claude_code: itself, and before any sibling key at
// or above that same indent ends its mapping. Without this, a `plugins:` key
// belonging to some other top-level config elsewhere in the file would be
// mistaken for claude_code:'s own list.
function claudeCodePluginsKeyIndex(lines: string[]): number {
  const claudeCodeIndex = lines.findIndex((line) => /^(\s*)claude_code:\s*(#.*)?$/.test(line));
  if (claudeCodeIndex === -1) return -1;
  // `\s*` matches zero occurrences too, so this regex always matches -- the
  // assertion can't actually fail, Biome just can't prove that statically.
  // biome-ignore lint/style/noNonNullAssertion: always matches, see above
  const claudeCodeIndent = /^(\s*)/.exec(lines[claudeCodeIndex])![1].length;
  for (let i = claudeCodeIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') continue;
    if (line.length - line.trimStart().length <= claudeCodeIndent) return -1;
    if (/^(\s*)plugins:\s*(#.*)?$/.test(line)) return i;
  }
  return -1;
}

function declaredGlobalPlugins(packagesText: string): string[] {
  const lines = packagesText.split('\n');
  const keyIndex = claudeCodePluginsKeyIndex(lines);
  if (keyIndex === -1) return [];
  // biome-ignore lint/style/noNonNullAssertion: always matches, see above
  const indentLen = /^(\s*)/.exec(lines[keyIndex])![1].length;
  const names: string[] = [];
  for (let i = keyIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '') continue;
    if (line.length - line.trimStart().length < indentLen) break; // dedented past claude_code's own mapping
    if (trimmed.startsWith('#')) continue; // a comment -- never a declared name, never ends the block
    if (!trimmed.startsWith('-')) break; // a real sibling key at this same indentation -- block is over
    const m = PLUGIN_ITEM.exec(trimmed);
    if (m) names.push(m[1]);
  }
  return names;
}

// Every `claude plugin <verb>` occurrence in the command, not just the
// first -- a read-only call earlier in a compound command (`claude plugin
// list; ... claude plugin uninstall ...`) must not hide a real one later.
// Clones CLAUDE_PLUGIN_CMD with a `g` flag rather than duplicating its
// pattern text, so the two checks can never drift out of agreement.
function claudePluginCalls(command: string): Array<{ verb: string; start: number; end: number }> {
  return [...command.matchAll(new RegExp(CLAUDE_PLUGIN_CMD, 'g'))].map((m) => ({ verb: m[1], start: m.index, end: m.index + m[0].length }));
}

function segmentEndAfter(command: string, index: number): number {
  for (const bound of segmentBoundaries(command)) if (bound > index) return bound;
  return command.length;
}

function segmentStartBefore(command: string, index: number): number {
  let start = 0;
  for (const bound of segmentBoundaries(command)) {
    if (bound > index) break;
    start = bound;
  }
  return start;
}

// Flanked by anything that isn't itself part of an identifier or the
// `@marketplace` shape -- not just whitespace/start/end, so a quoted name
// (`'home-repo@...'`) or one butted directly against a shell separator
// (`home-repo@...&&`) still counts as a match, not just a space-delimited
// token.
function pluginNamePattern(name: string): RegExp {
  return new RegExp(`(?<![\\w@.-])${escapeRe(name)}(?:@[\\w-]+)?(?![\\w@.-])`);
}

export async function checkProfileScope($: EngineInterface, rawCommand: string, sourceRoot: string | undefined): Promise<ScopeVerdict | undefined> {
  // A `\` immediately followed by a newline is a shell line continuation, not
  // a command separator -- segmentBoundaries would otherwise split on that
  // newline anyway, cutting a CLAUDE_CONFIG_DIR assignment or a plugin name
  // away from the call it belongs to. Replaced with two spaces (not removed)
  // so every index computed below still lines up with this string.
  const command = rawCommand.replace(/\\\n/g, '  ');

  if (PROFILE_LOOP.test(command)) return undefined;

  const calls = claudePluginCalls(command).filter((c) => STATE_CHANGING_VERBS.has(c.verb));
  if (calls.length === 0) return undefined;
  if (namedProfiles(command).size === 0) return undefined; // no profile named anywhere -- ambient profile, nothing to flag

  if (!sourceRoot) return undefined; // can't check packages.yaml for ground truth -- fail quiet, not noisy
  const packagesText = await $.fs.read(`${sourceRoot}/.chezmoidata/packages.yaml`).catch(() => undefined);
  if (packagesText === undefined) return undefined;
  const declaredNames = declaredGlobalPlugins(packagesText);

  // Each call's own profile (scoped to its own shell segment -- a
  // `CLAUDE_CONFIG_DIR=X` prefix is a one-off assignment for that single
  // command, not a persisting one, so it belongs to that call's segment
  // alone; 0 or 2+ named there resolves to no profile) and declared plugin
  // name. Look up the plugin by declared name rather than by shape: finds a
  // bare name with no `@marketplace` suffix (a valid CLI argument) and isn't
  // thrown off by a CLI flag sitting between the verb and the plugin
  // argument.
  const callInfo = calls.map((call) => {
    const segmentStart = segmentStartBefore(command, call.start);
    const segmentEnd = segmentEndAfter(command, call.start);
    const profiles = namedProfiles(command.slice(segmentStart, segmentEnd));
    const profile = profiles.size === 1 ? [...profiles][0] : undefined;
    const afterVerb = command.slice(call.end, segmentEnd);
    const pluginName = declaredNames.find((name) => pluginNamePattern(name).test(afterVerb));
    return { pluginName, profile };
  });

  // "Already cross-profile-aware" is per PLUGIN, not per command: 2+ distinct
  // profiles touching the SAME declared plugin elsewhere in the command (e.g.
  // three chained `CLAUDE_CONFIG_DIR=<profile> claude plugin install
  // home-repo` calls, one per profile) exempt that plugin, but an unrelated
  // plugin touched under a different profile must not also exempt this one --
  // installing plugin A into "work" and, separately, plugin B (the actually
  // globally-declared one) into only "personal" is still a real slip on B.
  for (const { pluginName, profile } of callInfo) {
    if (pluginName === undefined || profile === undefined) continue;
    const profilesForThisPlugin = new Set(callInfo.filter((c) => c.pluginName === pluginName && c.profile !== undefined).map((c) => c.profile));
    if (profilesForThisPlugin.size !== 1) continue; // 2+ profiles already cover this plugin -- deliberate
    return {
      decision: 'ask',
      reason: `"${pluginName}" is in packages.yaml's global plugins list, installed into every Claude Code profile by chezmoi -- this command names only the "${profile}" profile. Every profile (see claude-tooling.md; uninstall-claude-plugin-everywhere already handles all of them), or just this one on purpose?`,
    };
  }
  return undefined;
}

// Cheap, synchronous pre-check so register.ts can decide whether a Bash
// command is even plugin-shaped before paying for the chezmoiSourceRoot()
// subprocess spawn.
export function looksLikePluginCommand(command: string): boolean {
  return CLAUDE_PLUGIN_CMD.test(command);
}
