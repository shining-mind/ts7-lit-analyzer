## ADDED Requirements

### Requirement: Readable event and hover information

The editor SHALL identify component event suggestions with the receiving tag and show available event type text beside it. Hover and suggestion documentation SHALL allow ordinary word wrapping and stay untrusted.

#### Scenario: An inherited event has a documented type

- **WHEN** a base documents `@fires {CustomEvent<void>} show` on a component used as `x-popover`
- **THEN** the suggestion presents `x-popover · CustomEvent<void>` on the right, with the description in the item documentation
- **AND** a verified checker type takes precedence, a missing type leaves just the tag, and accepting inserts the event name after exactly one modifier
- **AND** a documentation-only type supplies no checker evidence

#### Scenario: Two components share a DOM name

- **WHEN** an image declares `abort` and an unrelated popover only inherits the DOM event
- **THEN** the popover shows the DOM item once without the image description or a component label
- **AND** a component redeclaring an inherited or native name shows one suggestion with its most specific applicable details
- **AND** equivalent or conflicting documentation never creates another insertion candidate or a type from an unrelated receiver

#### Scenario: Documentation spans several lines

- **WHEN** native or component documentation contains a long paragraph, Markdown syntax, an apparent command link and a line break
- **THEN** ordinary spaces admit line wrapping, explicit line breaks survive and the text cannot issue commands or supply active markup
- **AND** a long alias detail can wrap between complete literals while preserving a short signature

### Requirement: Automatic direct-child value suggestions

VS Code SHALL keep automatic suggestions available for supported static attribute and slot values while typing in recognized markup. Retrying a cancelled delimiter or continuing inside an empty value MUST use a current, exactly replaceable value and respect the document's automatic suggestion setting.

#### Scenario: A slot assigns content to its parent

- **WHEN** a direct child `<slot slot="">` or `<span slot="">` follows an expression in a popover declaring a named slot `trigger`
- **THEN** entering the quotes, including a paired insertion, or typing `tr` before the first request finishes can offer `trigger` without a manual shortcut
- **AND** choosing it preserves the child, both quotes and all surrounding text
- **AND** an ordinary confirmed string attribute supports the same continuation for literal choices

#### Scenario: A value is unfinished or unsafe

- **WHEN** an unquoted value is being typed after an equals sign
- **THEN** an unambiguous single-line static prefix with a safe replacement offers matching values and an unterminated quoted value never consumes a later quote
- **AND** no completion consumes following markup, expressions or adjacent attributes
- **AND** indirect descendants, dynamic values, non-template strings, stale selections and disabled automatic triggers never cause an unrelated automatic list

#### Scenario: The user moves into an empty assignment

- **WHEN** automatic trigger suggestions are enabled and the user types or returns the caret immediately after an empty equals sign or between empty quotes on a known ordinary attribute or direct child's slot
- **THEN** the current list can be shown without retyping the delimiter, including when another assigned attribute follows on the next line
- **AND** a rapid prefix supersedes the delimiter request and only a current result at the actual caret can cause a list
- **AND** accepting a value never duplicates quotes, opens a second list for the completed value or edits the next attribute
- **AND** typing, returning or invoking manually cannot bypass a deferred edit or the normal value publication barrier

#### Scenario: Quotes are not automatically paired

- **WHEN** a user types `trigger="` on a line followed by `placement="bottom-start"` with no automatic closing quote
- **THEN** the editor offers the current literal choices after the quote and as a prefix is typed, including after returning to the empty value
- **AND** accepting `click` yields `trigger="click"` and preserves the following line, with no duplicate quote or retrigger after acceptance
- **AND** manual completion works with automatic triggers disabled
