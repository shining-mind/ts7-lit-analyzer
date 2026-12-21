## ADDED Requirements

### Requirement: Independent project responsiveness in VS Code

The Extension Development Host SHALL verify progress and validity using two independent configured projects on a real connection.

#### Scenario: B responds before A drains

- **WHEN** a real hover result in A is withheld after native completion and its token is cancelled
- **THEN** a current hover and completion and a fresh scheduled diagnostic for B are verified before releasing A
- **AND** the driver reports first response and completion latency and peak live sessions separately from the ordinary editor measurements and the controlled hold

#### Scenario: Concurrent use of the shared client

- **WHEN** a canonical read on A overlaps an independent snapshot acquisition and query for B on the supported client
- **THEN** each result belongs to the expected project and releasing B's temporary snapshot leaves A usable
- **AND** the controlled provider case separately verifies cancellation before release, a finite baseline hold, and a fresh B diagnostic after an onType edit without another provider or an idle flush
