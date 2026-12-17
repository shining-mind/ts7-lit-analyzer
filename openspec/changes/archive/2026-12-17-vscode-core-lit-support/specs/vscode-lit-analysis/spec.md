# Spec Delta

## ADDED Requirements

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

Go to Definition SHALL link a supported tag, property, attribute, boolean alias or method reference to its canonical declaration. The link SHALL use the template name as origin, the full declaration as `targetRange` and only its identifier as `targetSelectionRange`.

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
