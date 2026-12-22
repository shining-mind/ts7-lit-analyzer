## MODIFIED Requirements

### Requirement: CSS documents and style regions

The core SHALL expose immutable, host-safe CSS documents for canonical Lit `css` tags, explicitly configured CSS and SCSS tags and reliably delimited HTML `style` bodies. Each document SHALL retain file identity, original source extent, virtual text, issues and bidirectional UTF-16 mappings. Template expressions SHALL remain opaque. CSS content MUST NOT produce HTML binding verdicts.

#### Scenario: CSS identity and substitutions

- **WHEN** an import, rename, namespace access or re-export resolves to Lit's canonical CSS tag
- **THEN** the document preserves cooked CSS and separate source identities for adjacent, multiline, percentage, property-name and value interpolations
- **AND** a nested tagged template is independently available without evaluating its enclosing expression or claiming that Lit accepts its runtime value

#### Scenario: Delimited style bodies

- **WHEN** HTML includes multiple closed `<style>` elements, including a nested element, mixed-case delimiters, attributes and a false `</stylex>` suffix
- **THEN** each supported CSS body excludes its tags, maps to the original source through the enclosing HTML document and retains its own interpolation offsets
- **AND** subsequent HTML bindings retain their case and ranges

#### Scenario: Excluded and incomplete regions

- **WHEN** style-like text occurs in a comment, script, textarea or attribute, including `style="..."`, or an element declares a non-CSS style language
- **THEN** it contributes no CSS region

#### Scenario: An incomplete region stays read-only

- **WHEN** a style boundary is missing or uncertain or a cooked segment is unavailable
- **THEN** analysis reports the uncertainty, preserves reliable independent documents and offers no edits through the uncertain region

#### Scenario: An explicitly configured SCSS tag

- **WHEN** an exact `scssTemplateTags` name selects a template
- **THEN** the document uses SCSS and preserves the same map and opacity rules as CSS
- **AND** overlapping explicit HTML, CSS and SCSS assignments are rejected

### Requirement: Explicit template language selection

The core SHALL accept optional lists of exact, case-sensitive simple and dotted tag names for HTML, CSS and SCSS. An explicit match SHALL select the language before canonical discovery. Unmatched tags SHALL retain automatic recognition. The same spelling configured for more than one language MUST be rejected before analysis.

#### Scenario: Explicit wrapper or namespace

- **WHEN** a caller configures `view` for HTML and `theme.sheet` for CSS
- **THEN** those uses produce the chosen documents even without Lit symbol evidence
- **AND** `View`, `other.view`, `sheet` and unrelated local `html` and `css` remain unrecognized unless independently matched

#### Scenario: Explicit choice overrides the import

- **WHEN** the local name of an imported Lit HTML tag is configured for CSS
- **THEN** it produces only a CSS document and no HTML binding verdicts
- **AND** other aliases still follow their canonical symbols and an HTML selection for canonical static HTML retains its static safety checks

#### Scenario: Conflicting options or separate sessions

- **WHEN** a spelling appears in more than one list in one session
- **THEN** session creation fails with an actionable configuration error
- **AND** independent sessions with different valid choices never share a conflicting interpretation
