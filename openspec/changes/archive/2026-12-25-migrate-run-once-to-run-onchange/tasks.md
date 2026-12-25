## 1. Verify already-converted scripts (no changes expected)

- [x] 1.1 Confirm `run_onchange_after_darwin-35-install-nvm.sh.tmpl` carries a `time-bucket` trigger comment (already present: 30 days)
- [x] 1.2 Confirm `run_onchange_before_darwin-10-install-rust.sh.tmpl` carries a `time-bucket` trigger comment (already present: 30 days)
- [x] 1.3 Confirm `run_onchange_before_darwin-20-install-sdkman.sh.tmpl` carries a `time-bucket` trigger comment (already present: 30 days)
- [x] 1.4 Confirm `run_onchange_before_darwin-21-install-uv.sh.tmpl` carries a `time-bucket` trigger comment (already present: 30 days)

## 2. Convert `83-login-atuin` to run_onchange_ (7-day cadence)

- [x] 2.1 `git mv home/.chezmoiscripts/run_once_after_darwin-83-login-atuin.sh.tmpl home/.chezmoiscripts/run_onchange_after_darwin-83-login-atuin.sh.tmpl`
- [x] 2.2 Add trigger comment near the top: `# rerun trigger (7d): {{ includeTemplate "time-bucket" (dict "days" 7) }}`
- [x] 2.3 Verify with `tests/run-template home/.chezmoiscripts/run_onchange_after_darwin-83-login-atuin.sh.tmpl` and `bash -n` on the rendered output

## 3. Convert `85-configure-system-defaults` to run_onchange_ (90-day cadence)

- [x] 3.1 `git mv home/.chezmoiscripts/run_once_after_darwin-85-configure-system-defaults.sh.tmpl home/.chezmoiscripts/run_onchange_after_darwin-85-configure-system-defaults.sh.tmpl`
- [x] 3.2 Add trigger comment near the top: `# rerun trigger (90d): {{ includeTemplate "time-bucket" (dict "days" 90) }}`
- [x] 3.3 Verify with `tests/run-template home/.chezmoiscripts/run_onchange_after_darwin-85-configure-system-defaults.sh.tmpl` and `bash -n` on the rendered output

## 4. Document rationale on scripts staying run_once_

- [x] 4.1 Not needed: the script became `run_onchange_after_darwin-36-1-install-claude-code.sh.tmpl` separately
- [x] 4.2 Add a one-line rationale comment to `run_once_after_darwin-80-setup-microsoft-defender.sh.tmpl` (interactive one-shot installer, presence doesn't spontaneously drift)
- [x] 4.3 Add a one-line rationale comment to `run_once_after_darwin-82-setup-global-protect.sh.tmpl` (interactive one-shot installer, presence doesn't spontaneously drift)
- [x] 4.4 Add a one-line rationale comment to `run_once_before_darwin-05-install-rosetta.sh.tmpl` (OS-level one-shot install, does not go stale)

## 5. Spec sync and validation

- [x] 5.1 Run `openspec validate migrate-run-once-to-run-onchange --strict` and fix any issues
- [x] 5.2 After apply, sync the `script-execution` delta spec into `openspec/specs/script-execution/spec.md` (`openspec archive migrate-run-once-to-run-onchange --yes` or `/opsx:sync` + `/opsx:archive`)
- [x] 5.3 Replaced by rendering, lint and `tests/test-setup-scripts.sh`; no apply was run. Script 83 also needed a working login check, and no longer stops the apply on failure
- [x] 5.4 Add the `run_once_` reason to `run_once_after_darwin-86-setup-remote-login.sh.tmpl`, added after this change was written
