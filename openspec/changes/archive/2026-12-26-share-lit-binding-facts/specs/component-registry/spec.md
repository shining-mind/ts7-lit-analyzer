# Spec Delta

## MODIFIED Requirements

### Requirement: Component presentation with scoped completeness

The registry SHALL derive a presentation entry from the current discovery view and applicable CEM evidence. Verified bindings SHALL displace conflicting CEM aliases for the affected fields. Field omission requires an exhaustive field set. Independent documentation remains eligible under the current identity and revision checks.

#### Scenario: Only part of a component was fully analyzed

- **WHEN** a component has a verified rename of `variant` from `appearance` to `variant-name`, a disabled mapping on `pending` and independently applicable documentation on `tone`
- **THEN** the entry withholds the replaced and disabled aliases and retains the independent documentation
- **AND** an unresolved conversion still grants no conversion-dependent choice

#### Scenario: Only an authoritative domain can prove an omission

- **WHEN** discovery proves the exhaustive field set for a supported component declaration and the set excludes a previously documented field
- **THEN** that field and dependent field claims are displaced without suppressing a separately supported standalone attribute
- **AND** a partial enumeration, unresolved base, registration-only result or successful batch by itself cannot justify that removal

#### Scenario: An empty event collection leaves documented events eligible

- **WHEN** event extraction returns no documentation or only a subset of documented names
- **THEN** the entry retains applicable CEM events for the verified component or declaring ancestor independently of the unknown-event rule level
- **AND** eligible completion and hover preserve that documentation even when canonical evidence supports an enabled unknown-event diagnostic for the same name; disabling the rule suppresses only the diagnostic
- **AND** verified evidence for the same name and kind wins once, with the declaration that supplies it, and the canonical coverage still describes discovery's own extraction
