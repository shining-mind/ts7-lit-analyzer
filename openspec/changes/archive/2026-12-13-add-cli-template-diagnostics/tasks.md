# Tasks

## 1. Command and project selection

- [x] 1.1 Pin `commander@14.0.3` in the CLI dependencies and `@commander-js/extra-typings@14.0.0` in its devDependencies. Update `pnpm-lock.yaml` and add `src/commander.d.ts` as shown in the design. Verify a frozen install and use `pnpm typecheck` to check inferred format choices and rejection of misspelled options in imports from `commander`.
- [x] 1.2 Implement strict argument parsing and help with Commander in `packages/analyzer-cli`. Move the built and packed version probes to `--version`. Verify empty module exports and status 0 for help and version outside a project. Check that help lists only `--no-color` for disabling color and that `opts().color` is a boolean, true by default and false with the flag. Assert status 2 and a single error report for `--noColor`, other unknown options and invalid formats.
- [x] 1.3 Resolve the nearest configuration or `--project` directory or file. Test nested configurations and working-directory-relative arguments. Assert exit 2 for a missing configuration or a project TS7 cannot open. Verify analysis continues when TS7 accepts an unknown option or recovers from malformed syntax.
- [x] 1.4 Expand explicit files, directories and quoted globs with `.` as the default. Test every supported extension, overlapping inputs, a file outside `src`, empty globs, declarations and dependency pruning. Verify stable order and no duplicate paths.

## 2. Shared analysis and process status

- [x] 2.1 Open one public core consumer session, validate admission and collect the selected scope with `projectSourcesOnly: true`. Test imported non-root admission, implicit filtering, explicit non-member rejection and empty selection. Pair a valid source with its imported `node_modules` file and assert exit 2, the dependency path on stderr and no template analysis. Verify the source alone still uses the dependency's component API.
- [x] 2.2 Analyze selected files sequentially through the template session. Compare results with direct core analysis for valid and invalid properties, boolean bindings and event listeners. Verify one session and no template reports from unselected files.
- [x] 2.3 Separate diagnostics, coverage issues and operational failures. Test exit codes 0, 1 and 2, issue-only and mixed results, stderr routing, a failure after an earlier diagnostic and awaited cleanup on both outcomes.
- [x] 2.4 Connect the built bin to analysis and document invocation and exit behavior in the README. Run the documented no-input and explicit-path examples against a configured fixture and verify equivalent results for no arguments and `.`.

## 3. Reports and parity evidence

- [x] 3.1 Map both UTF-16 endpoints once per diagnostic using a shared line index per file. Test CRLF, non-BMP text, repeated names, BOM handling against actual core results and an issue without a range.
- [x] 3.2 Implement `code`, `list`, `markdown` and `--no-color`. Exercise the built bin in each format and assert visible ranges, exact messages, rule IDs, summary counts, Markdown escaping and no ANSI escapes with colors disabled.
- [x] 3.3 Extend the existing baseline suite to compare the built CLI and public core on the installed real Lit counter fixture. Keep the legacy assertion unchanged. Verify one error at `6:4–6:9`, none on line 4 and the legacy column convention with `pnpm test:baseline` after the build.
- [x] 3.4 Update `docs/parity.md` and README examples with verified results, unsupported options and deliberate differences. Check that the CLI rows link to executable tests and the example commands reproduce the documented output.

## 4. Standalone distribution and verification

- [x] 4.1 Extend `tests/packaging.test.ts` to pack `commander` resolved from the CLI package and verify the installed CLI declares it as a production dependency. Use a configured offline consumer without `@commander-js/extra-typings`, a canonical Lit tag declaration and separate valid and invalid inputs. Invoke the installed bin from that consumer and assert version, streams, status and exact property span with `pnpm build` followed by `pnpm test:packaging`.
- [x] 4.2 Run `pnpm --filter @ts7-lit-analyzer/analyzer-cli test:smoke` independently of the legacy fixture, then `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm test`. Record any environment limitations separately from passing results.
- [x] 4.3 Compare the diff with both deltas and the accepted template, registry and parity-reporting scenarios. Verify the CLI imports only the public core for analysis, run `pnpm exec openspec validate --all --strict` and check `git diff --check`.
