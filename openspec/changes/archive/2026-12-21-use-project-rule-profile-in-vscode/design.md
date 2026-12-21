# Design

## Context

The pinned TS7 client keeps only plugin names in normalized compiler options. A root configuration can omit the inherited entry entirely. The same program can supply the root and inherited configuration texts. The CLI already supports array replacement across JSONC configurations and uses rule normalization before opening a core session.

## Goals / Non-Goals

Provide one immutable effective rule profile for each accepted server project and avoid repeated configuration work while editing. Keep CLI flags, editor preferences, workspace trust, registry types and checker scope unchanged. This change does not add project-specific HTML data to the editor or implement plugin loading.

## Decisions

1. Share plugin selection, rule aliases, accepted level spellings and strict validation through a host-independent core entry. Use the existing JSONC parser. The CLI continues to select and protect its files, handle all of its options and apply explicit flags last. Duplicating the option table in the extension would allow rule IDs to drift.
2. Take configuration text from the owning TS7 lease, including the actual inherited files. For packages, observed package manifests and candidates can establish the extends edges. Never read profile settings from a manifest. Resolve inheritance in order and select the last explicitly provided plugin array, including an empty one. The order of files returned by the server alone cannot establish precedence. Reject uncertain resolution. Never evaluate package code or trust a file outside the program as the effective configuration.
3. Associate each candidate profile with its lease. Choose an immutable candidate rule session for the committed lease before running any of its checks. Accept a policy for diagnostic reuse and warning deduplication only at full publication. A superseded attempt cannot modify the previous session. A change to the profile invalidates prior diagnostic reuse for all open inputs in that project. Keep the existing registration and checker ownership model.
4. Ordinary observed source edits reuse a verified configuration. Use the saved configuration after TS7 synchronization. JSON editors do not contribute TypeScript overlays. Project association or configuration changes require fresh evidence. Features reuse the committed session. Count configuration work in debug observations.
5. The tested TS7 server can retain a previous program configuration text indefinitely after a plugin-data-only save, including after an ensured lease, loading the editor model and editing a consumer. The SDK's readConfigFile sees the current settings. For a configuration already in the current program, verify that read against the saved JSONC and compare all configuration data except this analyzer's plugin entry with the program. Only that entry may differ. Keep the same checker and program. A change to extends, a compiler setting or an unrelated plugin still requires ordinary synchronization. Preserve the verified choice across observed edits and recheck upon a new observation period.
6. Validation failure selects defaults for the entire profile and yields a concise Output warning scoped to the project. Suppress repeated warnings until the error changes or clears. A failure to acquire a current program still follows the existing synchronization path.

## Risks / Trade-offs

- When a user is typing invalid settings, default diagnostics can temporarily differ from the intended policy. Explicit feedback and automatic recovery make the active policy visible.
- An inherited file or exported base path can change without altering a plugin's name. Include the relevant inputs in observation and check the same operation against a fresh program.
- Retaining a prior rule result could mix profiles. Test changes with two consumers, delayed work and an unchanged neighboring project.
