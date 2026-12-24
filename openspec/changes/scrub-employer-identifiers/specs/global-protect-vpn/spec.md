## MODIFIED Requirements

### Requirement: Portal Page Opening
The script SHALL open the GlobalProtect download portal in the default browser, using the chezmoi-templated `work_vpn_portal` value rather than a hardcoded hostname.

#### Scenario: Open portal URL
- **WHEN** GlobalProtect is not installed
- **THEN** the script SHALL execute `open "https://{{ .work_vpn_portal }}"`
- **AND** SHALL open the portal in the user's default web browser

### Requirement: Post-Installation Instructions
After successful installation, the script SHALL display GlobalProtect configuration instructions, using the chezmoi-templated `work_vpn_portal` and `work_org_display_name` values rather than a hardcoded hostname and employer name.

#### Scenario: Display setup instructions
- **WHEN** GlobalProtect installation is confirmed
- **THEN** the script SHALL display instructions for:
  1. Launching GlobalProtect from Applications
  2. Opening the GlobalProtect client from menu bar
  3. Entering the `{{ .work_vpn_portal }}` value in the Portal Address field
  4. Connecting to the VPN
  5. Signing in with `{{ .work_org_display_name }}` credentials
  6. Authenticating with Okta MFA
  7. Verifying connection via gray shield icon
