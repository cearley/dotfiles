# Glossary

Terms that get reused across this repo's specs, scripts, and config in ways that
aren't obvious from the name alone. This file disambiguates; it doesn't replace
the canonical spec — follow the link for the full rules.

## profile
A named Claude Code config bundle: `~/.claude`, `~/.claude-personal`, `~/.claude-work`,
`~/.claude-bedrock`. Each has its own `CLAUDE_CONFIG_DIR`, `settings.json`, and
`.claude-settings.json` override. **Not** a macOS user account, and not a chezmoi
machine profile. Hooks and permission postures are allowed to diverge per profile
by design — that's not a bug to fix. Distinct from this repo's "environment"
(`claude_envs`, the `zsh-claude-env` plugin): a profile is the static config
bundle itself, while an environment is the active, switchable runtime binding
of one.
Canonical: `home/dot_claude/rules/claude-tooling.md.tmpl`

## trusted (packages.yaml)
The flat list at `packages.darwin.trusted` in `home/.chezmoidata/packages.yaml`.
Any tap, formula, or cask name in this list gets `, trusted: true` emitted in the
generated Brewfile. Membership is manual — adding a third-party tap/formula
elsewhere in `packages.yaml` does **not** automatically add it here.
Canonical: `openspec/specs/package-management/spec.md`

## script naming convention / execution order
Scripts in `home/.chezmoiscripts/` follow
`{frequency}_{timing}_{os}-{order}-{description}.sh.tmpl`:
- `frequency`: `run_once_` (runs once ever) or `run_onchange_` (reruns when the script's content hash changes)
- `timing`: `before` or `after` dotfile application
- `order`: a two-digit number, grouped in 10-point ranges (00-09 system foundation, 10-19 dev toolchains, 20-29 package management, 30-39 environment managers, 40-49 environment setup, 80-99 system configuration)
Canonical: `openspec/specs/script-execution/spec.md`

## two-tier secret model
"Tier" here means *which mechanism holds the secret*, not a priority or quality
ranking. KeePassXC is the default tier, for secrets used outside chezmoi-rendered
files. SOPS+age-encrypted repo files are the second tier, reserved for secrets
that exist solely to render chezmoi-managed files.
Canonical: `openspec/specs/secret-management/spec.md`, `openspec/specs/sops-age-encryption/spec.md`

## managed (file vs. key)
Two distinct senses, both load-bearing in `chezmoi-tooling-guard`. A **managed file**
is one `chezmoi managed` lists — it has a source under the chezmoi source tree and a
deployed copy; editing the deployed copy directly gets silently overwritten on the
next `chezmoi apply`. A **managed key** is narrower: one of the specific baseline keys
inside a profile's `settings.json` (`skillOverrides`, `hooks`, `enabledPlugins`,
`extraKnownMarketplaces`, `permissions`, `_chezmoiManaged`) that the profile's
`.claude-settings.json` controls — not every key in a managed settings.json file is a
managed key; runtime-only keys (e.g. a plugin's self-saved MCP tool cache) are not.
Conflating the two is exactly the bug class this plugin exists to prevent: a Write to
a managed file is always denied regardless of which keys change, but an Edit is only
denied when a managed *key* is touched.
Canonical: `home/dot_local/share/claude-plugins/plugins/chezmoi-tooling-guard/hooks/managed-path.ts`

## ask
Two unrelated mechanisms share this word. `permissions.ask` in a Claude Code
`settings.json` is harness-enforced: the engine itself prompts before running a
matching tool call, independent of any agent's judgment. The global Git Workflow
policy's "push requires confirmation" is a **behavioral convention** written for an
agent to follow — it has no harness enforcement of its own; `Bash(git push *)` in
`permissions.ask` is what actually makes it stick for Bash-invoked pushes, but a
non-Bash path to pushing (e.g. an MCP git tool) would bypass the harness mechanism
and rely on the agent reading and following the convention. Don't assume one implies
the other is configured.
Canonical: `home/dot_claude/rules/global-preferences.md.tmpl`, profile `.claude-settings.json` `permissions.ask` lists

## baseline
Two opposite-direction senses. A **settings baseline** (`claude-override-audit`'s
usage, and `chezmoi-tooling-guard`'s "managed baseline keys") is authoritative: the
profile's `.claude-settings.json` is the source of truth a live `settings.json` is
checked or guarded against drifting from. A **lint suppression baseline**
(`eslint-suppressions.json`, same idea as `tests/lint-shell-exclude.txt`) is the
opposite: a list of *known, currently-tolerated* violations, which should only ever
shrink — new code is never added to it. The first says "this is correct, don't
drift"; the second says "this is wrong, but pre-existing, don't let it grow."
Canonical: `openspec/specs/claude-override-audit/spec.md`, `home/dot_local/share/claude-plugins/plugins/chezmoi-tooling-guard/eslint-suppressions.json`

## chezmoi-expert (skill)
The Claude Code skill at `.claude/skills/chezmoi-expert/`. Despite the name, it is
**not** a general chezmoi reference — in this repo it covers only what's specific
to this repo's setup: resolving "has changed since chezmoi last wrote it?" drift,
`create_`/`modify_`/template-edit choices, and this repo's KeePassXC/SOPS+age
non-interactive quirks. Generic chezmoi command syntax, flags, and attribute-prefix
meanings are deliberately left to `chezmoi --help`, not restated here. Also
distinct from the separate `chezmoi` skill, which covers package/external-dependency
management — a chezmoi-expert question about package management is out of scope.
Canonical: `.claude/skills/chezmoi-expert/SKILL.md`
