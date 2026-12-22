# How Material Web imports its own components

**Date:** 2026-12-14
**Status:** Verified import structure for `@material/web@2.5.0` at [`25ce097`](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/commit/25ce097c3191411a03a235a304d6c440e4b5eb85). The proposed lookup strategy for [#54](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/issues/54) remains unmeasured.

## Purpose and conclusions

Can an analyzer find the registration of a custom element by following imports from the module that renders it?

**All 50 static custom-element opening tags in 27 template modules had a direct side-effect import of the registration module.** Looking through additional importers recovered no extra static sites. These 50 occurrences use only seven distinct tags. This is a component library with a consistent import convention. Application entry points, lazy routes and global bootstrap code may behave differently.

## Probe environment and method

[The probe](./2026-12-14-material-web-imports-probes/imports.mjs) scans the 328 published JavaScript modules using the TypeScript parser and parses Lit HTML templates with parse5. It follows relative static imports and re-exports within the package. Registration targets come from literal `customElement` and `customElements.define` calls. The package manifest supplies the list of 54 public entry points for a separate count. The probe checks the direct side-effect imports against the original TypeScript embedded in the source maps. It excludes comments, documentation examples, CSS dependencies and nested interpolation bodies from the enclosing template. Nested templates count independently.

| Scope                                   | JS modules | Lit templates | Files with templates | Static custom-element sites |
| --------------------------------------- | ---------: | ------------: | -------------------: | --------------------------: |
| Public entries and runtime dependencies |        215 |           128 |                   49 |                          50 |
| Entire published package including labs |        328 |           150 |                   64 |                          50 |

The earlier [CLI study](./2026-12-13-material-cli-coverage.md) counted 219 TypeScript files in its production fixture. This probe follows emitted runtime imports. Neither count measures TS7 RPCs or performance.

The static sites use `md-focus-ring` (15), `md-ripple` (15), `md-elevation` (12), `md-divider` (3), `md-item` (3), `md-badge` (1) and `md-menu` (1). In `button/internal/button.ts`, imports on lines 7–8 register the elements rendered on lines 111–112.

### Why transitive imports matter

An application may use a single side-effect import. Within this package, `button/filled-button.js` reaches four manifest tags including its own, `common.js` reaches 29 (23 directly imported) and `all.js` reaches 44 (43 directly imported). Reachability identifies potential registrations. It does not prove execution on every route.

### Why looking upward needs care

Starting at `button/internal/button.js`, add each layer of importers and follow their forward imports. At depth three the search reaches `all.js`, covering almost the whole public runtime graph. This is a simulation over a fully known package graph. The available importers depend on the actual application program.

| Importer depth | Reachable JS modules | Manifest tags |
| -------------- | -------------------: | ------------: |
| 0              |                   16 |             2 |
| 1              |                   24 |             3 |
| 2              |                   36 |             8 |
| 3              |                  183 |            44 |

Five interpolated tag sites are separate from the 50 static sites. Three choose native HTML tags in list item, menu item and icon button. The two remaining templates use `this.fieldTag` in `select/internal/select.ts` and `textfield/internal/text-field.ts`. Each base class has two direct importers supplying different literals, `md-filled-field` and `md-outlined-field`. Each subclass directly imports its registration. The base module's forward graph contains neither target. Picking the first importer would invent a single answer for a polymorphic template.

## Implications for #54

Explore automatic lookup without user-supplied roots. Keep the host program, its checker and project-wide discovery semantics. Try the consumer's forward graph first. For an unresolved **static** tag, evaluate whether existing reverse edges can cheaply identify candidates. Keep a project-wide fallback for missing or ambiguous evidence, including registrations outside the importer chain. An incomplete reverse graph cannot establish absence or uniqueness. Preserve conflicts and avoid results that depend on which file the user opened first. Keep dynamic tag resolution separate from module reachability.

Compare the cost of obtaining reverse edges with direct project indexing before adopting this approach. Test a sibling bootstrap registration, two competing entry points, a barrel import, an unregistered tag and an unsaved registration change in a consumer project. This study measures import structure only. It establishes no general coverage rate or speedup.

## Reproduce

From the repository root with Node 26.12.1 and pnpm 12.14.0, using the existing fixture lockfiles (TypeScript 5.2.2 for syntax traversal and parse5 8.0.1 for HTML). The script strips CSS import attributes unsupported by that parser in experimental modules. It checks for parse errors and missing relative JS modules.

```sh
pnpm install --frozen-lockfile
pnpm perf:setup
node docs/research/2026-12-14-material-web-imports-probes/imports.mjs
node docs/research/2026-12-14-material-web-imports-probes/imports.mjs --sites
```

The optional site list reports the enclosing template's starting line in the published JavaScript. No build, CLI launch or source modification is needed.
