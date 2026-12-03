# Design

## Context

See `proposal.md` - Why. Git's credential subsystem matches helper configuration per-host via `[credential "<url>"]` sections; the most specific matching section's `helper` entries are tried in order, and sections for different hosts never interact. The existing `dev.azure.com` / `*.visualstudio.com` sections currently set only `username` and fall through to the global `[credential] helper = osxkeychain` default. The existing `darwin-47`/`darwin-48` onchange scripts already call `git credential approve` against these hosts whenever the KeePassXC PAT changes, which works against whatever helper is configured for the matching host - this design does not change that call.

## Goals / Non-Goals

**Goals:**
- Azure DevOps git credential retrieval must succeed from any terminal/session type (iTerm2, SSH, Herdr), not just ones bound to the Window Server/Aqua session.
- Avoid writing the PAT to disk in plaintext.
- Leave every other credential path (global default, GitHub, gist) untouched.

**Non-Goals:**
- Fixing Herdr's own terminal-spawning behavior - out of scope, external tool.
- Guaranteeing the credential survives indefinitely across reboots - accepted as an infrequent re-auth.
- Changing Azure CLI (`AZURE_DEVOPS_EXT_PAT`), ACR, or Artifacts authentication - those don't go through git's credential helper and are unaffected.

## Decisions

**Use `git-credential-cache --timeout=2592000` (30 days), scoped to the two Azure DevOps credential sections only.**

Alternatives considered:
- **Keep `osxkeychain`**: rejected - it's the status quo that fails with `errSecInteractionNotAllowed` (`-25308`) from any session not bound to the Window Server, which is the problem being solved.
- **`store` (plaintext `~/.git-credentials`)**: rejected - persists a full-access PAT to disk indefinitely in plaintext (file-permission-protected, but unencrypted at rest), a materially worse exposure than an in-memory daemon with a bounded timeout.
- **`cache` with the default 900-second timeout**: rejected - this is the exact configuration a prior Basic Memory note documents as having caused repeated password prompts for GitHub before that capability added pre-population; 30 days, paired with the existing pre-population script, avoids recreating that failure mode for day-to-day use while a shorter default would reintroduce frequent prompts.
- **Global default change (`[credential] helper`) instead of per-host override**: rejected - would also move GitHub's already-working `gh auth git-credential` path (itself layered over OS keyring, likely with the same Window-Server dependency) and risk reintroducing the historical GitHub prompt problem; scoping to the two Azure DevOps sections keeps the blast radius to exactly the capability being changed.

## Risks / Trade-offs

- **[Risk] A full-access PAT sits decrypted in the `git-credential-cache--daemon` process's memory for up to 30 days, readable by any process with sufficient privilege (e.g. root, or another process running as the same user with debugging rights) to inspect that daemon's memory.** → Mitigation: this is a narrower exposure window than Keychain's "Always Allow" grant (which is effectively permanent until revoked) traded for session-independence; no mitigation beyond the chosen timeout is planned, since inspecting another user process's memory already requires elevated local access.
- **[Risk] The daemon process dies on reboot, silently dropping the cached credential before the 30-day timeout elapses.** → Mitigation: accepted as-is; the next PAT rotation in KeePassXC repopulates it automatically via the existing onchange script, and absent that, the next git operation simply prompts once, same UX as today.
- **[Risk] Azure DevOps credential rotation is the primary repopulation path, and it's triggered only when the chezmoi-rendered script's hash changes (i.e., the PAT value itself changes), not on any schedule.** → Mitigation: not addressed by this change; pre-existing behavior, unchanged.

## Migration Plan

1. Edit `home/dot_gitconfig.tmpl`: add `helper = ` (reset) and `helper = cache --timeout=2592000` inside the existing `[credential "https://dev.azure.com"]` and `[credential "https://{{ .azure_devops_org }}.visualstudio.com"]` sections.
2. Edit `home/dot_gitconfig-azure-personal.tmpl`: same two-line addition inside its `[credential "https://dev.azure.com"]` and `[credential "https://{{ .azure_devops_org_personal }}.visualstudio.com"]` sections.
3. Validate both templates with `tests/run-template` (per this repo's convention - mock KeePassXC, checks rendering only).
4. Run `tests/lint-shell` is not applicable (no shell files changed); run the repo's standard template/format checks if any apply to `.tmpl` gitconfig files.
5. Apply via `chezmoi apply` on each affected machine; verify with `git fetch` in a Herdr-spawned terminal against an Azure DevOps repo, confirming no `-25308` and no repeated prompt within the same cache window.
6. Rollback: revert the two-line addition in both templates; no state migration needed since the cache daemon holds no persistent data to clean up (it simply stops being populated and reverts to `osxkeychain` on next `chezmoi apply`).
