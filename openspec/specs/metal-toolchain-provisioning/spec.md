# Metal Toolchain Provisioning Specification

## Purpose

Ensures Apple's Metal compiler (the Xcode `MetalToolchain` component) is present
before a Homebrew build that depends on it runs, so Metal-dependent formulae
don't fail with an opaque `xcrun metal` error on a fresh machine.

## Requirements

### Requirement: Metal Toolchain Check Gated by Formula Presence
The Metal toolchain check script SHALL only execute when a formula from a short, explicit list of Metal-dependent formula names (initially: `jundot/omlx/omlx`) is present in the `brews` resolved for the machine's active tag set, via the same `package-layer-items` partial used by `install-packages`. The script SHALL NOT gate on a tag name as a proxy for this.

#### Scenario: Metal-dependent formula present
- **WHEN** `jundot/omlx/omlx` (or any other name in the script's Metal-dependent formula list) appears in the `brews` resolved for the machine's active tag set
- **THEN** the script SHALL perform the Metal toolchain check described below

#### Scenario: Metal-dependent formula absent
- **WHEN** none of the script's Metal-dependent formula names appear in the `brews` resolved for the machine's active tag set
- **THEN** the script SHALL exit immediately without checking for or installing the Metal toolchain

#### Scenario: Formula removed from packages.yaml while its tag stays active
- **WHEN** a tag category that previously declared a Metal-dependent formula no longer does, but the tag itself remains active
- **THEN** the script SHALL exit immediately without checking for or installing the Metal toolchain, since presence is resolved from `brews`, not from the tag

#### Scenario: Formula declared under a different tag
- **WHEN** a Metal-dependent formula is declared under a tag category other than `ai`
- **THEN** the script SHALL still detect it and perform the Metal toolchain check, since the gate resolves `brews` across all active categories rather than checking for the `ai` tag specifically

### Requirement: Metal Compiler Availability Check
The script SHALL detect whether the Metal compiler is usable by running `xcrun metal --version`.

#### Scenario: Metal compiler already usable
- **WHEN** `xcrun metal --version` exits successfully
- **THEN** the script SHALL print a skip message and exit 0 without attempting any download or cache-clearing step

#### Scenario: Metal compiler check fails
- **WHEN** `xcrun metal --version` exits non-zero
- **THEN** the script SHALL proceed to the stale-cache recovery step before concluding the component is actually missing

### Requirement: Stale xcrun Lookup Cache Recovery
Before concluding the Metal toolchain is missing, the script SHALL clear the `xcrun` lookup cache and recheck, since a stale cache produces the same failure as a genuinely missing component.

#### Scenario: Cache was stale
- **WHEN** the initial `xcrun metal --version` check fails
- **THEN** the script SHALL remove `"${TMPDIR:-/tmp}/xcrun_db"` if it exists
- **AND** SHALL re-run `xcrun metal --version`
- **AND** if the recheck succeeds, SHALL print a success message and exit 0 without downloading anything

#### Scenario: Cache was not the cause
- **WHEN** `xcrun metal --version` still fails after clearing the cache
- **THEN** the script SHALL proceed to the confirmation-gated download step

### Requirement: Confirmation Before Downloading the Metal Toolchain
Because the `MetalToolchain` component is a large download and requires full Xcode.app rather than just Command Line Tools, the script SHALL ask for confirmation before running `xcodebuild -downloadComponent MetalToolchain`, following the same TTY-gated confirmation pattern used elsewhere in this repo's install scripts.

#### Scenario: Interactive session, user confirms
- **WHEN** stdin is a TTY and the Metal compiler is still unavailable after cache recovery
- **THEN** the script SHALL prompt the user to confirm downloading the Metal toolchain
- **AND** if the user confirms, SHALL run `xcodebuild -downloadComponent MetalToolchain`

#### Scenario: Interactive session, user declines
- **WHEN** stdin is a TTY and the user declines the prompt
- **THEN** the script SHALL print a skip message
- **AND** SHALL exit 0 without attempting the download

#### Scenario: Non-interactive session
- **WHEN** stdin is not a TTY (e.g. CI)
- **THEN** the script SHALL treat the prompt as declined, print a skip message, and exit 0 without attempting the download

### Requirement: xcodebuild Availability Check
Downloading the Metal toolchain requires `xcodebuild` from full Xcode.app. The script SHALL check for it before attempting the download.

#### Scenario: xcodebuild not present
- **WHEN** `xcodebuild` is not available (only Command Line Tools are installed, not full Xcode.app)
- **THEN** the script SHALL print a message explaining that full Xcode.app is required for `MetalToolchain`
- **AND** SHALL exit 0 without attempting the download, so `chezmoi apply` continues

### Requirement: Download Failure Handling
The script SHALL follow this repo's existing non-fatal-failure convention for optional heavy installs: a failed `xcodebuild -downloadComponent MetalToolchain` SHALL NOT block the rest of `chezmoi apply`.

#### Scenario: Download fails
- **WHEN** `xcodebuild -downloadComponent MetalToolchain` exits non-zero
- **THEN** the script SHALL print a warning via `print_message "warning"`
- **AND** SHALL exit 0 so remaining scripts (including `install-packages`, which installs the Metal-dependent formula) still run
- **AND** the Metal-dependent formula's build SHALL be left to fail on its own and report its own error, rather than the toolchain script masking that failure

#### Scenario: Download succeeds
- **WHEN** `xcodebuild -downloadComponent MetalToolchain` exits 0
- **THEN** the script SHALL print a success message confirming the Metal toolchain is now available
