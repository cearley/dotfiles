# Proposal

## Why

`git-credential-osxkeychain` can only grant its one-time "Always Allow" trust for a Keychain item through a dialog drawn in the macOS Window Server/Aqua session. Terminal sessions that aren't bound to that session — confirmed here for the Herdr app's terminals (`security show-keychain-info` fails identically there), and true for plain SSH — can never receive that dialog. Keychain access then fails outright with `errSecInteractionNotAllowed` (`-25308`), and git falls back to prompting for the PAT on every single operation against Azure DevOps from those terminals, with no way to fix it short of using a different terminal.

## What Changes

- In `home/dot_gitconfig.tmpl` and `home/dot_gitconfig-azure-personal.tmpl`, override the credential helper for the Azure DevOps host sections (`https://dev.azure.com` and `https://{{ .azure_devops_org }}.visualstudio.com` / `...-personal`) to `cache --timeout=2592000` (30 days), in place of falling through to the global `osxkeychain` default.
- `git-credential-cache` runs a background daemon over a Unix domain socket and never touches disk or Keychain Services, so it works identically regardless of which terminal/session spawned the git process.
- No change to the global `[credential] helper = osxkeychain` default, and no change to the existing `https://github.com` / `https://gist.github.com` sections, which already override to `!gh auth git-credential` and are unaffected (git credential config is matched per-host; these sections don't interact).
- No change to `run_onchange_after_darwin-47-setup-azure-auth.sh.tmpl` / `...-48-...-personal.sh.tmpl`: both already pre-populate the credential via `git credential approve`, which is generic to whatever helper is configured for the matching host, so pre-population into the cache daemon continues working unmodified whenever the KeePassXC PAT rotates.

## Capabilities

### Modified Capabilities
- `secret-management`: the "Git credential helper for work repositories" and "Git credential helper for personal repositories" scenarios (under "Azure DevOps Multi-Account Authentication") change from "credentials SHALL be retrieved from macOS Keychain" to "credentials SHALL be retrieved from a `git-credential-cache` daemon (in-memory, 30-day timeout)".

## Impact

- **Files**: `home/dot_gitconfig.tmpl`, `home/dot_gitconfig-azure-personal.tmpl`. No script changes.
- **Tags**: affects `work`-tagged machines (dev.azure.com work account) and `dev`-tagged machines with a personal Azure DevOps org configured; the existing tag/KeePassXC gating for *whether* Azure DevOps auth runs at all is unchanged — this only changes *where* the resulting credential is stored.
- **Security**: the PAT moves from Keychain (encrypted at rest, OS-arbitrated access) to an in-memory cache daemon (never written to disk, but held decrypted in process memory for up to 30 days, readable by any process running as the same user with sufficient privilege to inspect that daemon). No plaintext-on-disk exposure is introduced (`store` was considered and rejected for that reason).
- **Behavior change**: the cached credential expires after 30 days of being unused past a refresh, and is lost entirely if the `git-credential-cache--daemon` process dies (e.g. on reboot) before then. A new PAT rotation in KeePassXC repopulates it automatically; absent that, the next git operation after expiry/reboot prompts once, same as today.

## Non-Goals

- Not reverting the GitHub/gist credential helper back from `gh auth git-credential` — unrelated, separate config sections, untouched.
- Not adopting `store` (plaintext `~/.git-credentials`) — rejected due to at-rest plaintext exposure of a full-access PAT.
- Not fixing the underlying limitation in how Herdr (or SSH) spawns terminal sessions without a Window Server session — that's an external tool's behavior, out of scope here.
- Not adding a mechanism to automatically repopulate the cache after a reboot before the next PAT rotation — accepted as an infrequent, low-cost manual re-auth.
