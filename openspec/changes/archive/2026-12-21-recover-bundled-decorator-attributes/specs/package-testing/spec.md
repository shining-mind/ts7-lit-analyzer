## ADDED Requirements

### Requirement: Bundled Boolean binding coverage

Tests SHALL exercise consumer-facing bundled bindings with declaration-backed ownership and no manifest.

#### Scenario: Binding names on a derived element

- **WHEN** a verified bundled base provides Boolean fields and the derived component is the only import in a consumer
- **THEN** ordinary and toggle completions expose eligible names, assigned names are excluded, and navigation reaches the correct declaring base
- **AND** eager, lazy, CLI and VS Code use the same confirmed facts and preserve negative controls

#### Scenario: The helper alone changes

- **WHEN** a verified helper is modified or denied, then restored without changing the importing JS or declarations
- **THEN** a live view agrees with fresh collection, rejects stale toggles, preserves independent property navigation and recovers after restoration
- **AND** an applicable CEM alone can retain a name without proving its Boolean conversion
