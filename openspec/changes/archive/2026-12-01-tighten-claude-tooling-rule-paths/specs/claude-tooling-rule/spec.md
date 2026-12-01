# Spec Delta

## ADDED Requirements

### Requirement: Path Precision — No False-Positive Matches
Each location the "Path-Scoped Auto-Load Trigger" requirement names SHALL be represented in
the rule's `paths:` frontmatter as a literal, machine-resolved path — anchored on
`.chezmoi.homeDir` for profile-directory locations and `.chezmoi.sourceDir` for chezmoi
source-tree locations — rather than an unanchored wildcard such as `**/.claude*/...` or
`**/dot_claude/**`, so the rule never auto-loads for a location it does not intend to cover.

#### Scenario: Frontmatter paths are literal per-profile locations
- **WHEN** chezmoi renders `claude-tooling.md.tmpl` on a machine with one or more named
  profiles
- **THEN** the rendered `paths:` frontmatter SHALL contain one literal, wildcard-free path
  per profile-and-target combination, with no leading `**/` segment

#### Scenario: Unrelated project-local .claude directory does not match
- **WHEN** a tool call reads or edits a file under a project's own local `.claude/`
  directory that is not one of this machine's profile directories
- **THEN** the rule SHALL NOT be triggered by that call

#### Scenario: Source-tree locations stay exact
- **WHEN** chezmoi renders the frontmatter's chezmoi-source-tree entries
- **THEN** each SHALL be anchored on `.chezmoi.sourceDir` (e.g.
  `{{ .chezmoi.sourceDir }}/dot_claude/**`) rather than a leading `**/dot_claude/**` wildcard
