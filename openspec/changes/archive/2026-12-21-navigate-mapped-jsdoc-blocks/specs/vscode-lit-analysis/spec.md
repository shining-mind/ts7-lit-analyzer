## MODIFIED Requirements

### Requirement: Verified local declaration map targets

For each supported HTML definition backed by a declaration file, the extension SHALL resolve the declaring file's local `sourceMappingURL` and use the original location only when mapping and current source evidence establish a unique corresponding target. It SHALL preserve the origin, full target and exact selection in UTF-16. An unreliable mapping SHALL preserve that target's original valid declaration link.

#### Scenario: An inherited field is used through a re-export

- **WHEN** a linked dependency re-exports a subclass whose unregistered base declares `variant` and the installed alias is `appearance`
- **THEN** F12 on `.variant` and `appearance` follows the base declaration's map to the same original field
- **AND** the origin selects only the name in the template, the target spans the field with its decorators and the selection contains only `variant`

#### Scenario: A declaration points to a non-adjacent map

- **WHEN** the declaration references a differently named local map and an exact segment selects a non-first entry in `sources`
- **THEN** navigation resolves the map relative to the declaration and the selected source using the map location and its relative or absolute `sourceRoot`
- **AND** spaces, escaped path characters, CRLF and non-BMP characters preserve the target URI and both original ranges

#### Scenario: Tags and named members use the declaring owner

- **WHEN** F12 addresses an opening or closing tag, property, attribute, Boolean alias, named accessor or method with verified declaration mapping
- **THEN** the selected name belongs to the corresponding original class or member, including inherited members reached through a constructor intersection
- **AND** a repeated name in a decorator, another class, a re-export or an unrelated overload cannot replace it

#### Scenario: Several verified documentation links have different map quality

- **WHEN** a tag, attribute, property, slot or event resolves to named JSDoc targets and only some of their name ranges map reliably
- **THEN** each verified source link selects the name within the correct full documentation tag on its owner and every remaining target keeps its valid declaration link
- **AND** equal-priority distinct links remain available in order, duplicate final locations appear once, and existing direct source or dispatch links stay intact

#### Scenario: A map is unusable

- **WHEN** a map or its local source is missing, malformed, unreadable, stale, unsupported or ambiguous, or the selected segment is explicitly unmapped or outside the file
- **THEN** the original declaration URI, full range, selection and template origin remain usable
- **AND** a nearby mapping or text match cannot authorize navigation, and a map cannot fabricate a missing canonical definition. Missing name segments in documentation are handled only by the verified block rule below

#### Scenario: Only the unbuilt decorator changes

- **WHEN** the installed alias is `appearance`, the author changes it to `variant-name` without rebuilding and the map still identifies the same `Base.variant` field unambiguously
- **THEN** F12 on `appearance` selects `variant` in the current base source
- **AND** `variant-name` gains no binding, suggestion or definition until installed evidence confirms it
- **AND** the declaration remains the fallback if the edit invalidates the mapped location

#### Scenario: The mapped member no longer matches

- **WHEN** the mapped position now points to a renamed member, a different owner with the same spelling, a comment or an unrelated declaration
- **THEN** F12 stays on the declaration even if the previous source name appears elsewhere
- **AND** after a rebuild with a verifiable current map, the next current request selects the new source location

#### Scenario: An emitted documentation block has no segment for its name

- **WHEN** a canonical named JSDoc target has no segment for its name and the declaration map identifies both exact boundaries of the enclosing comment in one local source
- **AND** the declaration and source syntax establish the same unique class or member owner and a single tag with that kind and name in each corresponding block
- **THEN** F12 selects the named tag in that source and preserves the full tag range and the original template selection
- **AND** two different tag kinds sharing a name can produce distinct ordered links, while two occurrences of the same kind and name in one block cannot disambiguate each other

#### Scenario: An exact documentation name segment is present

- **WHEN** the emitted name has its own segment
- **THEN** a verified direct link remains usable even if a block endpoint is missing
- **AND** an explicitly unmapped or invalid name segment, mismatched name or incorrect direct owner preserves the declaration even if both endpoints would otherwise verify

#### Scenario: A comment cannot be matched reliably

- **WHEN** the emitted name has no segment and a block endpoint is missing, points to another block or file, or the matching tag is missing, ambiguous or belongs to another declaration
- **THEN** the original declaration target survives independently of other links, and unrelated text matches or near offsets supply no destination
