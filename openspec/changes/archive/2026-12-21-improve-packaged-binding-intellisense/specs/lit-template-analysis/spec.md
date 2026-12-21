## ADDED Requirements

### Requirement: Complete details for optional literal aliases

Hover SHALL expand an exact string literal alias of up to 24 alternatives and 256 characters of unwrapped detail, including when a member is optional. The displayed signature MUST preserve the checker's optionality and array shape. The expansion MUST represent only the named alias and never present a subset as exhaustive.

#### Scenario: An inherited member has fourteen alternatives

- **WHEN** an installed base declares `appearance?: Appearance` with fourteen string alternatives within the display budget and a confirmed attribute
- **THEN** property and known string attribute hovers retain `Appearance | undefined` when the checker includes undefined
- **AND** the detail gives all fourteen distinct literals for Appearance, with line breaks allowed between alternatives
- **AND** literal suggestions and assignment checks retain their original conversion and checker semantics

#### Scenario: Unproven names and unsupported shapes

- **WHEN** a type contains other alternatives, the alias cannot be identified, or its expansion is complex, recursive or above either budget
- **THEN** the signature remains available without a partial or guessed expansion

### Requirement: Component origin of event choices

An applicable declared, inherited or dispatched component event SHALL carry the receiving tag for presentation. Only an event backed by the component SHALL carry this evidence.

#### Scenario: The receiver has inherited and built-in events

- **WHEN** a derived component inherits a documented event and redeclares a DOM name alongside native-only events
- **THEN** the component choices identify the derived tag, the name collision appears once, and the native-only choices carry no component origin
- **AND** ordering, description, applicable type, insertion and replacement are preserved for prepared and settled requests

#### Scenario: Several sources share a spelling

- **WHEN** event documentation at equal priority gives conflicting types or gives no explicit type and no usable dispatch evidence exists
- **THEN** the receiving tag remains available without a fabricated type and navigation retains distinct documented targets of equal priority
- **AND** a verified dispatch type takes precedence over documentation for display

### Requirement: Bounded replacement of a static value

Core SHALL constrain explicit and automatic edits to a single proven value on the current element. Only the directly enclosing component can supply named slot choices.

#### Scenario: Editing a complete or unquoted slot assignment

- **WHEN** a direct child slot or span follows an expression and assigns `slot="tr|ash"`, `slot='tr|ash'` or `slot=tr|>` where the vertical bar marks the caret
- **THEN** accepting `trigger` replaces the whole value and preserves the delimiters, adjacent expressions and surrounding tree when reparsed

#### Scenario: A following quote belongs to something else

- **WHEN** an opening quote has no proven value boundary, including `slot="tr| title="A">` or `slot="tr|><span title="A">`
- **THEN** core refuses the ambiguous replacement for explicit and automatic requests even if the entire range would fit one source mapping

#### Scenario: An empty assignment precedes another attribute

- **WHEN** the caret follows an empty equals sign directly before a tag end or before whitespace and a following attribute, including `trigger=|` followed by a new line and `placement="bottom"` or `modeless`
- **THEN** a verified completion inserts a double-quoted value at the caret and leaves the following attribute untouched, even if the missing value caused a recoverable parse error
- **AND** the same choice between existing quotes inserts only the encoded contents, and an existing unquoted prefix stays unquoted
- **AND** an existing value after whitespace, uncertain mapping, adjacent expression, unrelated parse issue or unprovable boundary cannot authorize this insertion
- **AND** the recovery applies only to the current completion and cannot clear diagnostic or coverage issues or authorize an unrelated edit

#### Scenario: An opening quote precedes a separate attribute line

- **WHEN** a single or double quote follows an ordinary assignment, the caret immediately follows that quote or a static prefix and the next line starts a separate assigned attribute, a known bare sibling or the end of the start tag
- **THEN** a verified completion can replace just the prefix and supply one matching closing quote at the cursor when the private parse proves the boundary
- **AND** an existing closing delimiter, ambiguous multiline content, uncertain source mapping, another syntax error or a mixed expression never permits that repair
- **AND** `trigger="cl|` followed by `placement='bottom-start'">` on a new line already has a closing quote and cannot authorize a repair
- **AND** a slot assignment still requires an existing direct-parent proof, and no other operation can use that preview as valid input
