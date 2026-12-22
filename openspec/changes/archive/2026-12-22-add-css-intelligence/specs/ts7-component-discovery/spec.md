## ADDED Requirements

### Requirement: Explicit indexing on a supplied program

Embedded discovery SHALL allow a lazy supplied program to request registration indexing explicitly without any collection roots. The index SHALL retain the existing registration and on-demand enrichment semantics. Ordinary empty collection requests MUST stay uninitialized.

#### Scenario: An existing program supplies only its registration index

- **WHEN** a host explicitly requests indexing with an empty collection scope on an existing configured program
- **THEN** registrations are discoverable before member collection and only requested receivers are enriched
- **AND** an index-only request cannot also include source roots or overlays
