## 1. Add new prompted values

- [ ] 1.1 `home/.chezmoi.toml.tmpl` — add `work_org_display_name` and `work_vpn_portal` prompts to
  the `if has "work" $tags` block, and to the `[data]` output block; fix `azure_devops_org`'s
  example text away from the literal employer name

## 2. Update consuming templates and scripts

- [ ] 2.1 `home/.chezmoiscripts/run_once_after_darwin-82-setup-global-protect.sh.tmpl` — replace
  the hardcoded portal hostname with `{{ .work_vpn_portal }}` and the employer name with
  `{{ .work_org_display_name }}`
- [ ] 2.2 `home/private_dot_zsh_secrets.tmpl` — replace literal `(Contoso)` KeePassXC label suffixes
  with a templated equivalent built from `.work_org_display_name`
- [ ] 2.3 `home/.chezmoiscripts/darwin-47-setup-azure-auth.sh.tmpl`,
  `home/private_dot_npmrc.tmpl`, `home/private_dot_m2/private_settings.xml.tmpl`,
  `home/private_dot_nuget/NuGet/private_NuGet.Config.tmpl`,
  `home/private_dot_config/private_pip/private_pip.conf.tmpl` — grep each file to confirm its
  current literal, then apply the same `(Contoso)` KeePassXC-label substitution pattern

## 3. Update non-templated files

- [ ] 3.1 `home/dot_claude/skills/ado-build-inspect/SKILL.md` — replace fallback defaults
  `ORG=Contoso-Org` / `PROJECT=ContosoProject` with neutral placeholders (this file is plain Markdown,
  not a chezmoi template, so no templating is needed)
- [ ] 3.2 `home/.chezmoidata/packages.yaml` — remove the Contoso-Org/ContosoProject marketplace entry
  and its associated comments rather than templating around it

## 4. Update test fixtures

- [ ] 4.1 `tests/test_memory_workflow.py` — rename the `Acme.Sample_API` fixture to a
  structurally equivalent neutral name and update the derived-key assertion to match
- [ ] 4.2 `home/dot_claude/skills/setup-memory-workflow/scripts/lib-runtime.sh` — swap the
  comment-only example name
- [ ] 4.3 `home/dot_local/share/claude-plugins/plugins/chezmoi-tooling-guard/hooks/register.test.ts`
  — swap the fixture plugin name that embeds the old project name for a neutral equivalent

## 5. Update capability specs

- [ ] 5.1 `openspec/specs/secret-management/spec.md` — generalize the "Azure DevOps Multi-Account
  Authentication" requirement's example KeePassXC entry name away from the literal
  "Azure DevOps (Contoso)" (see this change's `specs/secret-management/spec.md` delta)
- [ ] 5.2 `openspec/specs/global-protect-vpn/spec.md` — generalize the "Portal Page Opening" and
  "Post-Installation Instructions" requirements away from the literal `{work_vpn_portal}`/"Contoso"
  (see this change's `specs/global-protect-vpn/spec.md` delta)

## 6. Archived docs (deliberate exception to "don't touch archive history")

- [ ] 6.1 Apply the same plain-text substitution (Contoso → neutral, ContosoProject/Acme.* →
  neutral project name) across the 20 files under `openspec/changes/archive/**` that mention these
  strings, using the same neutral replacement choice as the forward fix for consistency

## 7. Verify

- [ ] 7.1 `rg -i 'Contoso|ContosoProject' $(git ls-files)` returns zero hits
- [ ] 7.2 Render-check every touched `.tmpl` file via `tests/run-template`, with both `work`-tagged
  and non-`work`-tagged sample data
- [ ] 7.3 `pytest tests/test_memory_workflow.py` passes with the renamed fixture
- [ ] 7.4 The TS test suite covering `register.test.ts` passes with the renamed fixture
- [ ] 7.5 `openspec validate scrub-employer-identifiers --strict` passes

## 8. Commit

- [ ] 8.1 Single local commit for the forward-fix (push requires separate confirmation per this
  repo's git workflow)
