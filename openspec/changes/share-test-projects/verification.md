# Reference project verification

The starting point is `740eeed` with package-owned Vitest suites. This change keeps the four workspace suite commands and the existing native test hosts. No analyzer, CLI or extension runtime behavior changes.

## Selection and fixtures

- The six package unit files appear once under the owning module or helper. Discovery's package contract and real timing session now appear in integration. The standalone unit run passed 45 cases. Production output inspection found no test files.
- The builder checks use TypeScript to reject invalid configuration and conflicting registrations. Separate roots preserve invalid metadata verbatim. The cleanup and path checks cover failed setup, traversal and a symlink to a second project.
- Generator checks cover an occupied destination, incompatible arguments, copied dependencies, project references, a declaration map and Material Web. Separate generation runs compiled the default, large and stress profiles and verified 250, 2,000 and 10,000 Search modules respectively.
- The CLI check and five `cli-catalog` samples verified both saved states with new processes. The template driver and two alternating pairs against HEAD also completed. Two pairs verify execution only.

## Editor observations

The [reproduction guide](../../../tests/README.md#choose-a-fixture) distinguishes controlled change notifications from external file replacements. The controlled replay holds a real computed hover, checks the response after invalidation and verifies current Problems and navigation. Duplicate notifications for the settled input must leave its revision unchanged. Timing data distinguishes the deliberate hold, provider waiting and execution, and each scheduled analysis. A retry without a queued event has no recorded queue wait.

During development, a first external replacement sometimes produced no observed event before the deadline. In other runs a workspace creation event caused both unchanged Search consumers to be checked as well as the two Catalog consumers. The workspace-level structural notification lacks the containing directory available on the narrower subscription. The extension conservatively invalidates residents in that case. These observations motivate [#103](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/103). They do not establish the cause of the original bulk-update delay.

After establishing observation of the closed declaration, both the controlled replay and the separate `LIT_CATALOG_ATOMIC=1` run passed on small and standard. Each burst produced one accepted analysis covering the two Catalog consumers. Both retained their document versions. Search retained its revision and the pending number hover was discarded. The final string hover, definition and exact CLI and editor findings agreed. OS delivery can still vary.

## Local checks

The first `pnpm test` run passed 1,288 of 1,289 Vitest cases and all 188 extension-host Mocha cases. The [existing CSS synchronization timeout](../migrate-tests-to-vitest/verification.md#local-verification-and-remaining-failure) also reproduced in isolation. The provider fixture now prepares the two CSS project directories separately and renames each into place before launching VS Code. This separates creation from the first observed edit on macOS, following the selective and consumer probes. Two consecutive focused runs passed with the original timeout and completion assertions. This evidence does not establish a general fix for synchronization.

The repeat `pnpm test` run passed all 1,289 Vitest cases, all 188 extension-host Mocha cases and the native scenarios, including the CSS case, offline CLI installation and the installed VSIX. The standard Catalog run cancelled an earlier attempt before checking any files and accepted the next one. This illustrates why the replay counts accepted analyses and records every attempt.

The package-only Catalog E2E and four manual historical comparisons passed. Build, typecheck, lint, formatting, strict OpenSpec validation and production output inspection passed. The hidden editor host omits focus-dependent suggestion acceptance.
