## Context

A secrets/PII sweep found hardcoded employer/client identifiers ("Contoso", "Contoso-Org",
"ContosoProject", "ContosoProject", "Acme.*") and a VPN portal hostname (`{work_vpn_portal}`) as
plain string literals across roughly a dozen tracked files: chezmoi templates, a setup script, a
plain-Markdown skill doc, a data file, two test fixtures, and two capability specs. None of these
are secret values in the sense this repo's two-tier model already covers (KeePassXC for secrets
used outside chezmoi-rendered files, SOPS+age for secrets that exist solely to render
chezmoi-managed files) — they're a display name and a hostname that happen to identify a specific
employer, which is a different problem: PII/identifier hygiene, not secret-value protection.

## Goals / Non-Goals

**Goals:**
- Replace every literal employer/project/hostname reference in tracked files with either a
  chezmoi-prompted value (for templates) or a neutral placeholder (for non-templated files).
- Keep the change mechanical and low-risk: no behavior change for any existing machine once its
  local `chezmoi.toml` is populated with the new prompted values.

**Non-Goals:**
- Rewriting git history or commit author/committer metadata — tracked as a separate, explicitly
  gated destructive phase outside OpenSpec.
- Flipping repo visibility — tracked as a separate, explicitly gated final phase outside OpenSpec.
- Introducing a new secret-backend abstraction or `manager` field — this reuses the existing
  flat-value prompt pattern, nothing more.

## Decisions

**1. Reuse the existing `promptStringOnce` / `has "work" $tags` pattern, not a new mechanism.**
`home/.chezmoi.toml.tmpl` already prompts `azure_devops_org` inside the `if has "work" $tags`
block and renders it only into the local, untracked `~/.config/chezmoi/chezmoi.toml`. Adding
`work_org_display_name` and `work_vpn_portal` to the same block is the smallest change that gets
these two strings out of tracked files, and it matches the convention a future reader of this
template will already recognize.

**2. `packages.yaml` and `.chezmoidata/config.yaml` cannot hold these values safely.**
Both are plain YAML data files that chezmoi does not render as templates (no `.tmpl` extension),
so anything written to them is committed verbatim — there's no `{{ if }}`/prompt mechanism
available inside a non-templated data file. That's why the fix path for every data-file-adjacent
reference is either "move the value into a prompted template variable" (for the VPN script and
secret-label templates) or "delete the entry" (for `packages.yaml`'s Contoso-Org/ContosoProject
marketplace entry, which was already scoped only by the `ai` tag rather than `work`, a latent
scoping bug not worth reproducing behind a new templated workaround).

**3. The `SKILL.md` fallback default is a neutral placeholder, not a template.**
`home/dot_claude/skills/ado-build-inspect/SKILL.md` is plain Markdown, which chezmoi does not
render. Its `ORG=Contoso-Org` / `PROJECT=ContosoProject` strings are fallback defaults that only fire
when the script can't parse an Azure DevOps remote from `git remote get-url origin` — a neutral
placeholder (e.g. `ORG=Contoso`) preserves that fallback behavior without introducing templating
machinery into a file that otherwise has none.

**4. Archived OpenSpec docs are scrubbed as a deliberate, explicit exception.**
The sibling change `rename-keepassxc-entries-to-secret-entries` established a repo convention of
not touching `openspec/changes/archive/**`, treating it as an immutable historical record. This
change deviates from that convention for the 20 archived files that mention these strings,
because the PII-removal motivation here outweighs archive immutability — it's called out
explicitly in `proposal.md`'s "What Changes" section rather than silently overridden.

**5. Spec deltas describe the templated pattern generically, not with a new literal example.**
Both `secret-management` and `global-protect-vpn` currently name "Contoso" directly inside
scenario text. Rather than substituting in a different (still-literal) example employer name, the
delta specs describe the KeePassXC entry name and portal hostname as templated via
`{{ .work_org_display_name }}` / `{{ .work_vpn_portal }}`, so the spec text itself never
reintroduces a literal third-party name.

## Risks / Trade-offs

- [Risk] `--replace-text`-style plain substitution in the archived docs could coincidentally match
  unrelated content. Mitigation: these are prose Markdown files, not binary/hash content, so a
  direct string substitution reviewed as a diff is low-risk; this is a working-tree edit, not a
  history rewrite, so it's trivially revertable via `git revert` if something looks wrong.
- [Trade-off] Dropping the `packages.yaml` marketplace entry removes a real feature for whichever
  machine currently has the `ai` tag set. Accepted: the user can re-add it locally/uncommitted on
  that machine if still wanted; reproducing it behind a new templated value would be
  disproportionate for a single marketplace entry.

## Migration Plan

1. Add the two new prompted values to `home/.chezmoi.toml.tmpl`.
2. Update the consuming templates/scripts to interpolate them instead of the literal strings.
3. Replace the non-templated `SKILL.md` defaults and remove the `packages.yaml` entry.
4. Rename the two affected test fixtures.
5. Update the two capability spec deltas.
6. Scrub the 20 archived OpenSpec docs.
7. Verify via `rg`, `tests/run-template`, `pytest`, and the TS test suite; commit locally.
8. Rollback: plain `git revert` — no data migration, no external state, no secret values touched.
