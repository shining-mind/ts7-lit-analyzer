## Context

The supplied discovery context serializes refreshes of its leased base. The TypeScript client can retain already loaded sources during successor acquisition. Public file metadata lacks a content version.

## Decisions

On the first refresh, request the previous program's library inputs through the public Program API before acquiring the next snapshot. Limit work to library candidates and drain bounded groups on failure or cancellation. Do not fetch them on initial admission. A program-local optimization marker can skip redundant preparation after verification. File naming or metadata can prioritize reads only. Keep the existing two-program source, metadata, membership, config and edge checks. The SDK can reuse or fetch each source. If it cannot reuse a source, correctness depends solely on ordinary reads. No private cache access, independent program, or cross-owner reuse.

## Risks and verification

Read order may add work when the successor changes configuration or the request is cancelled. Measure five fresh profiles per series twice and count transfers in a separate profile. Verify synchronized and stale inputs, ambient changes, replacement library text, configuration, DOM and iteration results, reconnects and cold admission. Shared host RSS and editor timings include other activity.
