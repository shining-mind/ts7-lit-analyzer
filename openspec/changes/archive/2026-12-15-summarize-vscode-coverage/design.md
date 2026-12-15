# Design

## Context

See [the proposal](proposal.md) for the motivation. Today `ServerAnalysis.analyze` logs each registry issue after publishing. `LitProviders.publish` separately logs every template issue after checking document versions. It can return early without telling the caller. Interactive enrichment has a second publication path. The current module graph holds the missing specifier, but both discovery result builders retain it only in the message.

## Goals / Non-Goals

Keep one comparison per resident project across successful publications, including interactive refreshes. Preserve diagnostic delivery on every accepted run. Changes to analysis, scheduling, module resolution, CLI formatting and logging settings are outside this change.

## Decisions

1. **Carry structured evidence.** Add optional `moduleSpecifier` to the shared `AnalysisIssue` contract and populate it from the existing unresolved graph entry in both result builders. The registry already forwards issues. Extracting a specifier from prose would depend on punctuation and fail on embedded quotes. Preserve existing messages and avoid extra checker calls.
2. **Report after the entire project publication succeeds.** Have the provider confirm that every document version passed validation and publication succeeded. Only then compare and replace discovery and template history together using the final view and all template results. Apply this rule to scheduled and interactive publications. A single rejected document leaves both histories untouched, even when the candidate has no issues. Remove per-issue output from the provider.
3. **Compare within the project lifetime.** Keep one previous summary on the resident runtime. Clear it on full release, eviction and connection teardown. A per-session cache would forget every run because analysis calls `releaseSession` before reopening. A global map could accidentally retain closed projects.
4. **Compare contents independently of order.** Group by discovery or template origin and code. Compare sorted tuples of affected file, supplied range and unresolved specifier, retaining multiplicity. Use the template file when its issue lacks a file. Exclude revision, generation and timing data. Counts alone miss a replaced import. Report each changed group once, including transition to zero. A clean initial result needs no entry.
5. **Keep detail separate from metrics.** Reuse the two incomplete event names for summaries with project key, code and count. Label recovery explicitly. Send files, ranges and available missing specifiers through dedicated verbose events. On entry into detailed logging, the next accepted result must expose existing gaps even if the summary is unchanged. Preserve debug events and avoid formatting detailed output in normal mode. Never serialize whole issues, document text or ASTs to the log.

## Risks / Trade-offs

- Moving either endpoint of a range triggers one group update even when counts stay fixed. An edit outside the range stays quiet when it leaves all issue coordinates and other evidence unchanged.
- A failed publication can look like an empty issue list. Exercise dropped versions, cancellation and server replacement between two accepted runs.
- Detailed logs can reveal import paths. Document their visibility and test that normal summaries and instrumentation never include them.

## Migration Plan

The new field is optional. No persisted state changes. Ship the evidence and reporting together and revert them together if necessary.
