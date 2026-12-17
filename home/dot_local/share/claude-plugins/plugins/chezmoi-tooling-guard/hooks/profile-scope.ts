import type { EngineInterface } from 'claude-code';
import { escapeRe } from './env';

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
// The plugin argument is always shaped `<name>@<marketplace>`, found by that
// shape rather than by position -- so a flag before it
// (`install --scope user <plugin>`, the CLI's own `[options] <plugin>` usage
// order) is never mistaken for the plugin name.
const PLUGIN_TOKEN = /(?:^|\s)([\w.-]+)@[\w-]+/;
const NAMED_PROFILE = /\.claude-([a-zA-Z0-9][\w-]*)\b/g;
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

// Scopes the global-plugin check to the actual `plugins:` list under
// `claude_code:`, not the whole file -- packages.yaml declares other
// `name@value`-shaped lists (skills, marketplaces) that must never count as
// "installed everywhere" just because they share that shape.
function pluginsBlock(packagesText: string): string {
  const lines = packagesText.split('\n');
  const keyIndex = lines.findIndex((line) => /^(\s*)plugins:\s*(#.*)?$/.test(line));
  if (keyIndex === -1) return '';
  const indentLen = /^(\s*)/.exec(lines[keyIndex])![1].length;
  const block: string[] = [];
  for (let i = keyIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') {
      block.push(line);
      continue;
    }
    if (line.length - line.trimStart().length < indentLen) break;
    block.push(line);
  }
  return block.join('\n');
}

export async function checkProfileScope($: EngineInterface, command: string, sourceRoot: string | undefined): Promise<ScopeVerdict | undefined> {
  const match = CLAUDE_PLUGIN_CMD.exec(command);
  if (!match) return undefined;
  const [, verb] = match;
  if (!STATE_CHANGING_VERBS.has(verb)) return undefined;
  if (PROFILE_LOOP.test(command)) return undefined;

  const afterVerb = command.slice(match.index + match[0].length);
  const pluginMatch = PLUGIN_TOKEN.exec(afterVerb);
  if (!pluginMatch) return undefined;
  const [, pluginName] = pluginMatch;

  const profiles = namedProfiles(command);
  if (profiles.size !== 1) return undefined; // none named (ambient profile) or 2+ (already cross-profile-aware)
  const [profile] = profiles;

  if (!sourceRoot) return undefined; // can't check packages.yaml for ground truth -- fail quiet, not noisy
  const packagesText = await $.fs.read(`${sourceRoot}/.chezmoidata/packages.yaml`).catch(() => undefined);
  if (packagesText === undefined) return undefined;

  const declaredGlobally = new RegExp(`['"]${escapeRe(pluginName)}@[\\w-]+['"]`).test(pluginsBlock(packagesText));
  if (!declaredGlobally) return undefined;

  return {
    decision: 'ask',
    reason: `"${pluginName}" is in packages.yaml's global plugins list, installed into every Claude Code profile by chezmoi -- this command names only the "${profile}" profile. Every profile (see claude-tooling.md; uninstall-claude-plugin-everywhere already handles all of them), or just this one on purpose?`,
  };
}

// Cheap, synchronous pre-check so register.ts can decide whether a Bash
// command is even plugin-shaped before paying for the chezmoiSourceRoot()
// subprocess spawn.
export function looksLikePluginCommand(command: string): boolean {
  return CLAUDE_PLUGIN_CMD.test(command);
}
