## MODIFIED Requirements

### Requirement: Freshness of external metadata inputs

The editor SHALL observe relevant supplemental inputs and missing candidates for resident consumers, including artifacts outside open tabs and the TS7 file set. It SHALL reconcile affected views under existing trigger and publication rules, reject superseded answers and release observations when no longer needed.

#### Scenario: An unopened dependency is rebuilt

- **WHEN** a JS-only rebuild changes an attribute alias while the consumer and its declaration stay unchanged
- **THEN** the next eligible reconciliation updates Problems, completion, hover and definitions consistently
- **AND** an earlier pending response cannot reintroduce the old alias or advance coverage history

#### Scenario: Two projects observe different package instances

- **WHEN** one linked dependency is redirected, or a previously missing manifest appears for one project
- **THEN** affected consumers refresh and a project with verified independent inputs retains current results
- **AND** the host never creates a resident dependency project to recover those facts

#### Scenario: Eviction and reconnect

- **WHEN** the last dependent view is evicted or the editor server restarts during a supplementary read
- **THEN** obsolete observers and pending publications cannot update the replacement view
- **AND** reopening the consumer uses current artifact evidence

#### Scenario: An installed artifact stops being verifiable and recovers

- **WHEN** a resident consumer's independently applicable CEM mapping remains while an installed module becomes unreadable or is replaced with unsupported output
- **THEN** the next eligible reconciliation retains the manifest name, withdraws unproven conversion features and reports remaining gaps without clearing independent property results
- **AND** after access is restored and a refresh is triggered, or supported JS replaces that module, current results reflect only the verified configuration and clear the resolved gap
- **AND** a late response from either earlier view cannot restore its names or update the accepted coverage history

#### Scenario: A temporary JS Program finishes or is superseded

- **WHEN** recovery uses the Native Preview connection to collect framework metadata
- **THEN** it releases the independent snapshot after success, failure or cancellation and retains the consumer identity, inputs and leases
- **AND** only current serializable evidence can be published
