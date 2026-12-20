# Design

## Context

[The proposal](proposal.md) follows #61 and #70. The extension's `reportCoverage` currently interprets every disappearing issue code as a repair. In a supplied program, `deriveLazyResult` takes unresolved imports from `state.graph` while component assembly can use the larger `indexGraph`. A closed file may still be indexed, reachable through another importer, or absent from both graphs. Template analysis produces one result per selected consumer, including clean files.

## Goals / Non-Goals

Keep the existing Output format and report only verified transitions. Preserve the current discovery and template selection policies. Avoid retaining closed documents, probing the filesystem, starting new analysis or changing the CLI.

## Decisions

1. **Use the scoped graph as evidence.** Supply an optional read-only collection of observed importer file names on the discovery result and corresponding registry view. Populate it for the supplied program from the modules used to derive unresolved imports, including modules whose imports now resolve. Keep it stable across enrichment of that graph. A tab list misses transitive importers. Program membership and the registration index overstate import coverage. Keep the data independent of timing and avoid additional native requests.
2. **Track owners separately from displayed locations.** Within each resident project's source and code group, keep the existing order-independent issue signature and the distinct owners of its gaps. For discovery use the canonical importer. For analysis use the enclosing result's file name even when an issue points elsewhere. Compare using the producer's file identities. A missing or ambiguous identity cannot prove recovery. Preserve ranges, specifiers, multiplicity and existing detail visibility.
3. **Compare consecutive fully accepted publications.** Both scheduled and interactive paths use `ServerAnalysis.publish`. Pass the final view's observation evidence and the complete accepted result list through this boundary. Replace both histories together, including silent removals. Never advance history on close itself, cancellation, failure, stale results, rejection or partial display. Preserve the existing runtime lifetime and reset on disposal, eviction or server replacement.
4. **Report only current groups and verified recovery.** Emit a changed nonempty group once. For a disappearing group, check every previous owner against the current source's observation set. Emit `count: 0, recovered: true` once if all were checked. Otherwise silently forget the group. Keeping an old signature would suppress a useful report on reopen. Keeping a cumulative list of departed owners would prevent a later repair of an observed group from being reported.

| Accepted transition                                              | Coverage Output                                           |
| ---------------------------------------------------------------- | --------------------------------------------------------- |
| Only B has a gap and leaves the check                            | Silent                                                    |
| B reopens with the same gap                                      | Count 1                                                   |
| A and B have the same code and B leaves the check                | Count 1 for A                                             |
| A's remaining gap clears while A stays checked                   | Count 0 with recovery                                     |
| A clears while B leaves the same group in a single publication   | Silent                                                    |
| A imports B and B closes with unchanged import and template gaps | Silent. Discovery retains B and template history drops B. |

## Risks / Trade-offs

- A graph can contain many modules. Reuse immutable file identities per graph and avoid building an extra membership index on every publication when no group disappears. Measure the large graph and the real host.
- A clean result and a lost observation both have zero issues. Test both against identical program membership and verify that an unrelated close cannot mask a genuine repair.
- Silent removal leaves the previous line in the Output log. Document that logs describe transitions and that Problems clears closed files independently. A later clean reopen must remain quiet.

## Migration Plan

Ship the optional evidence, host comparison and documentation together. Existing callers without observation evidence can still display gaps. Missing evidence cannot authorize a recovery. No state persists across sessions. Roll back the changes together if necessary.
