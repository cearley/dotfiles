# Brew Install Args Specification

## Purpose

Allows any Homebrew formula declared in `packages.yaml` to request Homebrew
Bundle `args:` (build-time install flags such as `--with-custom-kernel`)
without turning `brews` list entries into anything other than plain strings.

## Requirements

### Requirement: brew_args Schema in packages.yaml
The `brew_args` key SHALL be an optional YAML mapping at the category level (e.g. `packages.darwin.ai.brew_args`), scoped to formulae only (not casks, taps, or mas). Each key SHALL be a formula name exactly as it appears in a `brews` list (including any `owner/tap/` qualification), and each value SHALL be a list of strings, each a Homebrew Bundle arg with no leading dashes.

#### Scenario: Valid brew_args declaration
- **WHEN** `brew_args` is declared in a category
- **THEN** it SHALL be a YAML mapping (not a list or scalar)
- **AND** each value SHALL be a YAML list of strings
- **AND** each string SHALL NOT include a leading `-` or `--`

#### Scenario: brew_args coexists with other category keys
- **WHEN** a category declares `brew_args` alongside `brews`, `casks`, `taps`, or `brew_env`
- **THEN** the `brews`, `casks`, and `taps` lists SHALL remain plain-string lists
- **AND** no `brews` entry SHALL be changed to a mapping to carry its own args

#### Scenario: brew_args key names a formula not present in any brews list
- **WHEN** `brew_args` contains a key that does not match any entry across the active categories' `brews` lists
- **THEN** that entry SHALL have no effect — no `brew` line exists for it to attach to
- **AND** no other formula's rendering SHALL be affected

### Requirement: brew_args Collection in Install Script
The `install-packages` template SHALL collect `brew_args` maps from all active categories via the `package-layer-items` partial, using the same category-iteration logic already applied to `brew_env`.

#### Scenario: Collection uses the shared partial
- **WHEN** the template resolves `brew_args` for the active tag set
- **THEN** it SHALL call the `package-layer-items` partial with `key` `brew_args`
- **AND** SHALL NOT inline its own category/tag eligibility loop for this key

#### Scenario: brew_args present in multiple active categories, same formula
- **WHEN** two or more active categories each declare `brew_args` for the same formula name
- **THEN** the value from the last active category in iteration order SHALL win for that formula
- **AND** values for other, non-conflicting formula names from either category SHALL still apply

#### Scenario: No brew_args anywhere
- **WHEN** no active category contains a `brew_args` key
- **THEN** the rendered Brewfile SHALL contain no `args:` annotations
- **AND** every `brew` line SHALL render exactly as it did before this feature existed

### Requirement: brew_args Rendering on the Brewfile brew Line
When the install script renders a `brew` line for a formula present in the collected `brew_args` map, it SHALL append `, args: [...]` to that line, listing each configured arg as a quoted string.

#### Scenario: Formula has args only
- **WHEN** a formula's name is a key in the collected `brew_args` map
- **AND** that formula's name is not in `packages.darwin.trusted`
- **THEN** the rendered line SHALL be `brew "<name>", args: [<quoted args>]`

#### Scenario: Formula has both trust and args
- **WHEN** a formula's name is a key in the collected `brew_args` map
- **AND** that formula's name also appears in `packages.darwin.trusted`
- **THEN** the rendered line SHALL be `brew "<name>", trusted: true, args: [<quoted args>]`

#### Scenario: Formula has neither
- **WHEN** a formula's name is not in the collected `brew_args` map
- **THEN** its rendered line SHALL be unaffected by this feature (trust annotation only, per the existing trust requirement, or no annotation at all)

#### Scenario: args list with multiple entries
- **WHEN** a formula's `brew_args` value contains more than one string
- **THEN** every string SHALL appear in the rendered `args:` list, in the order declared in `packages.yaml`

### Requirement: brew_args for omlx Custom Kernel Build
The `ai` category's `brew_args` SHALL declare `with-custom-kernel` for `jundot/omlx/omlx`, so the formula is built with its Metal-accelerated custom kernel.

#### Scenario: ai tag active
- **WHEN** the `ai` tag is active
- **AND** `packages.darwin.ai.brew_args` contains `jundot/omlx/omlx: ["with-custom-kernel"]`
- **THEN** the generated Brewfile SHALL render `brew "jundot/omlx/omlx", trusted: true, args: ["with-custom-kernel"]`
- **AND** `brew bundle install` SHALL invoke the equivalent of `brew install jundot/omlx/omlx --with-custom-kernel`

#### Scenario: Full Xcode app not selected
- **WHEN** `jundot/omlx/omlx` is declared for an Apple silicon Mac whose `xcode-select -p` is outside an `Xcode.app`
- **THEN** `install-packages` SHALL NOT install or upgrade it, count it as missing, or record a failure for it
- **AND** SHALL print a tip that says how to install and select Xcode to get it

#### Scenario: Xcode selected later
- **WHEN** the output of `xcode-select -p` has changed since the last apply
- **THEN** `ensure-metal-toolchain` and `install-packages` SHALL run again on the next apply
