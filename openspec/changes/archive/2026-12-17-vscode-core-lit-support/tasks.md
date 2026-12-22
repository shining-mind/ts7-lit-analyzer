# Tasks

Track [#8](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/8) as one milestone. Land the following slices in order. Only the orchestrator runs performance measurements, serially on an idle machine. Keep timings and raw traces outside version control.

## 1. First PR — syntax highlighting and attribution

- [x] 1.1 Record the starting SHA, branch, local changes and pinned VS Code, Native Preview and SDK versions. Confirm #49, #70 and #71 on the base, including unarchived contracts. Before runtime changes have the orchestrator record `pnpm perf editor editor-discovery` and the existing installed smoke result.
- [x] 1.2 Inventory the pinned upstream grammar files, includes and both licenses. Document origin, revision, adaptations and redistribution notices. Verify every included local scope and exclude SVG and unrelated injections.
- [x] 1.3 Register HTML and CSS injections and embedded languages in the extension manifest. Add token-level controls for TS, TSX, JS and JSX covering mixed HTML, style bodies, CSS, nested braces, quoted expressions, multiline strings, untagged literals and unrelated tags. Check scopes before, inside and after interpolation.
- [x] 1.4 Update `.vscodeignore`, notices and exact archive assertions. Verify missing assets, broken includes and missing licenses fail the package check. Build and install the VSIX in an isolated profile without the legacy extension. Record real editor highlighting before connection and after selecting the SDK.
- [x] 1.5 Verify expression IntelliSense remains available using a typed member inside HTML and CSS and the same expression outside templates. Document lexical limitations, prerequisites and verification steps in the extension README and parity matrix. Run `pnpm test:packaging` and `pnpm test:e2e` after building, then have the orchestrator repeat 1.1. Keep semantic provider changes out of this PR.

## 2. Establish the multi-file control before semantic changes

- [x] 2.1 Save the exact post-highlighting revision as `<semantic-base-sha>` and record local edits. Extend the existing editor fixtures with one and four pinned open consumers, distinct lazy requirements, a shared dependency, an independent project and alternating A/B queries. Verify each expected diagnostic and provider target on this base.
- [x] 2.2 Provide a baseline-compatible production editor driver for initial readiness and shared edits. Add separate hooks for starts, synchronization attempts, per-file rule passes, final generations, accepted publications, clears and client transfers. Test hook failure, double counting and empty results. Document commands, sample counts and timing boundaries in the performance guide.
- [x] 2.3 Orchestrator — run the new driver, `pnpm perf editor editor-discovery` and `pnpm perf:compare --base <semantic-base-sha> --pairs 2 template` before semantic edits. Capture baseline work, including any repeated passes and cache misses. Use the same drivers on both revisions. For each later runtime slice capture its starting SHA and repeat the affected controls before and after the slice.

## 3. Declaration and registry evidence

- [x] 3.1 Add optional identifier evidence alongside full declaration spans. Assert exact substrings for decorated classes, decorated optional fields, accessors and modified methods, with CRLF, astral text and repeated names in comments. Cover missing identifiers without guessed selections.
- [x] 3.2 Verify eager and lazy evidence in declarations, JavaScript-only dependencies, re-exports, linked packages and inherited members. Shift offsets across snapshots and compare with fresh discovery. Confirm rejected refreshes preserve previous ranges and identities.
- [x] 3.3 Carry the evidence through registry views and alias lookups. Test an override, removed mapping, documentation-only event and lazy enrichment. Document the range and lifetime contract. Run `pnpm test:discovery` and `pnpm test:registry` and compare the affected discovery scenarios centrally.

## 4. Batch integration and current file results

- [x] 4.1 Add bounded per-session semantic retention independent of the parsed document cache. Test one-file and batch warming, caller order, repeated paths, empty input, equal offsets, policy isolation and eviction after 16 entries. Verify `current()` and valid caller-held projections survive cache hits and eviction as specified.
- [x] 4.2 Cover cancellation before and after lookup, failed batches, enrichment, external supersession, changed scope, close/reopen, disposal and identical IDs on replacement. Prove stale entries cannot answer queries. Document limits and invalidation in the core README.
- [x] 4.3 Use one ordered `analyzeFiles` operation for scheduled and interactive refreshes. Update existing doubles, provider race tests and selective counters that intercept only `analyzeFile`. Test wrong order, missing results, mismatched generation and rejected partial publication. Assert one pass per eligible file, no dependency template checks and intact accepted coverage.
- [x] 4.4 Test cancellation immediately after committed enrichment and during final publication. Verify one shared reconciliation, no obsolete reply, working sibling callers, independent deadlines and unchanged `onSave` deferral. Repeat the #69–#71 controlled and real-host scenarios.
- [x] 4.5 Document the production path and demonstrate current Problems for one and four consumers, then zero additional checks for alternating warm property requests. Orchestrator — compare the driver from 2.2 with 2.3, separating retries from rule passes. Investigate threshold crossings before continuing.

## 5. Contextual completion and HTML data

- [x] 5.1 Extend the core position resolver and shared scanner. Test interrupted and incomplete tags, quotes, modifiers, suffix replacement, CRLF, Unicode, escapes, nested templates, protected names, comments and expression boundaries. Apply edits and compare untouched raw text byte for byte.
- [x] 5.2 Verify the pinned HTML data package, redistribution terms and included notices, then add offline access for feature queries. Test native tag, global attribute, element-specific value and conflicting component evidence in packed core and installed VSIX. Prove rule results stay unchanged.
- [x] 5.3 Add host-neutral tag, property, attribute, boolean and event candidates. Test direct and missing imports, partial metadata, inheritance, aliases, disabled mappings, case, ambiguous targets, writable members, assignments on both sides of the cursor and sibling isolation. Confirm tag enumeration avoids bulk enrichment.
- [x] 5.4 Address [review finding 1](review.md#1-literal-completion-silently-drops-legacy-primitive-literal-values) in core. Assert exact choices and converted results for direct and aliased string, numeric and boolean unions and string and numeric enums with duplicate values. Test Boolean presence, false-only targets, textual booleans, toggles, incompatible mappings, unknown converters and mixed values. Verify named slots on direct children, inheritance, wrong parents and implicit defaults. Preserve the property-only API.
- [x] 5.5 Address [review finding 2](review.md#2-literal-insertion-has-no-source-encoding-or-safe-rejection-contract) in core. Encode literal, keyword and slot choices and project exact edits. Apply and reanalyze both quote styles and unquoted cases. Assert full source, cooked segments, decoded values and unchanged structure for quotes, backticks, `${x}`, backslashes, entity-like text, CRLF and adjacent expressions. Test protected ranges, unsafe joins, empty unquoted values, NUL and malformed Unicode. Document the result and rejection contract.
- [x] 5.6 Wire one editor completion registration to core ranges and applicable triggers. Insert encoded values as plain text. Exercise all seven families through actual commands and accepted edits in the real host, including unfinished markup and TypeScript expression controls. Verify cancellation, restart, duplicate suppression and independent projects.
- [x] 5.7 Repeat the 5.4 and 5.5 regression matrix in an isolated Extension Development Host. Check the exact choices and omissions, accept suggestions through editor commands and compare the entire source, cooked and decoded values, conversion and structure with independent expectations. Verify safe unquoted edits and refusal of multiline ranges. Document the limits and intentional legacy corrections in the extension README and parity matrix.

## 6. Hover and declaration navigation

- [x] 6.1 Verify checker evidence for direct and array element aliases, getter types, custom event types and native event maps on the pinned SDK. Add bounds tests for 12 versus 13 distinct literals, 256 rendered units, recursive and complex types. Check that unavailable expansion preserves the signature and never produces an exhaustive partial list.
- [x] 6.2 Implement core hover signatures and safe VS Code rendering. Assert the exact `.icons`, `slot`, `?disabled` and `@click` cases, the four `IconType` members independent of order, native `class` documentation and component precedence. Verify inert Markdown and distinguish the native click event from the explicitly typed fixture.
- [x] 6.3 Resolve class, field, method and aliased attribute definitions through authoritative evidence. Check both tag positions, inherited boolean mappings, decorators and method modifiers. In the Extension Host assert exact origin, full target and selection substrings for `.displayName` and `display-name` and each other target.
- [x] 6.4 Test missing or ambiguous evidence, unsupported names and cancellation or replacement during target-text reads. Verify no speculative links or duplicate providers, retain canonical declaration targets pending #62 and document the supported feature matrix and limits.
- [x] 6.5 Extend root CLI parity fixtures with error, warning and suppressed examples. Compare normalized ranges, rules, messages and severity with the core and Problems. Verify unsaved correction, saved parity and independent extension-package execution. Document tested VS Code, Native Preview and SDK requirements and the absence of a legacy fallback.

## 7. Combined milestone acceptance

- [x] 7.1 Run the isolated one/four-consumer matrix using all three provider operations across A and B. Repeat after interactive enrichment, unopened disk edits and reversals, referenced edits under both triggers, configuration changes, eviction and restart. Wait for fresh Problems before querying. Check stale cancellation and zero warm passes or independent clears on every stable view.
- [x] 7.2 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm exec openspec validate --all --strict`, `git diff --check` and `pnpm test`. Confirm isolated hosts, installed artifact and CLI parity ran. Record failures and skips separately.
- [x] 7.3 Orchestrator — repeat 2.3 on the final revision and run `pnpm perf:compare --base <semantic-base-sha> template edit large large-edit large-member` with six alternating pairs. Report medians, MAD, warm p95, work, transfers and logical retention, repeat noisy regressions and explain remaining gaps. Keep the public-session batch control distinct from production time to Problems.
- [x] 7.4 Cross-check each #8 criterion against the installed and development-host evidence, review the final diff with #49, #70 and #71, and verify documentation and parity claims reflect only demonstrated behavior.

## 8. Implementation review

- [x] 8.1 Address [finding 3](review.md#3-custom-event-hover-presents-cem-documentation-as-a-checker-type). Resolve dispatch types with the current checker for both hover and completion. Verify conflicting JSDoc, documentation alone and typed custom events in eager and lazy core sessions and the real Extension Host.
- [x] 8.2 Address [finding 4](review.md#4-the-installed-native-tag-assertion-rejects-vs-codes-markdown-escaping). Check native tag signature, exact range and escaped documentation in the installed VSIX. Run packaging and the standard suite.

## 9. Editor regressions

- [x] 9.1 Verify installed nested tagged templates inside callbacks, host expressions in attributes, deeper substitutions and return to outer markup in all four source modes.
- [x] 9.2 Resolve publication targets by tracked URI. Test same-path virtual models, version rejection, missed model change recovery and save deferral in the Extension Host.
- [x] 9.3 Separate incomplete display from project acceptance. Test valid sibling diagnostics, obsolete entry removal, shared input rejection, unchanged coverage and recovery. Verify CLI parity and the installed package.

## 10. HTML navigation to JSDoc

- [x] 10.1 Capture exact named JSDoc and dispatch locations with inheritance and snapshot invalidation checks.
- [x] 10.2 Resolve HTML definitions in eager and lazy core sessions. Cover aliases, documentation-only bindings, slots, inherited and multiple targets, code precedence and negative controls.
- [x] 10.3 Map all verified links in VS Code. Verify the development host and installed VSIX, update guides and repeat performance checks.
