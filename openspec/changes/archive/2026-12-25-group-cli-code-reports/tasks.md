# Tasks

## 1. Characterize visible output

- [x] 1.1 Reproduce #106 on 7cefaeb before editing runtime code. Check two bad writes, a missing member, a warning in another file, quiet mode and repeated issues in built CLI tests. Exercise the reference Playground as well.
- [x] 1.2 Count renderer source reads with hidden warnings across formats, summarized issues, missing ranges, visible errors, mixed groups and detailed issues. Verify hidden reads fail the new expectations on the base.

## 2. Present completed results

- [x] 2.1 Implement the code sections, distinct short headings, markers and summary from the existing result. Check long duplicate suffixes, both severities in one file, tabs, Unicode, missing ranges, clean selections and stable ordering.
- [x] 2.2 Implement and document `--show-incomplete` and visibility before loading source. Check one read per file needing a location, no hidden reads, visible read failures and exact list and Markdown compatibility. Verify help and migration examples.
- [x] 2.3 Verify default and detailed output in CLI and installed package tests. Assert status, totals, streams, output files, quiet, warning-only, coverage-only, combined policies and early stops including disabled and failed publication controls.

## 3. Integration

- [x] 3.1 Run build, typecheck, lint, formatting, strict OpenSpec validation and package and workspace tests including offline installation and real editor agreement.
- [x] 3.2 Run paired affected comparisons against 7cefaeb and inspect latency, tails, memory, work counters and gaps in coverage of the default format.
- [x] 3.3 Resolve verified independent review findings and repeat affected checks.

## Workflow follow-up

- Sync and archive after verification, then validate all specifications.
