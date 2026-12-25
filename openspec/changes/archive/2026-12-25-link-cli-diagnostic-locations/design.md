# Design

## Context

The VS Code terminal can infer a file from a heading above numeric rows. Soft wraps, shortened paths, intervening excerpts and blank lines can break that inference.

## Goals / Non-Goals

Keep both UTF-16 endpoints and the marked source readable in plain text. Limit navigation to the interactive VS Code terminal. Leave analysis and machine-oriented formats alone.

## Decisions

- Wrap the start coordinate in an OSC 8 hyperlink to the absolute file URL with a `#line:column` fragment. Encoding the path with the standard URL API keeps spaces, percent signs and literal hashes distinct from the fragment. Repeating a full path on each row would undo grouping.
- Use the terminal's default foreground for the message, dim the range and ID, and match the label and marker colors. Style the markers where they are generated so carets or brackets in user code stay untouched.
- Follow the ESLint summary for diagnostics. Keep coverage outside the parentheses to distinguish incomplete checks from problems, including when coverage policy fails. Put file counts on the next line.
- Require a VS Code TTY with styling enabled. Redirected reports must never emit terminal links, even when color is forced.

## Risks / Trade-offs

Terminal settings and versions can affect link activation. Both endpoints remain visible and users can still choose `--format list` for one path per finding.
