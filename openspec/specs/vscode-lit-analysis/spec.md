# vscode-lit-analysis Specification

## Purpose

Provides current Lit template diagnostics and property language features in VS Code through shared analyzer results and the active native-preview server.

## Requirements

### Requirement: Lit diagnostics in the Problems view

The extension SHALL publish core errors and warnings for eligible tracked project sources in its own diagnostic collection. It SHALL preserve the source URI, UTF-16 range, severity, rule ID and message. It SHALL replace each accepted set, clear obsolete entries, and surface incomplete coverage separately in Output without inventing errors.

#### Scenario: The invalid count binding appears in Problems

- **WHEN** the editor opens the saved `incompatible-type-binding.ts` in the configured legacy fixture
- **THEN** the extension reports exactly one `no-incompatible-type-binding` error on `count` on line 6, spanning VS Code positions (5, 3) to (5, 8), with the message `Type '"bad"' is not assignable to 'number'.`
- **AND** the numeric binding on line 4 has no error

#### Scenario: Mixed results and source coordinates

- **WHEN** a tracked template includes a failing property, boolean or event binding, unsupported markup, CRLF and an astral character before a finding
- **THEN** every core error and warning appears once at the original name range and coverage issues are distinguishable in Output
- **AND** a missing issue range produces no invented location

#### Scenario: Diagnostics expire

- **WHEN** the last tracked tab closes, an accepted result becomes stale, a project is evicted or a new analysis returns no diagnostics
- **THEN** the extension removes its obsolete findings without clearing other extensions' diagnostics
- **AND** a later completion of the old run cannot restore them

#### Scenario: Imported component is outside the input set

- **WHEN** the consumer uses a component from a dependency, a declaration file or an untracked source
- **THEN** its public API can supply checks and definitions without publishing template diagnostics for that file

#### Scenario: Warning and subsequent repair in the real host

- **WHEN** a tracked file has a default warning and an independent type error
- **THEN** Problems shows one Warning and one Error with the same rule IDs, messages and source ranges as the default CLI and core, and incomplete coverage remains separate
- **AND** an unsaved repair of only the warning removes it, retains the error and cannot be undone by a late response

#### Scenario: Suppressed binding retains features

- **WHEN** an HTML ignore comment suppresses a binding on a known component
- **THEN** its diagnostic disappears, property features remain available and an unsuppressed sibling still reports its own error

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

### Requirement: Recovery during template editing

The extension SHALL continue serving supported Lit analysis through unfinished or invalid template edits. It SHALL retain reliable features, report uncertainty through existing coverage reporting and discard superseded diagnostics and property results. A repaired document SHALL recover on the current project without a restart.

#### Scenario: An incomplete template becomes valid again

- **WHEN** a user breaks a previously checked binding with an incomplete expression or an uncertain static element name
- **THEN** the former error and unsupported property features disappear once the updated analysis is current, while a separate valid template remains usable
- **AND** repairing the template restores the expected diagnostics and hover at the new UTF-16 positions without reopening the file

#### Scenario: Completion beside protected text

- **WHEN** a user requests completion on an unfinished property after a style body and a multiline interpolation
- **THEN** the replacement range covers only the reliable typed prefix
- **AND** applying the completion leaves the style body, expressions, modifier and surrounding raw source unchanged

#### Scenario: Rapid edits supersede uncertain results

- **WHEN** a broken template is repaired while analysis of the previous version is pending
- **THEN** no late diagnostic, completion or hover for that version can overwrite or replace the repaired document's results

### Requirement: Property features without a local component import

The extension SHALL provide current core property completions and hover for a uniquely known component in the document's project even if the template file does not import it. These features MUST NOT imply that the component is registered at runtime.

#### Scenario: Another project root supplies the registration

- **WHEN** an unopened root registers a component and the only open consumer imports Lit but has no import path to the registration
- **THEN** completion on an unfinished `.readO` offers `readOnly` with the exact prefix replacement range
- **AND** hovering the complete property in the same project shows its checker type over the original name

#### Scenario: A registration disappears

- **WHEN** an unsaved change removes the only registration and the editor observes the updated project
- **THEN** the extension supplies neither the old completion nor the old hover
- **AND** restoring the registration restores the features without adding an import to the consumer

### Requirement: Embedded syntax before semantic readiness

The extension SHALL highlight HTML in `html` and CSS in `css` tagged templates in TypeScript, TSX, JavaScript and JSX editors independently of analyzer activation or server readiness. Interpolations SHALL retain host-language highlighting. Lexical recognition MUST NOT authorize semantic queries.

#### Scenario: Mixed languages in the installed editor

- **WHEN** a clean profile opens both tagged templates before the analyzer has a usable TypeScript connection
- **THEN** tag names and attributes have HTML scopes and CSS selectors and declarations have CSS scopes
- **AND** expressions in quoted attributes, HTML text and CSS values retain host tokens through nested braces and strings, and the surrounding language resumes after each closing brace and backtick

#### Scenario: Nested templates in a callback

- **WHEN** a substitution calls `when` with a callback returning an `html` template that contains another tagged template
- **THEN** tags and attributes at each depth have HTML scopes, including after a nested closing backtick
- **AND** quoted and unquoted bindings preserve host tokens through calls and object literals in TS, TSX, JS and JSX

#### Scenario: Ordinary strings stay ordinary

- **WHEN** identical markup or CSS appears in an untagged template, a comment or an unrelated tagged string
- **THEN** the extension adds no embedded scopes or Lit features there
- **AND** a local lookalike named `html` may receive lexical highlighting but gains no semantic eligibility from spelling alone

### Requirement: Reliable display of current findings

VS Code SHALL isolate local diagnostic rendering failures after validating shared inputs. It MUST NOT invent a range or show a stale finding as a fallback.

#### Scenario: A diagnostic has an invalid source span

- **WHEN** a current result contains an out-of-bounds diagnostic alongside valid findings
- **THEN** Problems contains only the correctly located findings and Output distinguishes the incomplete display from a clean analysis

### Requirement: Coexistence with TypeScript IntelliSense

The extension SHALL provide one coherent set of Lit results per supported position. It MUST preserve TypeScript providers inside expressions and outside templates and MUST NOT register duplicate providers on activation, configuration changes or reconnect.

#### Scenario: An expression contains a member reference

- **WHEN** a user requests completion after `model.` and hover and definition over `model.title` inside interpolations in HTML and CSS
- **THEN** the TypeScript member, type and declaration remain available as in ordinary TypeScript and Lit contributes no competing answer
- **AND** a separately recognized nested Lit template can provide its own markup results

#### Scenario: Restart with an active document

- **WHEN** the server reconnects twice and the same configured document becomes ready again
- **THEN** one Lit completion per candidate, one applicable Lit hover and one link per unique target are available without duplicate Problems

### Requirement: Editing markup with completion

The extension SHALL expose the core's applicable tag, property, attribute, boolean, event, literal value and slot completions on explicit invocation and matching typing triggers. Applying an item MUST preserve the surrounding source and use the exact current replacement span.

#### Scenario: Complete unfinished markup

- **WHEN** a template contains an unfinished `<x-ca`, `.dis`, `display-n`, `?dis` or `@cl` in the corresponding name context
- **THEN** accepting a matching candidate produces the exact tag or binding spelling, preserving a single existing modifier and all other text
- **AND** a name assigned elsewhere on that element is excluded, while a sibling with the same tag remains independent

#### Scenario: Select a literal or a named slot

- **WHEN** the user completes `size="sm"` for a known literal choice `small` or `slot="he"` on a direct child of a component declaring `header`
- **THEN** accepting the choice replaces just the value text and keeps both quotes, adjacent expressions and the rest of the start tag intact

#### Scenario: Numeric and boolean choices respect the binding

- **WHEN** a component exposes `level` with values `1 | 2` through Number and `enabled` with `true | false` through Boolean
- **THEN** accepting `2` in `level='1'` produces `level='2'` and only `true` is offered for `enabled=""`
- **AND** `draggable=""` on a native element offers both textual values and accepting `false` produces `draggable="false"`
- **AND** Lit offers no static value for `?enabled` and leaves completion inside its expression to TypeScript

#### Scenario: A displayed value needs source encoding

- **WHEN** a user accepts a value containing a quote, a backtick, `${x}`, a backslash, entity-like text or CRLF in a single- or double-quoted attribute
- **THEN** the editor inserts the core's encoded text exactly once as plain text with no snippet expansion, preserves both delimiters and reconstructs the intended static value
- **AND** the surrounding template, expression and attribute boundaries remain intact

#### Scenario: A replacement needs a safe editor range

- **WHEN** the user accepts `two words` in an exactly mapped unquoted `label=tw`
- **THEN** the result remains a single unquoted attribute whose decoded value is `two words`
- **AND** the editor offers no fallback item for a rejected encoding, ambiguous boundary or replacement spanning multiple source lines

#### Scenario: No direct import

- **WHEN** an unopened root supplies the only registration for a tag without a local import and the import rule is enabled
- **THEN** the tag and its supported bindings remain available for completion, hover and navigation even when an import diagnostic is present
- **AND** a missing-import diagnostic stays governed by the shared rule policy

### Requirement: Binding signatures and documentation

Hover SHALL identify the target kind and preserve the template's modifier and spelling. It SHALL show available type and documentation evidence without executing untrusted markup. A short literal alias expansion SHALL be separate from the signature.

#### Scenario: Binding kinds

- **WHEN** the user hovers over the respective names on a component with `icons: IconType[]`, a slotted child, a button with `?disabled` and a component declaring a `click` event of type `MouseEvent`
- **THEN** the signatures include `(property) .icons: IconType[]`, `(attribute) slot: string`, `(attribute) ?disabled: boolean` and `(event) @click: MouseEvent` respectively
- **AND** the source range identifies the original name and the event type describes the event received by a listener
- **AND** on a native button the pinned DOM event map supplies `(event) @click: PointerEvent` independently of the component fixture

#### Scenario: A named union appears in an array

- **WHEN** the checker confirms the four literals of `IconType`
- **THEN** the hover shows `type IconType = "search" | "barcode" | "faq" | "back"` below the original signature, allowing any order of the four distinct literals
- **AND** an unavailable, oversized or recursive expansion leaves the signature intact

#### Scenario: Native HTML documentation

- **WHEN** hovering `class` in `<div class="card">` or a documented native tag
- **THEN** the attribute shows `(attribute) class: string` and both targets show relevant built-in documentation offline
- **AND** a component's own evidence takes precedence and documentation links cannot run commands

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

### Requirement: Continuity for independent consumers

The extension SHALL preserve current Problems and property features for an independent consumer throughout another project's edits and reconciliation. It MUST NOT transiently clear and later republish identical results to simulate continuity.

#### Scenario: An independent tab is edited under either trigger

- **WHEN** A has an accepted binding error and a known property and the user edits an independent B under `onSave` or `onType`
- **THEN** A's diagnostic keeps its URI, rule, severity, range and message continuously, including while B is dirty or pending
- **AND** hover, completion and definition in A still return current evidence without waiting for B to be saved

### Requirement: Fresh features for unchanged dependent consumers

An unchanged open consumer SHALL reflect the latest verified component declarations and registrations on the eligible trigger. The extension MUST withhold obsolete diagnostics and property results throughout deferral, synchronization lag or failure and restore them when current evidence is accepted.

#### Scenario: A referenced property changes and reverts

- **WHEN** A references B, binds both a string and a number to `count` and B changes its type from `number` to `string` under `onType`
- **THEN** after reconciliation the string error disappears, the numeric binding is diagnosed, hover and completion detail on a separate unfinished binding show `string` and definition targets the current declaration
- **AND** reverting B restores the original string binding error, numeric hover and completion detail without saving or editing A

#### Scenario: Save or discard a deferred contributor

- **WHEN** the same change is made under `onSave` and Native Preview already sees the unsaved type
- **THEN** affected Problems disappear and the extension supplies no obsolete hover, completion or definition before an eligible trigger
- **AND** saving B exposes the changed diagnostics and type in A, while discarding the unsaved change instead restores the original results

#### Scenario: A dependency changes on disk

- **WHEN** the referenced property changes and reverts on disk with only A open
- **THEN** in either trigger mode the same diagnostics, hover and completion detail follow each verified change without interaction with A
- **AND** persistent synchronization mismatch leaves affected features unavailable with an actionable diagnostic until recovery

#### Scenario: Registration and global contributors

- **WHEN** another project root removes the only registration for a tag used without a local import or a global declaration changes a binding type
- **THEN** the consumer loses unsupported property results or reflects the new checker type at the eligible trigger
- **AND** restoring the input restores the original current results without adding an import or reopening the consumer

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

### Requirement: Current opening tag suggestions during rapid typing

The editor SHALL support explicit completion and automatic opening tag suggestions while typing in recognized HTML. It MUST discard stale results and honor disabled automatic suggestions.

#### Scenario: A prefix overtakes the delimiter request

- **WHEN** typing `<di`, `<bu` or `<x-ca` advances the document while completion for `<` is pending
- **THEN** a current list supports accepting `div`, `button` or `x-card` without manual retriggering or duplicate delimiters
- **AND** acceptance leaves whitespace, other elements and expressions intact

#### Scenario: The editor leaves the pending prefix

- **WHEN** the cursor moves away, the active document changes, the extension stops or the prefix becomes invalid
- **THEN** no late completion replaces text or opens suggestions in the wrong context
