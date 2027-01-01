# Cloudflare Tunnel Management

## Purpose
Chezmoi-managed setup, restoration, and teardown of Cloudflare Tunnels as root-level macOS LaunchDaemons, driven by per-machine config data and KeePassXC-backed secret files.

## Requirements

### Requirement: Machine-Scoped Tunnel Declaration
The system SHALL declare the Cloudflare Tunnel that a machine runs as `cloudflare_tunnel` under that machine in `home/.chezmoidata/config.yaml`. A machine runs at most one tunnel, because `cloudflared` reads one config file; that tunnel SHALL be able to publish any number of services, each at its own address.

#### Scenario: Tunnel entry fields
- **WHEN** a machine declares `cloudflare_tunnel`
- **THEN** it SHALL include `name`, `id`, `keepassxc_entry` and a `services` list, whose items each have a `url` and a `hostname_attribute`

#### Scenario: Public address
- **WHEN** the tunnel configuration is rendered
- **THEN** each service's hostname SHALL come from its `hostname_attribute` in the tunnel's KeePassXC entry and SHALL NOT be in the repository
- **AND** if there is no KeePassXC database or any of those attributes is empty, the setup script SHALL print a warning and leave the existing tunnel unchanged

#### Scenario: No tunnel declared for a machine
- **WHEN** a machine's `config.yaml` entry has no `cloudflare_tunnel` key
- **THEN** the setup script SHALL skip all tunnel setup for that machine
- **AND** SHALL exit successfully without error

### Requirement: Secret Restoration Before System Config
The system SHALL restore each tunnel's `cert.pem` and credentials JSON file to `~/.cloudflared/` (via chezmoi `private_` template files that read attachments of the tunnel's KeePassXC entry) before the setup script writes any system-level configuration.

#### Scenario: Secrets present
- **WHEN** `~/.cloudflared/cert.pem` and `~/.cloudflared/<tunnel-id>.json` both exist after chezmoi applies template files
- **THEN** the setup script SHALL proceed to write system configuration for that tunnel

#### Scenario: Secrets missing
- **WHEN** either `~/.cloudflared/cert.pem` or `~/.cloudflared/<tunnel-id>.json` is missing for the declared tunnel
- **THEN** the setup script SHALL print a message naming the KeePassXC entry and the attachments it needs
- **AND** SHALL skip the system configuration
- **AND** SHALL NOT fail the overall `chezmoi apply`

### Requirement: Idempotent System Configuration
The system SHALL write `/usr/local/etc/cloudflared/config.yml` and `/Library/LaunchDaemons/com.cloudflare.cloudflared.plist` only when their rendered content differs from what is already on disk.

#### Scenario: No configuration change
- **WHEN** the rendered `config.yml` and plist content match the files already on disk
- **THEN** the setup script SHALL NOT invoke `sudo` to rewrite either file
- **AND** SHALL NOT reload the LaunchDaemon

#### Scenario: Configuration change detected
- **WHEN** the rendered `config.yml` or plist content differs from what is on disk (or either file does not yet exist)
- **THEN** the setup script SHALL write the changed file(s) via `sudo`
- **AND** SHALL reload the LaunchDaemon (`launchctl bootout` then `bootstrap`) to pick up the change

### Requirement: LaunchDaemon Lifecycle Management
The system SHALL manage the Cloudflare Tunnel as a `system`-domain macOS LaunchDaemon that runs at boot independent of any user session.

#### Scenario: Daemon installed
- **WHEN** the setup script writes a new or changed LaunchDaemon plist
- **THEN** the daemon SHALL be loaded via `launchctl bootstrap system <plist-path>`
- **AND** SHALL be configured to run at load (`RunAtLoad`) and restart on unexpected exit (`KeepAlive`)

#### Scenario: Reinstalling on a rebuilt machine
- **WHEN** `chezmoi apply` runs on this machine after the Homebrew package, secrets, and system files are all absent
- **THEN** the setup script SHALL install the package (via the existing package-management scripts), restore secrets, write system configuration, and load the LaunchDaemon
- **AND** the tunnel SHALL become reachable at its configured hostname without further manual steps beyond the one-time KeePassXC entry population

### Requirement: Tunnel credentials stay out of the repository
`cert.pem` and the tunnel credentials JSON SHALL be stored only as attachments of the tunnel's KeePassXC entry, named `cert.pem` and `<tunnel-id>.json`, and SHALL NOT be committed to the repository in any form.

#### Scenario: Credentials rendered
- **WHEN** `chezmoi apply` runs on a machine with `cloudflare_tunnel` configured and a KeePassXC database
- **THEN** both files SHALL be written to `~/.cloudflared/` from those attachments

#### Scenario: No tunnel or no database
- **WHEN** the machine has no `cloudflare_tunnel`, or no KeePassXC database is configured
- **THEN** neither file SHALL be written
