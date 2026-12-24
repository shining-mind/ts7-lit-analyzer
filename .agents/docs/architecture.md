# Architectural principles

## Choose where to make a change

Trace a failing case from the declaration through the binding to the host. Find the first incorrect fact or decision and add a regression case at that layer. Follow the relevant package instructions for entry points, restrictions and checks.

- **Missing or incorrect declaration evidence.** Start in [discovery](../../packages/cem-analyzer-ts7/AGENTS.md). Check the registration, inheritance and member access role. Never turn a consumer's use of a name into evidence that the component declares it.
- **Correct declaration, wrong interpretation.** Start in [core](../../packages/analyzer-core/AGENTS.md). Inspect target selection and expression types before changing a rule. For example, if hover shows the right getter type but a property write fails, check whether the binding selected the setter.
- **Correct shared result, wrong host behavior.** Check [CLI](../../packages/analyzer-cli/AGENTS.md) selection and reporting or [VS Code](../../packages/vscode-extension/AGENTS.md) scheduling and publication. Keep the binding decision independent of warning budgets, logging and editor settings.

## Preserve correctness

- **CLI and VS Code must report the same diagnostics for the same saved files in the same project when no explicit overrides apply.** Both hosts use core to resolve the shared project settings. Compare the full set of findings by file, rule ID, severity, message and original UTF-16 range before presentation filters. Scheduling, logging and exit policy must never change a rule decision.
- Use the captured TypeScript checker for both operands. Distinguish an unavailable type from an explicit `any`. Report incomplete coverage when evidence is missing. Never substitute a display string or hide the gap in a host.
- Compare incremental results with a fresh analysis of the same inputs. Measure work counts alongside latency to detect repeated traversal, import resolution and unrelated component collection.
- Keep dependencies one-way. Each host consumes core independently and discovery must work standalone. When existing code crosses a boundary, preserve its accepted contract and avoid extending the exception. Consult the [design history](../../docs/known-deviations.md) for the trade-offs behind these cases.

## Cross-package checks

Apply the following checks when a change affects both sides of a boundary.

### Imports and distribution

- Check both runtime and type imports. Consumers must resolve through declared exports without source paths or workspace aliases.
- Pin the same exact TypeScript runtime version in core and discovery. Keep pnpm workspace configuration at the repository boundary. Verify changed exports and dependencies with the [packed consumer and installed VSIX](tooling.md).

### Discovery and core

- Check standalone and embedded lifetimes separately. Changing roots or switching between eager and lazy collection must never transfer client ownership. Keep native TypeScript objects inside the embedded integration, out of root contracts, registry views and host responses.
- Keep the old context and registry view current until both replacements can be published synchronously. Check pending readers during cancellation, eviction and shutdown.
- Verify cache ownership and invalidation across projects and snapshots. An expired expression reference or an ineligible member reference must never reach the new checker.

### Core and hosts

- Keep the files selected for diagnostics, the scope of component discovery and the TypeScript program distinct. Check a selected consumer whose registration is supplied by an unselected file.
- Put CLI and VS Code comparisons in the [workspace parity suite](../../tests/cli-vscode-parity.test.ts). For shared diagnostic changes, run `pnpm test:parity` after building. Use a valid shared profile and wait for current editor results. Test unsaved edits, invalid configuration and [host-specific inputs](../../openspec/specs/vscode-lit-analysis/spec.md#scenario-settings-outside-the-editor-rule-profile) such as CLI-only custom HTML data separately.
