## Context

The supplemental artifact reader uses one byte budget for package inputs, installed implementation files and CEMs. Material Web 2.5.0 exceeds the per-file threshold. Its CEM path is observed even when the file is rejected before parsing.

## Decisions

- Give manifest reads their own 32 MiB per-file and 128 MiB cumulative budgets. Each recovery context or editor preload lease owns its cumulative budget. Apply the remaining budget to the open file descriptor before allocating a buffer and reject a file that grows during reading. Retain the package boundary, access checks, file count budget and invalidation machinery.
- Keep an observation for each read purpose so a manifest read cannot make the same file eligible as an implementation input. Retain the original path for file watches and revalidation.
- Recheck open file type and length as part of the existing read. Invalid data and unreadable files remain missing evidence. The existing per-package parsed manifest cache and text release retain their lifecycle.

## Risks / Trade-offs

Large manifests can increase the one-time synchronous read and parse cost. Measure the published fixture in the editor separately from its CSS candidate projection. Early loading and candidate indexing remain separate experiments under #83.
