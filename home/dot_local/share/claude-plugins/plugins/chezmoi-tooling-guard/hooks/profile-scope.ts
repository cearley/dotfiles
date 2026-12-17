import type { EngineInterface } from 'claude-code';
import { escapeRe } from './env';
import { segmentBoundaries } from './shell-scan';

// Bash profile-scope nudge: `claude plugin install/uninstall/update/enable/
// disable <name>[@marketplace]` naming exactly one profile explicitly (via a
// CLAUDE_CONFIG_DIR assignment or a literal path containing `.claude-<name>`)
// for a plugin packages.yaml's global list declares machine-wide gets an
// `ask`, never a `deny`: that list is installed into every profile by
// chezmoi's for_each_claude_env script (see claude-tooling.md), so naming one
// profile explicitly is very likely a slip, not a choice -- but a genuine
// single-profile exception is real enough that this only asks, it never
// silently corrects or blocks. A bare command naming no profile (the
// session's own ambient CLAUDE_CONFIG_DIR) is always left alone: that's the
// ordinary case, not the mistake this exists to catch.

const STATE_CHANGING_VERBS = new Set(['install', 'i', 'uninstall', 'remove', 'update', 'enable', 'disable']);
const CLAUDE_PLUGIN_CMD = /\bclaude\s+plugins?\s+(\S+)/;
// Excludes `.claude-plugin` specifically: every plugin (this one included)
// deploys a `.claude-plugin/` manifest folder, which is not a profile --
// without the exclusion, a path through one in the same command as a real
// `CLAUDE_CONFIG_DIR=...` assignment reads as two profiles named (skipping
// the check), and a path through one with no real profile named reads as a
// nonexistent "plugin" profile. The trailing boundary excludes `.`/`-` too
// (not just `\b`'s word-vs-non-word line), so a profile's own
// `.claude-<name>.something` file (e.g. `.claude-settings.json`) doesn't
// read as a same-named profile either -- the same false-positive shape as
// `.claude-plugin`, just from a different real file.
const NAMED_PROFILE = /\.claude-(?!plugin\b)([a-zA-Z0-9][\w-]*)(?![\w.-])/g;
// A `for ... in ...` loop already means the command is deliberately iterating
// profiles itself -- the same shape `uninstall-claude-plugin-everywhere` and
// this script's own chezmoi-apply plugin-install loop both use. Checked
// against the *whole* command, not just the segment holding the `claude
// plugin` call: a shell for-loop's `for x in ...` and its body are always
// different segments (split on `;`/newline), so scoping this to one segment
// would break the very case it exists to exempt. shortcut: an unrelated
// "for X in" substring elsewhere in a compound command could still suppress
// the check; fixing that needs real shell-structure parsing (matching the
// loop to the `do`/`done` it actually belongs to), which this heuristic
// scanner doesn't do -- upgrade this if that false-negative is ever real.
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

function declaredGlobalPlugins(packagesText: string): string[] {
  const lines = packagesText.split('\n');
  const keyIndex = lines.findIndex((line) => /^(\s*)plugins:\s*(#.*)?$/.test(line));
  if (keyIndex === -1) return [];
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

// Flanked by anything that isn't itself part of an identifier or the
// `@marketplace` shape -- not just whitespace/start/end, so a quoted name
// (`'home-repo@...'`) or one butted directly against a shell separator
// (`home-repo@...&&`) still counts as a match, not just a space-delimited
// token.
function pluginNamePattern(name: string): RegExp {
  return new RegExp(`(?<![\\w@.-])${escapeRe(name)}(?:@[\\w-]+)?(?![\\w@.-])`);
}

export async function checkProfileScope($: EngineInterface, command: string, sourceRoot: string | undefined): Promise<ScopeVerdict | undefined> {
  if (PROFILE_LOOP.test(command)) return undefined;

  const calls = claudePluginCalls(command).filter((c) => STATE_CHANGING_VERBS.has(c.verb));
  if (calls.length === 0) return undefined;
  if (namedProfiles(command).size === 0) return undefined; // no profile named anywhere -- ambient profile, nothing to flag

  if (!sourceRoot) return undefined; // can't check packages.yaml for ground truth -- fail quiet, not noisy
  const packagesText = await $.fs.read(`${sourceRoot}/.chezmoidata/packages.yaml`).catch(() => undefined);
  if (packagesText === undefined) return undefined;
  const declaredNames = declaredGlobalPlugins(packagesText);

  // Look up by declared name rather than by shape: finds a bare name with no
  // `@marketplace` suffix (a valid CLI argument), isn't thrown off by a CLI
  // flag sitting between the verb and the plugin argument, and is scoped to
  // the same shell segment as the call it belongs to, so a plugin name
  // mentioned later in an unrelated segment is never mistaken for the one
  // this call actually touches.
  for (const call of calls) {
    const segmentEnd = segmentEndAfter(command, call.start);
    // Profiles named up through this call's own segment only, not the whole
    // command -- a profile named in a LATER segment (e.g. a second `claude
    // plugin` call further along naming a different profile) hasn't happened
    // yet as far as this call is concerned, and must not inflate the count
    // into "2+ named, already cross-profile-aware" and suppress the check.
    // An earlier `export CLAUDE_CONFIG_DIR=...;` still counts, correctly.
    const profiles = namedProfiles(command.slice(0, segmentEnd));
    if (profiles.size !== 1) continue; // none named yet, or already cross-profile-aware by this point
    const [profile] = profiles;

    const afterVerb = command.slice(call.end, segmentEnd);
    const pluginName = declaredNames.find((name) => pluginNamePattern(name).test(afterVerb));
    if (pluginName) {
      return {
        decision: 'ask',
        reason: `"${pluginName}" is in packages.yaml's global plugins list, installed into every Claude Code profile by chezmoi -- this command names only the "${profile}" profile. Every profile (see claude-tooling.md; uninstall-claude-plugin-everywhere already handles all of them), or just this one on purpose?`,
      };
    }
  }
  return undefined;
}

// Cheap, synchronous pre-check so register.ts can decide whether a Bash
// command is even plugin-shaped before paying for the chezmoiSourceRoot()
// subprocess spawn.
export function looksLikePluginCommand(command: string): boolean {
  return CLAUDE_PLUGIN_CMD.test(command);
}
