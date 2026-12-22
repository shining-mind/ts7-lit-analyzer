## MODIFIED Requirements

### Requirement: Explicit configuration compatibility

The CLI SHALL normalize analyzer settings for one core session. The default or strict profile applies first, then deprecated settings, then explicit configured rule levels, then explicit CLI overrides per rule. Absent flags MUST NOT reset configured values. All rule decisions and HTML suppression SHALL remain in the core.

#### Scenario: Per-rule settings and flags

- **WHEN** the project selects `strict: true`, disables `no-unclosed-tag` and enables `no-unknown-event` as an error
- **THEN** `--rules.no-unknown-event warn` changes only that rule and preserves all other settings
- **AND** `--no-strict` selects the default profile while retaining explicit levels, and `--strict` selects the strict profile
- **AND** repeated CLI assignments to the same rule use the last value, with both space and equals syntax
- **AND** a suppressed diagnostic counts toward neither the warning budget nor early termination, while independent issues remain visible

#### Scenario: Migrate legacy levels

- **WHEN** a supported rule receives a canonical level, legacy scalar or one-element configuration array
- **THEN** `off`, false and 0 disable it, `on`, `warn`, `warning`, true and 1 select warning, and `error` and 2 select error
- **AND** CLI scalar spellings have the same meaning, while invalid levels, unknown IDs and extra array parameters fail with status 2

#### Scenario: Migrate legacy aliases

- **WHEN** the new entry enables `skipMissingImports`, `skipUnknownTags`, `skipUnknownAttributes`, `skipUnknownProperties` or `skipUnknownSlots`
- **THEN** the matching missing-import or unknown-name rule is off unless explicitly overridden
- **AND** `checkUnknownEvents: true` selects warning for `no-unknown-event` and `externalHtmlTagNames` supplies global tags only when `globalTags` is absent
- **AND** `skipTypeChecking: true` disables exactly `no-invalid-boolean-binding`, `no-noncallable-event-binding`, `no-boolean-in-attribute-binding`, `no-complex-attribute-binding`, `no-nullable-attribute-binding`, `no-incompatible-type-binding` and `no-incompatible-property-type` before explicit overrides
- **AND** false skip flags leave the selected profile intact

#### Scenario: Select template languages

- **WHEN** `htmlTemplateTags` includes `view` and `cssTemplateTags` includes `theme.sheet`
- **THEN** the respective documents match a directly configured core session, canonical Lit aliases remain recognized and the configured CSS and SCSS documents participate in CSS validation
- **AND** an invalid tag or overlapping language assignment exits 2

#### Scenario: Explicitly unsupported settings

- **WHEN** `securitySystem` is absent or `"off"`
- **THEN** the ordinary TS7 checks apply
- **WHEN** it is `"ClosureSafeTypes"` or another unsupported value
- **THEN** the command exits 2 with the option and unsupported value, without running a replacement type policy
- **AND** requests for import-depth limits, editor formatting or suggestion options and unknown options receive actionable errors rather than silent acceptance

#### Scenario: Analysis disabled

- **WHEN** a valid analyzer entry sets `disable: true`
- **THEN** the CLI explicitly reports disabled analysis on stderr, exits 0 without selection or template checks, and leaves stdout and any report file untouched
- **AND** `--fail-on-incomplete` makes this a policy failure with status 1 and no clean summary
- **AND** invalid arguments and invalid analyzer settings still exit 2

#### Scenario: Configure CSS validation

- **WHEN** `skipCssChecks` is true in the selected analyzer settings
- **THEN** CSS validation is off until overridden by `rules.no-invalid-css` or `--rules.no-invalid-css`
- **AND** the ordinary warning and error exit policies apply to reported CSS findings
