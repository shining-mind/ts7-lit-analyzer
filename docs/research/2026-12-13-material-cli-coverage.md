# Material Web binding coverage in the TS7 and legacy CLIs

**Date:** 2026-12-13
**Status:** The historical sections record the original [#24](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/24) run at [`25ce097`](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/commit/25ce097c3191411a03a235a304d6c440e4b5eb85). The 2026-12-14 update reports the results after the registry and template changes.

## Rerun on December 22, 2026

At [aa34e57](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/commit/aa34e57a7816d5d106a8fa9af207faa4dffb506c), TS7 caught all **696** injected consumer errors. Inside Material Web, both CLIs caught **143 of 166** mutations. The earlier DOM gaps closed. Both still missed every tested binding on interpolated tags.

| Matched errors                             |         TS7 |      Legacy | Legacy strict |
| ------------------------------------------ | ----------: | ----------: | ------------: |
| Consumer properties listed in the manifest |     370/370 |     370/370 |       370/370 |
| Additional Material properties             |       48/48 |        0/48 |          0/48 |
| Boolean attributes                         |     170/170 |      85/170 |        85/170 |
| Non-callable click handlers                |       54/54 |       54/54 |         54/54 |
| Inherited `.popover`                       |       54/54 |       54/54 |         54/54 |
| **Consumer total**                         | **696/696** | **563/696** |   **563/696** |
| Library bindings on Material tags          |       33/33 |       33/33 |         33/33 |
| Native HTML listeners                      |       81/81 |       81/81 |         81/81 |
| Native HTML properties                     |       11/11 |       11/11 |         11/11 |
| Native HTML Boolean attributes             |       18/18 |       18/18 |         18/18 |
| Interpolated tags                          |        0/23 |        0/23 |          0/23 |
| **Library total**                          | **143/166** | **143/166** |   **143/166** |

The [same probe](#reproduce) used Node 26.12.1, pnpm 12.14.0, Material Web 2.5.0 and Lit 3.3.2. TS7 used TypeScript 7.1.0-beta. Legacy used lit-analyzer 2.0.3 and TypeScript 5.2.2. Both ran with default Lit settings, plus a separate legacy `--strict` run. All three returned zero errors and status 0 on the 696 valid consumer controls. Legacy strict also emitted 133 warnings on each consumer set. The 133 missed errors involve four property names (`disabled`, `name`, `type` and `value`) and hyphenated Boolean attributes.

On the unmodified 219 production files, TS7 reported one error, two CSS warnings and 50 incomplete checks. Legacy reported 35 errors mentioning `Symbol(undefined)` and one warning. These counts do not establish defects in the library. Lit's `nothing` removes an ordinary attribute but writes `undefined` to a property. The [TS7 regression cases](../../tests/lit-rules.test.ts) distinguish these operations. Both tools already flagged `dialog.returnValue` at line 302 before the mutation. Both then reported the injected `Date`. Excluding that site gives **142/165** for each.

The [comparison script](2026-12-13-material-cli-coverage-probes/compare.mjs) now checks TS7 warning totals and includes interpolated tags in the list of misses. Only errors matching the expected rule and position count as hits. See the [independent VS Code comparison](2026-12-22-lit-editor.md) for editor results. The tables below describe the historical runs.

## Original results (2026-12-13)

How many deliberately introduced binding errors did each CLI catch in applications using Material Web and in the library's own templates?

- **Consumer templates.** TS7 caught 640 of 696 errors and legacy caught 563. TS7 recognized more properties from declarations and more boolean attributes. Neither CLI reported errors on the 696 valid controls.
- **Library templates.** TS7 caught 114 of 166 mutations and legacy caught 143. All 29 differences involved native HTML properties or boolean attributes. Both missed the 23 mutations on interpolated tags.

The counts cover selected binding kinds. The [companion import study](./2026-12-14-material-web-imports.md) examines how these templates reach component registrations.

### Update (2026-12-14)

At [`a98eccc`](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/commit/a98eccc), TS7 caught **642/642** invalid Material bindings and click handlers. It now diagnoses `?readonly` on both text fields. The isolated case exited 1 with `no-incompatible-type-binding`. All 54 remaining misses were inherited `.popover` properties, bringing the total to **642/696**. Legacy stayed at **563/696**. Both CLIs still reported zero errors on the valid controls.

The rerun used identical consumer cases and valid and invalid fixture files. Library results stayed at **114/166** for TS7 and **143/166** for legacy, including zero hits on the 23 interpolated positions for both.

## Probe environment and method

The [web components fixture](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/28dedc6afb9ec99aab8378118e9e84b9dde51411/tests/fixtures/webcomponents/package.json) used Material Web 2.5.0 and Lit 3.3.2. The CLI under test used TypeScript 7.1.0-beta. The [legacy fixture](../../tests/fixtures/legacy/package.json) used lit-analyzer 2.0.3 with TypeScript 5.2.2.

[run.mjs](./2026-12-13-material-cli-coverage-probes/run.mjs) runs the full comparison in five steps.

1. Restore Material Web from the published source maps and select its production files.
2. Generate consumer bindings and verify the property assignments with TypeScript.
3. Inspect the original templates and inject invalid values into separate copies.
4. Run TS7, legacy and legacy with `--strict` on each project. Each CLI receives `src` explicitly and emits Markdown with color disabled.
5. Call [compare.mjs](./2026-12-13-material-cli-coverage-probes/compare.mjs) to check the report totals and exit codes and match errors by file, line, column and rule. Warnings and incomplete analysis do not count as type errors.

## Consumer templates (2026-12-13)

The consumer generator imports all 54 published tags, including 11 Labs tags. It enumerates properties from the package manifest and declarations. Neither CLI receives the manifest as an analysis input. Of 541 candidate tag/property combinations, 67 are read-only and two are private. TypeScript verified successful assignment and a failing assignment with TS2322 for each remaining property.

Each test has a valid control. Boolean tests compare `true` with a number under the analyzers’ boolean-binding policy. Lit can coerce truthy values at runtime. Event tests cover callability only.

| Invalid binding                                                |         TS7 |      Legacy |
| -------------------------------------------------------------- | ----------: | ----------: |
| Writable properties listed in the manifest                     |     370/370 |     370/370 |
| Additional Material properties from declarations               |       48/48 |        0/48 |
| Boolean attributes                                             |     168/170 |      85/170 |
| Non-callable `@click`                                          |       54/54 |       54/54 |
| **Material properties, boolean attributes and click handlers** | **640/642** | **509/642** |
| Inherited `HTMLElement.popover`                                |        0/54 |       54/54 |
| **All cases**                                                  | **640/696** | **563/696** |

The separate `popover` row counts one DOM property on every tag. Material augments `HTMLElement` in `menu/internal/controllers/surfacePositionController.ts`. Legacy missed `.disabled` and `.name` on 15 tags each and `.type` and `.value` on nine tags each. All 85 boolean attribute misses in legacy have hyphenated names.

Both CLIs returned zero errors on all 696 valid controls. TS7 reported 56 unknown members on both the valid and invalid sets. Legacy strict mode produced the same errors as default mode and 133 additional warnings per set.

The generator isolates `?readonly=${12345}` on `md-filled-text-field` to check the CLI exit code. At the measured revision, TS7 reported `unknown-template-member` and exited 0. Legacy reported a type error and exited 1. The outlined field had the same gap. Both CLIs diagnosed the control cases `?readOnly` and `.readOnly`. Lit lowercases the default attribute name for `readOnly`, while the registry at that revision stored `readOnly` and [matched names exactly](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/blob/25ce097c3191411a03a235a304d6c440e4b5eb85/packages/analyzer-core/src/registry.ts#L94).

## Templates inside Material Web (2026-12-13)

The probe restores 328 TypeScript files from published source maps. TypeScript selects the 219 files reachable from the 54 entry points. This subset passes `tsc`. The analyzer finds 128 templates across 49 files.

The probe replaces property values with `new Date()` and boolean or listener expressions with `12345` in a copy. A second pass independently scans TypeScript template spans. It confirms the 143 core positions and tests 23 more bindings on interpolated tags in a second copy.

| Mutated position                                                        |         TS7 |      Legacy |
| ----------------------------------------------------------------------- | ----------: | ----------: |
| Known `md-*` tags, 12 properties, 13 boolean attributes and 8 listeners |       33/33 |       33/33 |
| Native HTML listeners                                                   |       81/81 |       81/81 |
| Native HTML properties                                                  |        0/11 |       11/11 |
| Native HTML boolean attributes                                          |        0/18 |       18/18 |
| Interpolated tags in `staticHtml`                                       |        0/23 |        0/23 |
| **All positions**                                                       | **114/166** | **143/166** |

The 29 differences involve `input` (18), `button` (5), `textarea` (4), `dialog` (1) and `div` (1). Legacy already reported an error at `dialog.returnValue` before mutation. The reported type changed to `Date`. Excluding that position gives 114/165 versus 142/165.

On the unmodified subset, TS7 reported zero errors and 365 incomplete-analysis issues. These include 165 child bindings, 149 ordinary attributes, 29 unknown components or members, 12 static value uncertainties and 10 HTML parse issues. Multiple issues can affect the same template.

Legacy reported 35 errors and one warning. Of the 35 errors, 34 overlap unsupported ordinary attributes in TS7 and one overlaps `.returnValue`. All mention `Symbol(undefined)`. For example, `aria-disabled=${this.softDisabled || nothing}` in `button/internal/button.ts` uses Lit’s attribute removal sentinel. These diagnostics are not independently confirmed Material defects.

The wider 328-file set includes extra modules and test infrastructure with missing CSS and test declarations. TS7 reported zero errors and 443 issues there, legacy 55 errors and 89 warnings. The main comparison excludes that set.

## Related work

- [#4](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/4) covers default Lit attribute names and preservation of property names and aliases.
- [#5](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/5) covers native and inherited DOM members, ordinary attributes, converters and `nothing`.
- [#3](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/3) covers safe resolution of interpolated tag names and source mapping.

## Reproduce

Run from the repository root with Node 26 (tested on 26.12.1), pnpm 12.14.0 and Git. The [current probe](./2026-12-13-material-cli-coverage-probes/) uses Material Web from the reference project and TypeScript 5 from the optional historical project. Both installations use pinned lockfiles. To reproduce the historical run, use the measured revision with the [original probe directory](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/tree/28dedc6afb9ec99aab8378118e9e84b9dde51411/docs/research/2026-12-13-material-cli-coverage-probes) copied to the same relative path. In that checkout use `pnpm perf:setup` for the original fixtures. Running the probes on another revision measures that checkout and replaces the local output.

```sh
pnpm install --frozen-lockfile
pnpm fixtures:reference
pnpm fixtures:legacy
pnpm --filter @ts7-lit-analyzer/analyzer-cli... build
node docs/research/2026-12-13-material-cli-coverage-probes/run.mjs
```

To rebuild the summary from the saved reports without running the analyzers again, use the following command.

```sh
node docs/research/2026-12-13-material-cli-coverage-probes/compare.mjs
```

Open `summary.txt` and `inventory.txt` in the probe directory under `.test-projects/out/` for the totals. That directory also contains raw CLI reports, exit codes, compiler output and per-case data in `results.json`, `mutation-results.json` and `dynamic-results.json`. Generated sources, local dependency links and outputs are ignored by Git.
