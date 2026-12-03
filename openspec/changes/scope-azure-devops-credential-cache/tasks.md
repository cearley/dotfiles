# Tasks

## 1. Template Changes

- [x] 1.1 In `home/dot_gitconfig.tmpl`, add `helper = ` (reset) and `helper = cache --timeout=2592000` inside the existing `[credential "https://dev.azure.com"]` section, and verify the rendered output (`tests/run-template home/dot_gitconfig.tmpl`) shows the two new `helper` lines in that section only
- [x] 1.2 In the same file, add the identical two-line override inside the existing `[credential "https://{{ .azure_devops_org }}.visualstudio.com"]` section, and verify via the same `tests/run-template` render
- [x] 1.3 In `home/dot_gitconfig-azure-personal.tmpl`, add the identical two-line override inside its `[credential "https://dev.azure.com"]` and `[credential "https://{{ .azure_devops_org_personal }}.visualstudio.com"]` sections, and verify via `tests/run-template home/dot_gitconfig-azure-personal.tmpl` (renders empty on this machine since `azure_devops_org_personal` isn't configured here; verified the added lines separately via an inline-forced render instead)
- [x] 1.4 Diff the full rendered output of both templates before/after (via `tests/run-template`) and confirm the global `[credential] helper = osxkeychain` default and the `https://github.com` / `https://gist.github.com` sections are byte-for-byte unchanged

## 2. Rollout and Verification

- [x] 2.1 Run `chezmoi apply` on this machine and confirm the darwin-47/darwin-48 onchange scripts either skip (PAT unchanged) or re-run cleanly without error
- [x] 2.2 From a terminal bound to the Window Server session (e.g. iTerm2), run `git fetch` against an Azure DevOps repo and confirm it succeeds, prompting at most once
- [x] 2.3 From a Herdr-spawned terminal on the same machine, run `git fetch` against the same repo and confirm it succeeds without any `-25308` / Keychain interaction error
- [x] 2.4 Confirm the credential is shared across terminals on the same machine within the cache window (fetch from a second, freshly opened terminal without being re-prompted)
- [ ] 2.5 Repeat 2.1-2.4 on the MacBook Pro, since the cache daemon and its 30-day window are per-machine, not shared — blocked until this change is pushed and `chezmoi update` is run there

## Workflow follow-up

- Archive this change once rollout verification (section 2) passes on all machines where Azure DevOps authentication is configured.
- Verify the archived `secret-management` spec reflects the cache-based scenarios after archive.
