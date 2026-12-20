# Spec Delta

## ADDED Requirements

### Requirement: Isolated verification of mapped source locations

The server-backed core SHALL support checking a candidate location against the canonical declaration and supplied source text without adding that file to a program, opening a project or changing registry evidence. It SHALL return only host-independent location data for a unique corresponding declaration or named documentation target. This check MUST NOT produce semantic references or new component facts.

#### Scenario: An external base is available only as a declaration

- **WHEN** a caller verifies a mapped member of a base class whose original source lies outside the consumer program
- **THEN** the successful result identifies the full source declaration and its exact name within the supplied text
- **AND** registry and template queries retain the original declaration, component identities, checker types, generation and consumer membership

#### Scenario: Matching text has the wrong context

- **WHEN** the proposed position has the expected spelling but a different enclosing declaration, incompatible member kind or unrelated documentation tag
- **THEN** verification returns no replacement location and leaves the original target usable
- **AND** it does not search for an alternative by name

#### Scenario: External source lacks a clear owner

- **WHEN** the candidate is ambiguous, has invalid syntax affecting the target or cannot establish the enclosing owner
- **THEN** verification supplies no guessed span and does not change analysis coverage or start dependency discovery

#### Scenario: Verification finishes after disposal or cancellation

- **WHEN** a request loses its view, is cancelled, fails or finishes successfully while temporary syntax resources are leased
- **THEN** temporary resources are released exactly once and only a successful current request can return a replacement
- **AND** independent project readers continue using their own views without acquiring the mapped file
