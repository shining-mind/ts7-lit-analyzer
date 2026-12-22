# Tasks

[Issue #7](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/7). Only the orchestrator runs performance checks, serially without competing builds or tests. Keep raw measurements outside version control.

## 1. Capture the baseline

- [x] 1.1 Before runtime changes, the orchestrator records the starting SHA, confirms the pinned toolchain and runs `pnpm perf:setup` and `pnpm perf template large cli cli-scope`. Retain default findings, counts and timings to compare against the same selection.
- [x] 1.2 Add isolated comparisons in the root legacy suite and document observed behavior in `docs/parity.md`. Verify direct and inherited plugin settings, nested invocation, explicit overrides, suppression, quiet warning budgets, early termination and report files with the pinned command. Keep the legacy installation out of CLI smoke tests.
- [x] 1.3 Reproduce the TS7 configuration experiment in a clean fixture. Verify compilation with an uninstalled named entry, raw options vs normalized names, array replacement and which file declares custom data. Check package bases, array inheritance and nested invocation.

## 2. Configure a standalone invocation

- [x] 2.1 Resolve the selected project's effective analyzer entry as data. Test JSONC, relative and package bases, unrelated plugins, both plugin names, duplicate entries, cyclic inheritance, recoverable compiler diagnostics and help/version in isolation. Document the tsconfig-only convention and migration notice.
- [x] 2.2 Normalize strict profiles, aliases, legacy levels and rule overrides. Test explicit false, omitted flags, repeated dotted flags, each skip alias, invalid inputs, config and flag conflicts, unsupported Closure, CSS and editor options. Verify messages identify the setting and return 2. Add a migration table with exact spellings.
- [x] 2.3 Pass tags and normalized policy into the shared core session. Verify wrapped tags, canonical imports, HTML suppression and CSS document classification against direct API results. Test disablement separately from clean analysis with and without CI enforcement. Update help and runnable configuration examples.

## 3. Supply custom HTML evidence

- [x] 3.1 Add immutable session options for normalized HTML names and scopes. Cover tag, attribute and event rules in eager and lazy fixtures, plus mutable caller input, concurrent sessions, suppression, real aliases, listener checks and missing semantic evidence. Document the public option and its limits in the core README.
- [x] 3.2 Implement finite choices and boolean presence in core semantics and existing rules. Test literal acceptance and rejection, referenced sets, same-scope conflicts, dynamic values, precedence, rule disabling and original UTF-16 ranges. Check that global names never create registry or checker facts. Cover review findings 1 and 2 in both discovery modes. Assert exact diagnostic and issue counts for permitted unions, broad strings, bad literals, opaque directives and independent mixed alternatives. Compare global and local finite sets, both directions of open and finite definitions, an unrelated element and stronger platform and component constraints.
- [x] 3.3 Load and validate inline, file and mixed HTML Data 1 and 1.1 inputs in the CLI. Cover declaring-file paths, tag-local and global names, event derivation, invalid names, versions, references and missing files. Verify CLI findings and issues match direct core calls. Add working examples and limitations to the CLI guide. Run the finite-value matrix through the CLI with and without `--fail-on-incomplete`. Compare counts, codes, ranges and statuses with the specified outcomes. Reproduce the global and local collisions with the pinned legacy command.

## 4. Control policy and reporting

- [x] 4.1 Implement independent warning and coverage policies plus quiet presentation. Check limits -1, 0, equality, overflow and bad input. Exercise mixed suppressed diagnostics and incomplete coverage across all formats. Document the exit table, quiet difference and strict CI invocation.
- [x] 4.2 Implement file-boundary early termination on one shared project. Extend the session observer to preserve configured options and count real checks. Test default one-batch behavior, a failure in the first or middle file, full success, metadata supplied by later files, an invalid late selection, provider failure and exactly-once disposal. Compare the checked prefix with full analysis. Document what may still be read.
- [x] 4.3 Add single-destination reporting and operational logging. Test stdout and stderr separation, replacement, cleanup, unreadable sources, alias protection, injected late failures, all logging levels and debug precedence. Check ANSI-free files, Markdown escaping, CRLF and non-BMP locations. Document flags and unsupported legacy spellings. For review finding 3, record the full protected input set and test canonical path and physical identity checks before writing and replacing, including a changed destination before publication.
- [x] 4.4 Run the migration guide commands in fixtures and link evidence from the parity matrix. Verify legacy gaps, intentional differences, coverage controls and unsupported options are accurately described, including the absence of plugin execution and Closure support. Add the `@ready` and `@Ready` comparison with the rule enabled and verify both outcomes against the documented case policy.

## 5. Verify distribution and integration

- [x] 5.1 Extend the offline packed consumer test with the installed command, inherited settings, independent core comparison, CI output and failure preservation. Verify the production graph needs no workspace, legacy plugin, VS Code or test-only dependency. Check public exports and bin version remain unchanged. Exercise each protected file category with direct, normalized, symlink and hard-link destinations where supported. Verify status 2, original bytes and links, early stop, successful atomic replacement of a distinct report and cleanup after rejection.
- [x] 5.2 Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `git diff --check` and `pnpm exec openspec validate --all --strict`. Report packaging, default CLI/editor parity, actual skips and any unavailable checks separately.
- [x] 5.3 The orchestrator repeats the baseline and runs `pnpm perf:compare --base <starting-sha> template large` with identical harness and lockfile. If a CLI dependency changes the lockfile, isolate comparable core revisions with identical dependencies and separately exercise both installed CLIs. Compare default, configured and fail-fast CLI runs on clean and early-error inputs. Verify checked counts, no extra checker, no later template passes after a stop and investigate regressions before acceptance.

## 6. Verify implementation review fixes

- [x] 6.1 Finding 4. Preserve custom literal casing in both discovery modes and compare static and expression values against the pinned legacy CLI. Keep built-in HTML keyword matching ASCII case-insensitive and document the distinction.
- [x] 6.2 Finding 5. Retain the incomplete check for unresolved component options with absent, finite or boolean custom data. Verify eager and lazy diagnostics and CLI coverage policy.
- [x] 6.3 Finding 6. Reject unresolved relative and package bases before analysis, including nested and ordered bases and unexported subpaths. Verify status 2, the declaring file and reference, report preservation and unrelated recoverable compiler diagnostics.
