# Custom Elements Manifest and first editor feedback

[#83](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/83) measured what a Custom Elements Manifest can supply before TypeScript finishes initializing.

## Findings

- Early loading moved the CEM parse ahead of file open. It supplied preliminary names before TypeScript 7 started. Verified completion and Problems results matched the current path, and TypeScript requests, source transfers and materialized nodes stayed the same. Time from editor launch to verified feedback did not improve.
- Material Web 2.5.0 provided 54 tag candidates, including the inherited `href` attribute on `md-filled-button`, and 59 distinct CSS custom-property names. This supports early name suggestions while verified discovery proceeds.
- In the isolated memory probe, the full preload retained about 1.31 MiB of V8 heap and 1.28 MiB of external storage above the control. Keeping only CSS property names retained about 51 KiB of extra V8 heap. Both read and parsed the same published JSON.
- In the small fixture, the manifest restored `appearance` when only declarations were installed. With JavaScript available, verified runtime evidence took precedence over stale metadata. Missing, malformed, partial, replaced and contradicted manifests preserved the expected verified results.

## Method

The baseline is `8211c88`. The editor used VS Code 1.140.0, Native Preview 1.0.2 and TypeScript 7.1.0-beta. Six alternating pairs per workload exercised a small control and Material Web with direct and barrel imports. Each project included an unused dependency. The driver verified completion text, replacement ranges and Problems, then checked a second consumer, an edit and warm completion.

The preload probe receives a known package directory and measures reading that manifest. Package selection is outside the measurement. It records preliminary candidates separately from verified editor answers. The independent memory probe uses twelve fresh processes per arm with a warm filesystem cache and forced GC. These samples do not establish peak Extension Host memory.

## Recommendation

Use the first validated TS7 program to show eligible manifest names and
descriptions while ordinary discovery continues. The production design uses
the program's import resolution and template extractor. The experiment found
no evidence that preloading can replace implementation verification or advance
the first correct Problems publication. See the [production proposal](../../openspec/changes/archive/2026-12-22-preload-editor-custom-elements-manifests/proposal.md).

## Reproduce

Run from the repository root with Node 26 and pnpm 12.14.0. Set `NATIVE_PREVIEW_VSIX` to the [pinned archive](../../packages/vscode-extension/README.md#native-preview-archive) for the editor comparisons.

```sh
pnpm install --frozen-lockfile
pnpm perf:setup
pnpm build
pnpm exec tsx tests/performance/manifest.ts --pairs 6
pnpm exec tsx tests/performance/cem-css-candidates.ts
pnpm exec tsx tests/performance/cem-startup.ts --pairs 6
pnpm exec tsx tests/performance/cem-startup.ts --preload early --pairs 6
pnpm exec tsx tests/performance/cem-startup.ts --preload css --pairs 6
pnpm exec tsx tests/performance/cem-preload-memory.ts
```

Select a workload with `--workload control`, `--workload material-direct` or `--workload material-barrel`. Two pairs check execution. Keep raw samples outside version control.
