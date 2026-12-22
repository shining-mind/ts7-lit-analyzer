## 1. Embedded stylesheet service

- [x] 1.1 Connect the pinned CSS/SCSS service, template mapping, shared rule, `skipCssChecks` and CLI/editor configuration. Test one-line and edge-line findings, suppression, protected spans, CRLF and policy precedence.
- [x] 1.2 Implement CSS completion, hover, definitions, color queries and projected presentations. Test lazy enrichment of an unreferenced component, metadata-only changes, local versus documented variables, missing and ambiguous evidence, and incomplete `::part()`.

## 2. Editor integration

- [x] 2.1 Route embedded providers through current Native Preview state. Verify exact applied color edits and stale color requests, configured SCSS and an extracted style region in a real host.
- [x] 2.2 Provide component-aware part completion and diagnostics for standalone CSS and SCSS. Verify a cold configured Native Preview project without a TS tab, receiver-only enrichment, manifest-only variable completion without project admission, current metadata after edits, workspace isolation, project release and ordinary stylesheet providers.

## 3. Verification

- [x] 3.1 Run focused core, CLI and real Extension Host tests including shared rule levels, exact spans and metadata updates. Compare CLI and editor CSS findings.
- [x] 3.2 Run compatibility, installed packaging and paired performance checks. Document verified legacy behavior and remaining coverage limits.
