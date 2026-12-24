## Why

A secrets/PII sweep of this repo found hardcoded employer/client identifiers ("Contoso",
"Contoso-Org", "ContosoProject", "ContosoProject", "Acme.*", and the VPN portal hostname
`{work_vpn_portal}`) baked as plain string literals into tracked templates, scripts, docs, and test
fixtures. The repo's two-tier secret model already externalizes real secret *values* to KeePassXC
or SOPS+age — but these strings are not secrets, they're an employer display name and a hostname,
so they slipped through as ordinary template literals instead of being routed through that model.
That's a problem regardless of the repo's current visibility: a private dotfiles repo shouldn't
carry a third party's name and internal hostname as unconditional, committed plaintext, and it
becomes a harder blocker the moment the repo's visibility is reconsidered.

## What Changes

- Add two new chezmoi-prompted values, `work_org_display_name` and `work_vpn_portal`, to the
  existing `if has "work" $tags` block in `home/.chezmoi.toml.tmpl` (the same pattern already used
  for `azure_devops_org`). Both render only into the local, untracked
  `~/.config/chezmoi/chezmoi.toml` and are never committed.
- Update every template, script, and doc that currently hardcodes "Contoso"/"ContosoProject"/the portal
  hostname to interpolate these two values (or a neutral placeholder, for the one plain-Markdown
  skill file) instead of the literal string. Roughly 9 files across
  `home/.chezmoiscripts/`, `home/private_dot_*`, `home/dot_claude/skills/`, `home/.chezmoidata/packages.yaml`,
  and two test fixtures (`tests/test_memory_workflow.py`, a chezmoi-tooling-guard `register.test.ts`
  fixture).
- Fix `azure_devops_org`'s existing prompt description, which currently uses "Contoso-Org" as its
  example text, to a neutral example.
- As a deliberate, explicitly-justified exception to this repo's usual "don't touch archived
  history" convention (see the sibling change `rename-keepassxc-entries-to-secret-entries`'s
  non-goals), scrub the same strings from 20 files under `openspec/changes/archive/**`, since the
  PII-removal motivation outweighs the archive-immutability convention here.

## Capabilities

### Modified Capabilities
- `secret-management`: the "Azure DevOps Multi-Account Authentication" requirement's example
  KeePassXC entry name currently names the work account's entry literally as
  "Azure DevOps (Contoso)" in several scenarios; this is generalized to describe the templated
  `Azure DevOps ({{ .work_org_display_name }})` pattern instead, with no behavioral change.
- `global-protect-vpn`: the "Portal Page Opening" and "Post-Installation Instructions"
  requirements currently name the literal portal hostname `{work_vpn_portal}` and the employer name
  "Contoso"; these are generalized to describe the templated `{{ .work_vpn_portal }}` /
  `{{ .work_org_display_name }}` pattern instead, with no behavioral change.

## Impact

- `home/.chezmoi.toml.tmpl` — add `work_org_display_name` and `work_vpn_portal` prompts; fix
  `azure_devops_org`'s example text.
- `home/.chezmoiscripts/run_once_after_darwin-82-setup-global-protect.sh.tmpl` — replace the
  hardcoded portal hostname and employer name with the two new templated values.
- `home/private_dot_zsh_secrets.tmpl` — replace literal `(Contoso)` KeePassXC label suffixes with a
  templated equivalent.
- `home/.chezmoiscripts/darwin-47-setup-azure-auth.sh.tmpl`, `home/private_dot_npmrc.tmpl`,
  `home/private_dot_m2/private_settings.xml.tmpl`,
  `home/private_dot_nuget/NuGet/private_NuGet.Config.tmpl`,
  `home/private_dot_config/private_pip/private_pip.conf.tmpl` — same `(Contoso)` KeePassXC-label
  substitution pattern, each verified against its current literal before editing.
- `home/dot_claude/skills/ado-build-inspect/SKILL.md` — this is plain Markdown, not a chezmoi
  template, so its fallback defaults (`ORG=Contoso-Org`, `PROJECT=ContosoProject`) are replaced with
  neutral placeholders directly rather than templated.
- `home/.chezmoidata/packages.yaml` — remove the Contoso-Org/ContosoProject marketplace entry and its
  two comments, rather than reproducing it behind a templated workaround.
- `tests/test_memory_workflow.py` — rename the `Acme.Sample_API` fixture to a
  structurally equivalent neutral name, updating the derived-key assertion to match.
- `home/dot_claude/skills/setup-memory-workflow/scripts/lib-runtime.sh` — comment-only example-name
  swap.
- `home/dot_local/share/claude-plugins/plugins/chezmoi-tooling-guard/hooks/register.test.ts` —
  swap a fixture plugin name that embeds the old project name for a neutral equivalent.
- `openspec/specs/secret-management/spec.md`, `openspec/specs/global-protect-vpn/spec.md` — spec
  deltas in this change (see `specs/`).
- 20 files under `openspec/changes/archive/**` — plain-text substitution of the same strings,
  consistent with whatever neutral replacement choice is used in the forward fix.

## Non-goals

- Not rewriting git history to remove these strings from past commits, and not rewriting commit
  author/committer email metadata (`{the old work email alias}`). That is a separate, explicitly-gated,
  destructive phase of the same overall remediation plan, tracked outside OpenSpec because it
  involves `git filter-repo` and a force-push rather than a reviewable capability-spec change.
- Not flipping the repo's visibility. That is likewise a separate, explicitly-gated final phase of
  the broader plan, contingent on the history rewrite above being complete and verified.
- Not adding a dispatch mechanism for multiple secret-storage backends; this change only
  generalizes two literal strings, following the same `promptStringOnce` pattern already
  established for `azure_devops_org`.
