# Review: recover-declaration-metadata

Date: 2026-12-17
Base: `0e54f73` plus the reviewed working-tree artifacts
Issues: [#81](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/81), [#6](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/6), [#62](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/62)

## Overall verdict

**No blocking findings remain in the reviewed implementation.** All three original specification findings and all seven implementation blockers have verified resolutions. The focused and full suites, real Native Preview host, public-API probes, static checks and repeated performance checks pass on the latest revision. No implementation files were changed during review.

## Original specification findings (resolved)

### [P1] Define precedence between preserved attribute documentation and current implementation configuration

`proposal.md:10` and `design.md:23-26` put explicit declaration documentation before supplementary evidence, but only define a current implementation's precedence over conflicting **CEM** facts. `specs/vscode-lit-analysis/spec.md:14-18` likewise covers an explicit `@attr` only without contrary runtime evidence.

A declaration can preserve `@attr appearance` while an alias-only build changes the installed Lit configuration to `variant-name` and leaves the declaration byte-identical. The current artifacts do not determine whether discovery exposes `appearance`, `variant-name`, both, or neither. Treating the documentation as final would publish stale runtime metadata; treating it only as prose would contradict the standalone documented-attribute requirement if applied too broadly.

**Fix:** Add an explicit precedence rule and discovery/registry scenario for documented attributes versus verified current configuration. Recommended: the verified effective runtime mapping wins, the displaced documented alias is suppressed, and the declaration's description and canonical source ranges remain available as documentation. If coexistence is intentional instead, specify that behavior and its compatibility rationale.

**Regression case:** Start with `@attr appearance` on a declared field and a matching installed decorator, then rebuild only JS with `attribute: 'variant-name'` while keeping `.d.ts` unchanged. Assert the exact completion, hover, definition and unknown-attribute outcomes in both lookup orders and both hosts. Include a documented attribute with no declared field as a control.

### [P1] Specify whether CEM bindings survive an uninterpretable installed implementation

`design.md:25` requires first-demand validation against a resolvable implementation, while `design.md:34` leaves affected evidence incomplete for unsupported transforms and unresolved converters. `specs/ts7-component-discovery/spec.md:22-32` accepts a uniquely linked CEM mapping when no implementation or contrary evidence is available, but does not cover an implementation that exists and cannot be parsed or read. The phrase "leave contested facts incomplete" does not say whether the CEM-backed **name** remains usable or is withheld.

This branch will be common for unsupported decorator transforms, opaque bundles, denied reads and resource-limit failures. Implementations can therefore either trust potentially stale CEM bindings or discard useful manifest-only hints while both claiming compliance.

**Fix:** Define the outcome separately for (1) no resolved implementation, (2) a resolved but unavailable or unsupported implementation, and (3) a verified contradictory implementation. State independently what happens to the alias, documentation, conversion and coverage issue. The conservative reading consistent with the freshness goal is to retain declarations and prose but withhold the mutable CEM binding in case 2; if case 2 intentionally falls back to manifest hints, make that unverified-freshness contract explicit.

**Regression case:** Use the same valid CEM and declaration with no JS, unsupported standard-decorator JS, a denied JS read, and verified contradictory JS. Assert exact names and feature results, not only issue presence, plus recovery when the artifact becomes readable or is replaced.

### [P2] Add recovered implicit-name acceptance coverage

Issue #62 explicitly includes default names. The recovered-decorator scenario in `specs/ts7-component-discovery/spec.md:38-42` checks an "effective name" without distinguishing an explicit alias from Lit's implicit lowercase name, and task 3.2 names aliases but no default-name case. The research correctly rejects guessing a lowercase name from a declaration alone; that makes proof of the implicit-name branch in supplementary JS especially important.

**Fix:** Add a supplementary-JS scenario for a verified `@property() readOnly` and `@property({attribute: true})` that produces exactly `readonly`, never `readOnly`, while retaining the declared property spelling and type. Reference it from task 3.2 and include the negative declaration-only control.

**Regression case:** Compile both configurations into declaration-backed packages and verify eager and lazy discovery, name completion and binding lookup. Include an explicit mixed-case alias as a control against unconditional lowercasing.

## Resolution of the specification findings

- **Field documentation versus current JS:** resolved in `design.md:23-32` and the new discovery, registry and editor scenarios. `tests/declaration-metadata.test.mjs:145-244` covers byte-identical declarations, both lookup orders, disabled/state mappings and standalone documentation; the real host repeats the rename and negative evidence.
- **CEM with an uninterpretable implementation:** resolved by the explicit evidence table in `design.md:34-46` and the corresponding spec scenarios. Tests distinguish confirmed absence, blocked candidates and contradictory implementations.
- **Recovered implicit names:** resolved in `design.md:54` and `tests/declaration-metadata.test.mjs:367-408`, which cover `@property()`, `attribute: true`, an exact mixed-case alias and the declaration-only control in eager and lazy modes.

## Specification validation

- `pnpm exec openspec validate recover-declaration-metadata --strict` — passed on the reviewed revision; schema validation does not resolve behavioral gaps.
- Compared the proposal and all eight capability deltas with the accepted specifications, issues #81/#6/#62 and pinned legacy source at `a518bf7c84ac338a7e8ab3db9dad006c06144426`.
- The intentional legacy difference is documented in `docs/parity.md:105-110` and the recovery study: a declaration property alone supplies no HTML attribute. No legacy editor session was claimed or repeated for this specification review.

## Implementation blockers

### [P1] Restore checker-backed processing for supported on-disk implementations

`packages/cem-analyzer-ts7/src/session/snapshot-factory.ts:140-141`, `:164-165` and `:222-223` fall back to `configuration.isVirtualFile(path)` whenever the context is not server-supplied. Consequently, ordinary spawned discovery no longer sets `implementationFileName` for an on-disk JS sibling in `module-graph.ts:304-309`. It uses the narrower supplementary syntax reader instead of the established checker-backed strategy, even for implementation forms that were already supported.

A paired probe used the same declaration-backed package with an actual JS `@property({type: String, attribute: 'appearance'})` decorator:

- Base `0e54f73`: attributes `['appearance']`, configurations `['variant']`, no issues.
- Candidate: attributes `[]`, no recovered configuration and no issue.

This is a regression, not an intentional unsupported supplementary-transform case. It also invalidates the interpretation of lower checker cost in the performance comparison as a pure improvement.

**Fix:** Recover the alias through the same checker-backed strategy in a supplementary JS Program rather than the parallel syntax-only reader. Do not expand or replace the canonical consumer Program, whether it is spawned or supplied by Native Preview. Transfer only serializable framework facts into the consumer view; declaration types and assignability remain on the consumer snapshot.

**Regression case:** Add eager and lazy dual-package fixtures with `.d.ts` plus on-disk JS source decorators, assert the alias and checker-backed configuration, and compare behavior with the base without adding those JS files to the consumer Program. Keep declaration-only and JS-only controls for their respective paths.

**Resolution: verified.** `snapshot-factory.ts` now excludes on-disk implementations from consumer pairing, while `recovery/program.ts:20-61` builds and disposes an isolated checker-backed JS snapshot. `recovery/recovery.ts:411-428` merges only detached facts. The eager/lazy source-decorator tests at `tests/declaration-metadata.test.mjs:973-1010` recover `appearance`, preserve disabled/state outcomes and run with unrelated imports. The real Native Preview matrix repeats this case and asserts that consumer dependency inputs remain only `.d.ts` files. The metadata driver observed one temporary Program, one TS7 client and disposal before warm queries.

### [P1] Do not turn CEM omissions into proven unknown attributes

`packages/cem-analyzer-ts7/src/recovery/bindings.ts:104-133` can accept an individual manifest alias while neither that branch nor `:191-200` marks the remaining attribute coverage incomplete. When resolution proves that JS is absent, an empty, partial, missing or malformed CEM therefore leaves `AnalysisCapability.attributes` complete.

A public-core probe with a valid partial CEM, no runtime JS, a `mystery` attribute and `no-unknown-attribute: 'warn'` produced `no-unknown-attribute` on every receiver, no analysis issue and `analysis.incomplete === 0`. This directly violates `specs/ts7-component-discovery/spec.md:20`: omissions must not establish complete coverage. It is an in-scope false-positive gap rather than a claim that the base already had a CEM adapter.

**Fix:** Track fact acceptance separately from coverage. Manifest-only evidence may confirm its own names, but unknown-name absence requires independently proven complete effective coverage. Preserve the confirmed alias and its unknown-conversion result while marking the unresolved remainder incomplete.

**Regression case:** With no implementation, exercise valid partial, missing and malformed CEMs with the unknown-attribute rule both enabled and disabled. Assert exact known-name features, no speculative unknown-name diagnostic, and a separate incomplete issue. Add a fully verified implementation control where absence is proven.

**Resolution: verified.** `recovery/bindings.ts:24-25` and `:158-164` now separate accepted facts from incomplete remaining coverage. The eager/lazy cases at `tests/declaration-metadata.test.mjs:1097-1171` exercise valid, empty, malformed and missing manifests with the rule both enabled and disabled: no speculative unknown-name diagnostic is emitted, `attribute-metadata-unavailable` is present, and confirmed names remain usable.

### [P1] Recover registrations from separate runtime modules and supported CEM entries

Two required registration paths are absent:

- `packages/cem-analyzer-ts7/src/recovery/recovery.ts:311-320` follows a declaration side effect only when its target declaration contains `HTMLElementTagNameMap`. A separate `bootstrap.js` that imports a declared class and calls `customElements.define('x-direct', Direct)` is skipped precisely when registration evidence is missing. The probe returned no `x-direct` record.
- `packages/cem-analyzer-ts7/src/recovery/manifest.ts:31-46` indexes only module declarations for field hints and ignores `tagName`, `customElement` and `custom-element-definition` exports. A valid CEM-only registration for a declared `Direct` class likewise returned no `x-direct` record.

The first is a gap against supported supplementary runtime registration; the second is a gap against declaration-backed registration evidence and the CEM adapter's role. Neither is a regression claim about the base, which lacked these recovery providers.

**Fix:** Resolve a runtime registrar's imported receiver to the canonical declaration without requiring a tag map, and parse supported CEM registration/export evidence with package, module, export and owner validation. Keep declaration-map entries and existing in-program registration precedence intact.

**Regression case:** Cover (1) a bootstrap module with no tag map registering an imported class and (2) a declaration-only package whose CEM supplies the same registration. Verify eager and lazy lookup, canonical member types and removal/invalidation in both cases.

**Resolution: verified.** `recovery/recovery.ts:323-345` follows separate side-effect modules without requiring a tag map, and `recovery/manifest.ts:35-99` validates unique class tags and definition exports. `tests/declaration-metadata.test.mjs:1013-1094` covers bootstrap, tag and export registration in both modes, including canonical member types and removal followed by a fresh-discovery control.

### [P2] Preserve standalone attributes supplied by CEM

`packages/cem-analyzer-ts7/src/recovery/manifest.ts:105-109` sends every CEM attribute through `add`, but `add` at `:66` rejects an absent `fieldName`. Thus a valid standalone documented attribute is discarded even though `design.md:24` explicitly allows it and prohibits manufacturing a field.

The declaration-only probe added `{name: 'standalone', description: 'Standalone only'}` to a valid CEM. The record contained only `appearance`; `standalone` was absent.

**Fix:** Carry standalone CEM attributes independently of field hints, including description, provenance and coverage. Do not create a member, checker reference or property definition target.

**Regression case:** Verify ordinary-name completion, documentation and incomplete conversion for a standalone CEM attribute in both modes, plus the absence of an invented field or semantic type.

**Resolution: verified.** `recovery/manifest.ts:162-179` retains standalone attributes and `recovery/bindings.ts:170-184` publishes them independently of fields. The tests at `tests/declaration-metadata.test.mjs:1097-1171` verify completion, documentation, incomplete conversion and the absence of an invented member, type or definition target in both modes.

### [P2] Withhold competing CEM and field-linked documentation aliases

The accepted CEM branch in `packages/cem-analyzer-ts7/src/recovery/bindings.ts:104-132` does not displace or conflict-check an existing field-linked `@attr`. The remaining attributes are then merged independently at `:149-189`.

With no implementation, CEM alias `cem-name`, and declaration documentation `@attr appearance` on the same `variant` field, the public record contained both `cem-name` and `appearance` mapped to `variant`. This contradicts the unique-winner policy in `design.md:26`; the base could expose only the documented name because it had no CEM provider.

**Fix:** Apply an explicit precedence rule or withhold the contested field bindings and mark them incomplete. Do not publish two independently active names when neither source is verified to displace the other. Preserve prose independently of the binding decision.

**Regression case:** Exercise conflicting CEM and field-linked documentation in both lookup orders and both modes. Assert exact active names, hover/definition behavior, unknown-name coverage and the standalone-documentation control.

**Resolution: verified.** `recovery/bindings.ts:119-157` detects the conflict, withholds the field binding and marks coverage incomplete; `:200-239` prevents a stale alias from being republished. `tests/declaration-metadata.test.mjs:1174-1216` checks both query orders, hover/definition rejection, unknown-name behavior and the independent standalone-documentation control in both modes.

### [P2] Keep Lit recognition out of the generic recovery orchestrator

`packages/cem-analyzer-ts7/src/recovery/recovery.ts` is presented as the general artifact-recovery and lifecycle coordinator, but it contains framework semantics itself: it identifies `LitElement` and accepted Lit module names at `:241-245`, threads a `lit` flag through ownership resolution, and hard-codes the Lit framework roots at `:367-373`. Its general `implementation()` path is supplied by `recovery/syntax.ts`, which directly imports Lit decorator readers at `:37-42` and recognizes Lit decorators at `:269-311`. `SnapshotFactory` constructs this concrete implementation unconditionally at `snapshot-factory.ts:1` and `:262-274`.

This does not put Lit policy into `analyzer-core`, `SnapshotSemantics`, handle storage or the neutral DTOs; those boundaries remain intact. The leak is inside the engine's supposedly general recovery layer: artifact identity, caching, invalidation and lease management are now coupled to one framework's declaration shapes and module names. Adding another framework or changing Lit origin proof would require editing the shared orchestrator rather than a strategy.

**Fix:** Split the responsibilities instead of adding more conditionals:

- Keep artifact access, package resolution, neutral CEM parsing, bounded traversal, cache/freshness and publication in framework-neutral recovery infrastructure.
- Inject neutral supplementary-fragment providers through the existing strategy composition boundary. Move Lit root filtering, `LitElement` origin proof, decorators and converter-option recognition into the Lit strategy/provider; move observed attributes and vanilla registration into the vanilla provider.
- Pass only framework-neutral fragments, provenance, issues and completeness back to the orchestrator. Avoid a reverse import from generic recovery into concrete strategies.

**Regression case:** Add a dependency-boundary test for the neutral recovery modules analogous to `test/snapshot-semantics.test.ts:13-45`, plus a non-Lit/custom-provider case proving that recovery orchestration works without loading or naming Lit. Keep equivalent Lit and vanilla behavioral fixtures to show that the split does not change recovered records.

**Resolution: verified.** Generic recovery now invokes supplied `FrameworkStrategy` instances and contains no Lit decorator, module or base-class recognition. Lit-specific identity and option handling lives in `strategies/lit.ts` and `lit-supplement.ts`; vanilla registration and observed attributes live in `strategies/vanilla.ts`. `packages/cem-analyzer-ts7/test/recovery.test.ts:8-40` rejects transitive concrete-strategy imports, and `:43-88` proves collection with a custom strategy plus snapshot disposal on success and failure. The Lit and vanilla behavioral fixtures pass in both modes. The neutral `SnapshotSemantics`, handles, DTOs and analyzer-core boundary remain unchanged and their boundary test still passes.

### [P1] Resolve supplementary built-in converter references at their lexical node

The new post-processing in `packages/cem-analyzer-ts7/src/strategies/lit.ts:189-216` caches a single decision per reference spelling and calls `checker.resolveName(..., file)` at `:203-212`. This checks the SourceFile scope rather than the scope of the option expression. `lit-supplement.ts:106-134` explicitly supports `this.properties` assignments inside class static blocks, so a block-local `String`, `Number`, `Boolean`, `Array` or `Object` can be invisible to that lookup. The option then remains `kind: 'reference'`, and `analyzer-core/src/template/semantics/conversion.ts:39` trusts its spelling solely because it is supplemental.

A public-core probe compiled a declaration-backed `Base` with:

```ts
static {
  const Number = class {};
  this.properties = {variant: {type: Number, attribute: 'appearance'}};
}
variant: 'compact' | 'wide' = 'wide';
```

The recovered configuration retained `type: {kind: 'reference', name: 'Number'}`. Each otherwise valid `appearance="compact"` received `no-incompatible-type-binding: Incompatible attribute value for 'appearance'`: eight diagnostics instead of the four independent bad property writes, with no incomplete-coverage issue. Thus a local non-built-in value authorizes a conversion and produces false positives, contrary to the lexical-scope requirement and the existing non-supplemental identity check at `conversion.ts:40-45`.

**Fix:** Resolve every option reference at the exact identifier node in the supplementary Program, not at the SourceFile and not once per spelling across scopes. Preserve a built-in only when that lookup has no local or alias symbol in the closed no-lib Program; otherwise serialize `unresolved`. Keep the attribute name and canonical member type usable while conversion-dependent checks and suggestions remain incomplete.

**Regression case:** In both modes, cover block-local shadowing of each supported built-in, an unshadowed built-in control and a same-spelling reference in two different scopes. Assert exact conversion issues, no false incompatible-attribute diagnostic, literal suggestions and preservation of the confirmed alias. Include the static-block assignment form that exposed the bug.

**Resolution: verified.** `lit-options.ts:80-120` now records the exact value node with each reference, and `lit.ts:208-215` checks that node independently with `getSymbolAtLocation`; there is no per-spelling cache. `tests/declaration-metadata.test.mjs:489-558` covers all five block-local constructors, an unshadowed String control, exact conversion issues, the sole independent property diagnostic, literal completion and alias navigation in both modes. `:560-574` also rejects an imported built-in alias. Repeating the original public-core probe now produces `type: {kind: 'unresolved'}`, four independent bad-property diagnostics instead of eight, four conversion-unavailable issues and the preserved `appearance` alias. The real Native Preview matrix independently reports `Verified shadowed converter in a static block`.

## CEM adapter acceptance (#6)

No additional blocking findings were identified against the issue #6 acceptance criteria.

- **Optional and safe input:** `recovery/manifest.ts:13-32` accepts only local schema 1.0.0 JSON from package metadata or explicit configuration. `recovery/artifacts.ts` enforces canonical-root containment, symlink checks, per-file and aggregate byte limits without evaluating package code or fetching remote resources. `tests/declaration-metadata.test.mjs:407-460` covers malformed, unsupported, oversized, missing, remote, escaping and explicit-path inputs and proves that unmatched members cannot be invented.
- **Canonical identity and checker boundary:** module, declaration, owner and inherited references are associated through the consumer graph and declarations. CEM type text cannot create a member or semantic reference; consumer member types and assignability remain on the canonical snapshot. Direct, re-exported, inherited, ambiguous-owner, private/protected and standalone-attribute cases pass in both modes.
- **Evidence and precedence:** `recovery/bindings.ts` keeps manifest provenance, unknown conversion and remaining coverage independent. Source discovery works without CEM; omitted source components, registrations and properties survive. Verified current aliases, `attribute: false`, state and deleted properties take precedence. The stale-registration regression at `tests/declaration-metadata.test.mjs:1173-1189` confirms that removing the runtime definition removes the record even when CEM still advertises it.
- **Freshness and failure behavior:** replacement, creation, removal and package redirection are observed separately from consumer Program membership and agree with fresh discovery. Missing JS permits unique CEM evidence with incomplete conversion/coverage; blocked or unsupported JS does not prove deletion or authorize stale bindings. No dependency project or new TS7 client is created.
- **Measurement contract:** `tests/performance/manifest.mjs` uses fresh alternating processes for lazy first completion and independent eager full indexing, checks the requested alias and its source after timing, and separately verifies exactly one additional read and parse with CEM. Results from the required 12-pair run are recorded below.

## JS/TS implementation comparison and required direction

**Recommendation: preserve the canonical consumer Program unchanged and use checker-backed supplementary JS Programs only for dependency metadata. Reuse the existing JS/TS strategies there instead of maintaining a second syntax-only component model. Never expand the canonical consumer TypeScript Program with supplementary roots.**

The existing research proves two relevant properties in `docs/research/2026-11-14-typescript-7-component-discovery.md:43-63` and `:114-137`: a JS-only Program supplies real checker semantics, and declarations remain authoritative when an implementation is also present. The second property justifies keeping all consumer-facing types and assignability on the unchanged consumer snapshot rather than transferring any handles from a supplementary Program.

A new public-discovery probe on the current compiled fixture compared three inputs:

1. TypeScript component sources.
2. Emitted JavaScript copied without any declarations.
3. The declarations together with explicit implementation JS roots.

For `Direct`, `Mixed`, `Documented` and `Reexported`, all three paths produced the same registrations, `appearance → variant` mappings, and `variant`/`hiddenValue`/`pending` configuration outcomes. This is direct evidence that one existing strategy can handle TS and supplementary JS semantics. The third arm is evidence of declaration authority only; it is **not** a recommendation to add JS roots to the consumer Program.

### Target architecture

- Keep the Native Preview/supplied consumer Program and its project identity, membership, declarations, expression types and assignability untouched.
- Create bounded, on-demand JS analysis Programs for the resolved dependency implementation closure where this simplifies recovery. Share them only when package instance, active conditions, compiler options and content prove that the semantic context is equivalent; do not create Programs per member or query.
- Run the existing checker-backed Lit/vanilla strategies in those JS Programs. Convert their output into serializable neutral fragments, provenance, ranges and issues before merging with the consumer registry.
- Never transfer a checker type, semantic reference, class shape or inheritance authority from a supplementary Program into the consumer snapshot. Consumer types and both operands of assignability still come from the consumer Program.
- Keep CEM parsing, package/artifact resolution, cache freshness and publication framework-neutral. This also addresses the recovery-orchestration boundary finding without a Lit AST interpreter.

No cross-Program type comparison is needed or permitted. For example, supplementary JS supplies only the serializable facts `appearance → variant` and `type: String`. The consumer's own `.d.ts` supplies `variant: 'compact' | 'wide'`, and the consumer checker compares the template expression with that declaration type on one consumer snapshot. Native type IDs and handles from the supplementary Program are never valid operands there.

This boundary also defines the limitation: if no declaration or existing consumer-program JS semantics can supply a member type, a supplementary JS Program cannot authorize that check. It must remain incomplete unless the existing JS-only discovery path has already put the implementation and consumer expressions in one Program. CEM type text and display strings are not a workaround.

### Specification and lifecycle impact

The earlier `design.md` and recovery study prohibited dependency projects. The revised `design.md:50-56`, discovery requirement and research now permit short-lived supplementary JS Programs while retaining the stronger prohibition on expanding the canonical consumer Program or opening a resident dependency project. That specification gap is resolved.

Supplementary Program construction and ownership have now been exercised through the real Native Preview connection. `recovery/program.ts` disposes each temporary snapshot on success and failure; the public cancellation test preserves the leased consumer view, and the metadata driver confirms disposal before warm queries. Native in-flight request cancellation remains intentionally unclaimed, consistent with `docs/component-registry.md:117`. Eviction, restart and package redirection retain canonical consumer handles and invalidate recovered facts independently.

### Verification required for the unified design

- Repeat the TS/JS-only equivalence fixture through public discovery and both hosts, including mixed inheritance, renamed exports and declaration-backed literal types.
- Assert unchanged consumer Program membership before and after recovery and no dependency template analysis. Verify that every consumer assignability operation uses only the consumer snapshot.
- Compare cold/warm latency, IPC, source fetches, supplementary Program counts and memory against the current base and the syntax-only candidate. Bound sharing and disposal across several dependencies and repeated consumers.
- Keep the CEM adapter and neutral artifact-resolution/invalidation infrastructure independent of the framework strategies.

## Performance and measurement follow-up

The earlier syntax-only candidate completed all seven requested scenarios without a latency regression signal. Examples were `template.coldTotal` -13.95%, `eager.coldTotal` -15.50%, `lazy.coldTotal` -18.25%, `large.coldTotal` -20.99%, and `large-member.updateAndQuery` -34.99%. Those measurements did not excuse its checker-supported behavior regression.

The revised checker-backed implementation also completed the same paired comparison without a latency regression signal. Paired changes included `template.coldTotal` -12.86%, `eager.coldTotal` -12.15%, `lazy.coldTotal` -11.26%, `large.coldTotal` -13.35%, and `large-member.updateAndQuery` -33.79%. Warm changes remained below the investigation thresholds. Cold RPC counts increased with the supplementary checker work (`large.firstAnalysis` 270 → 386, `eager.firstCollect` 123 → 168, `lazy.firstScope` 94 → 148), while source fetches and received bytes decreased. This is sustained counter growth to keep visible, but it is explained by the explicitly required temporary Program and is not accompanied by a latency or warm-cache regression.

After the converter-identity fix, the repeated `eager lazy large` comparison again showed no latency regression: `eager.coldTotal` -12.23%, `lazy.coldTotal` -11.18% and `large.coldTotal` -14.07%. RPC counts were stable relative to the preceding revision (`large.firstAnalysis` 270 → 385 against the base), and warm operations remained below the investigation thresholds. The metadata driver again observed one disposed supplementary Program, one client and zero additional warm work.

The revised metadata driver observed five artifact reads/four parses without CEM and six/five with CEM, one temporary Program shared across four consumers, one TS7 client, and zero additional reads, parses or template passes during warm queries. Every temporary snapshot was disposed before those queries. The resource trial reported zero remaining native children after four scenario groups; this single instrumented series is not a leak proof or a paired timing claim.

**Measurement gap resolved:** `tests/performance/metadata.mjs:19-49` now instruments actual API snapshot creation and created Programs, distinguishes consumer and all-JS supplementary roots, tracks TS7 clients and checks supplementary leases directly instead of inferring project creation from result IDs.

For issue #6, `node tests/performance/manifest.mjs --pairs 12 --json` completed all four comparisons with their correctness and counter assertions. With installed JS, first completion changed by +0.48 ms (+0.38%) and full indexing by -0.45 ms (-0.39%); `appearance` was confirmed in both arms. With declarations only, first completion changed by +1.20 ms (+1.00%) and full indexing by -0.56 ms (-0.52%); the response without CEM lacked the requested alias, while CEM supplied it with manifest provenance. Every CEM arm added exactly one read and one parse. These small paired differences do not establish a consistent speedup, and the declaration-only arm intentionally includes new correct coverage.

## Implementation verification

Passed on the revised working tree:

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm exec openspec validate --all --strict`, and `git diff --check`.
- `node --test tests/declaration-metadata.test.mjs` — 39 tests passed, including all seven blocker regressions and the imported built-in alias control.
- `node --test packages/cem-analyzer-ts7/test/recovery.test.ts packages/cem-analyzer-ts7/test/snapshot-semantics.test.ts` — 5 tests passed, covering neutral recovery imports, custom strategies, disposal and neutral snapshot semantics.
- Full `pnpm test` with the pinned Native Preview archive — all workspace, baseline, discovery, registry, packaging and end-to-end checks passed, including installed VSIX and both metadata host matrices. The latest host run verified the shadowed static-block converter, source decorators, JS-only renames, disabled mappings, restoration and declaration-only consumer membership. The legacy baseline retained its three established skips.
- `pnpm perf:compare --base 0e54f73 template edit eager lazy large large-edit large-member` — completed with the revised results summarized above. After the converter fix, `pnpm perf:compare --base 0e54f73 eager lazy large` and `node tests/performance/metadata.mjs` also passed with the results summarized above.
- `node tests/performance/metadata.mjs --resources <temporary-json>` — correctness, Program/client counts, disposal and warm-counter assertions passed; the temporary output was removed after review.
- `node tests/performance/manifest.mjs --pairs 12 --json` — all first-completion/full-index correctness and counter assertions passed for installed JS and declarations alone; results are summarized above and raw output was kept outside Git.

The converter blocker and its resolution come from an additional temporary-package probe through the public core API. Issue #6 was also checked against every acceptance criterion in the current issue body. No expected result was weakened to fit the implementation, and only this review artifact was edited.
