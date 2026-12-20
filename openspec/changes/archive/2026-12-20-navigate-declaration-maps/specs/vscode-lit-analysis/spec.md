# Spec Delta

## MODIFIED Requirements

### Requirement: Property language features

For tracked project sources the extension SHALL expose completion, hover and definition from current core property results. It SHALL preserve case, source positions and canonical target evidence. It MUST NOT supply speculative results for unrelated positions, cancelled requests, stale state or unavailable evidence.

#### Scenario: Complete an unfinished property name

- **WHEN** a user invokes completion after `.co` inside an unfinished `<counter-element` start tag
- **THEN** accepting `count` replaces only the property-name prefix and leaves exactly one leading dot
- **AND** an existing binding on that element is excluded while the same binding on a different element does not suppress the candidate

#### Scenario: Hover and navigate to the property

- **WHEN** the user hovers over `count` and requests definition in the counter fixture
- **THEN** the hover covers only the property name and presents its current checker type and available documentation as untrusted content
- **AND** navigation links the name to the declaring property, including an inherited base property, using its verified mapped location when available and its canonical declaration URI and range otherwise

#### Scenario: No applicable result

- **WHEN** the cursor is outside a recognized binding, the tag is unresolved, static markup is uncertain or the operation loses its current version before returning
- **THEN** this extension contributes no unsupported item, hover or target and leaves other providers available

### Requirement: Exact declaration navigation

Go to Definition SHALL link a supported tag, property, attribute, boolean alias or method reference to its verified original source location when supported by a declaration map and otherwise to its canonical declaration. The link SHALL use the template name as origin, the full declaration as `targetRange` and only its identifier as `targetSelectionRange`.

#### Scenario: Decorated field and its alias

- **WHEN** `@property({attribute: "display-name"})` precedes `displayName?: string` on its own line
- **THEN** both `.displayName` and `display-name` select exactly `displayName` in the same declaration
- **AND** the target range includes the decorator and the origin excludes the modifier and assignment

#### Scenario: Decorated class, inherited boolean and method

- **WHEN** navigating from an opening or closing tag, `?is-disabled` mapped to a base field `disabled`, or `.refresh` referring to a public `async refresh()` method
- **THEN** the respective selections are the decorated class name, `disabled` in its declaring base and `refresh` without modifiers
- **AND** each selection is contained in its own full declaration, even with CRLF and non-BMP text before the target

#### Scenario: No reliable declaration

- **WHEN** only descriptions without verified spans, ambiguous registrations or an unverified identifier range is available
- **THEN** the extension supplies no speculative link and preserves independently supported hover or completion

#### Scenario: Go to Definition opens documentation

- **WHEN** an HTML target resolves to documented names or matching event dispatches
- **THEN** the editor returns a link for every distinct verified target with its complete tag or construction and exact name selection
- **AND** the origin excludes binding modifiers and slot quotes and stale operations return no links

### Requirement: Editor presentation of recovered dependency facts

VS Code SHALL present only confirmed component bindings, preserve the original spelling, and distinguish a property type from an unverified attribute conversion. It SHALL retain the existing declaration or named-document target when supported. A supplementary implementation MUST NOT replace canonical declaration evidence.

#### Scenario: An inherited alias resolves through a barrel

- **WHEN** a consumer uses `appearance` on a re-exported subclass and a verified mapping identifies `Base.variant`
- **THEN** completion offers the unassigned alias once and hover identifies the attribute and available documentation
- **AND** if only the property type is known, hover identifies it as property information without claiming a proven conversion
- **AND** in the absence of a verified navigation map, F12 selects the declaring identifier in the base declaration and preserves the full target range

#### Scenario: Only explicit attribute documentation survives

- **WHEN** an exact named `@attr` supplies the name and description without a proven member
- **THEN** the ordinary name, documentation and exact named JSDoc target remain available
- **AND** the editor invents neither a field link nor a checker type

#### Scenario: A declaration-only property remains usable

- **WHEN** no artifact establishes the corresponding HTML name
- **THEN** property hover and navigation remain available without a same-name attribute fallback
- **AND** a present declaration map alone does not grant an HTML binding

#### Scenario: An installed rename overrides retained documentation

- **WHEN** a rebuilt dependency exposes `variant-name` for `Base.variant` while the field still documents `appearance` and neither name has an independent match
- **THEN** unassigned completion offers only `variant-name` for that field, its hover uses the current spelling with the declaration description and F12 selects `variant` in the verified mapped base source or falls back to the canonical base declaration
- **AND** the stale name has no component hover, completion or F12 link even when queried first
- **AND** with complete coverage and the unknown-attribute rule enabled, Problems identifies only the stale name for otherwise valid uses

#### Scenario: The same CEM alias has different runtime evidence

- **WHEN** a CEM-only alias `appearance` identifies the public field `variant` and no implementation resolves
- **THEN** the ordinary name, available description and canonical field definition are usable without promising an unknown conversion
- **AND** a resolved but unreadable or unsupported implementation withholds these attribute features and reports incomplete coverage while property hover and navigation remain available
- **AND** a verified contradictory alias displaces `appearance` and receives the confirmed features instead
- **AND** an independently verified name remains usable when only its converter is unknown, without conversion-dependent suggestions

## ADDED Requirements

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

- **WHEN** a map or its local source is missing, malformed, unreadable, stale, unsupported or ambiguous, or the selected segment is unmapped or outside the file
- **THEN** the original declaration URI, full range, selection and template origin remain usable
- **AND** a nearby mapping or text match cannot authorize navigation, and a map cannot fabricate a missing canonical definition

#### Scenario: Only the unbuilt decorator changes

- **WHEN** the installed alias is `appearance`, the author changes it to `variant-name` without rebuilding and the map still identifies the same `Base.variant` field unambiguously
- **THEN** F12 on `appearance` selects `variant` in the current base source
- **AND** `variant-name` gains no binding, suggestion or definition until installed evidence confirms it
- **AND** the declaration remains the fallback if the edit invalidates the mapped location

#### Scenario: The mapped member no longer matches

- **WHEN** the mapped position now points to a renamed member, a different owner with the same spelling, a comment or an unrelated declaration
- **THEN** F12 stays on the declaration even if the previous source name appears elsewhere
- **AND** after a rebuild with a verifiable current map, the next current request selects the new source location
