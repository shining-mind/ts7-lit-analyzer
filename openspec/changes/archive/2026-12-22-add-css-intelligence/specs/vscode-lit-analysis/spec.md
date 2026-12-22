## ADDED Requirements

### Requirement: Embedded stylesheet providers

The extension SHALL expose mapped stylesheet diagnostics, completion, hover, definition, document colors and color presentations through its providers. Results SHALL expire when the source document or accepted view changes.

#### Scenario: Pick a different color

- **WHEN** a color picker presentation is requested for a mapped static CSS literal
- **THEN** the provider returns a replacement for exactly that literal in the TypeScript document
- **AND** an out-of-date or protected range returns no edit

## MODIFIED Requirements

### Requirement: Rule profile from the owning project

The editor SHALL interpret the unique effective `compilerOptions.plugins` entry named `ts7-lit-analyzer` as data. It SHALL use the CLI's strict profile, deprecated rule aliases, level normalization, explicit per-rule precedence and explicit template language settings without executing plugin code or requiring any plugin package.

#### Scenario: An inherited profile changes the editor's rule levels

- **WHEN** a configured project inherits a JSONC plugin entry with `strict: true`, `skipUnknownTags: true` and an explicit `no-unknown-tag-name: error` override
- **THEN** a verified unknown tag is an error, a strict-only unknown property is a warning, and an event with no declaration remains unchecked unless explicitly enabled
- **AND** the same source and rule configuration produce the same diagnostic IDs, severities and ranges as the CLI without flags

#### Scenario: Plugin arrays replace inherited arrays

- **WHEN** bases provide different plugin arrays, including a package base and unrelated plugins
- **THEN** the last explicit array wins, a base without an array preserves the earlier selection, and a child's own array replaces all bases
- **AND** an empty array, only `ts-lit-plugin`, an absent entry or an inferred project selects the existing defaults independently of TypeScript's `compilerOptions.strict`

#### Scenario: A profile is malformed and repaired

- **WHEN** the effective profile has duplicate analyzer entries, an invalid strict value or alias, or an unknown, unsupported or invalid rule override
- **THEN** the editor uses the default profile without partial overrides, identifies the project and problem once in Output and keeps individual editor features available
- **AND** correcting the profile restores the configured behavior without reactivation and permits a later recurrence to be reported
- **AND** the CLI retains its usage failure for invalid configuration

#### Scenario: Settings outside the editor rule profile

- **WHEN** an analyzer entry specifies a valid profile alongside CLI, HTML data, logging, disable or unknown top-level settings
- **THEN** only the rule profile and template tag lists affect editor analysis, no external HTML data is opened and existing host preferences remain in force
- **AND** `skipTypeChecking` covers the same seven rules as in the CLI and explicit levels still win
- **AND** an override of `[2]` is an error level including for `no-invalid-css`, while a string `"2"` is invalid
- **AND** configuration feedback never copies raw setting values or source text to Output

#### Scenario: An updated profile changes style interpretation

- **WHEN** a saved configuration moves `theme.sheet` from `cssTemplateTags` to `scssTemplateTags` without editing its consumer
- **THEN** the next accepted view uses SCSS and no older CSS findings survive
- **AND** `skipCssChecks: true` disables CSS findings unless a valid explicit rule level overrides it
- **AND** an invalid tag list or cross-language overlap triggers configuration feedback and use of the default profile and tag recognition
