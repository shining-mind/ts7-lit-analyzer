# Which Lit bindings does VS Code understand?

Both extensions checked a local counter and caught a type error on the Material Web button’s `.href` property. Only the TypeScript 7 Lit Extension caught the errors on `.value` and `?soft-disabled` in the same file. For separate evidence on responsiveness, see the [editor performance study](2026-12-21-performance-report.md).

## What we compared

On December 22, 2026 we ran four isolated VS Code 1.140.0 Extension Development Hosts on macOS arm64. Each opened the same two TypeScript files with Lit 3.3.2 and Material Web 2.5.0. The [project generator](2026-12-22-lit-editor-probes/run.mjs) sets TypeScript `strict: true` and leaves both Lit profiles at their defaults. Both enable `no-incompatible-type-binding` as an error. Word suggestions were off.

- **TS7** — [aa34e57](https://github.com/ts7-lit-analyzer/ts7-lit-analyzer/commit/aa34e57a7816d5d106a8fa9af207faa4dffb506c) and Native Preview 1.0.2. The server reported SDK 7.1.0-beta. The probe checked the active package path.
- **Legacy** — `runem.lit-plugin` 1.4.3 with the built-in TypeScript service. The tsserver log reported 6.0.3. We set `js/ts.experimental.useTsgo` to `false`. The [SDK check](2026-12-21-performance-probes/active-sdk.mjs) asserts that neither Native Preview nor the TS7 Lit extension is installed in this profile.
- **Controls** — Each service without a Lit extension. All four hosts reported TS2322 on `button.value = itemId` and resolved the property to `FormSubmitter.value: string`. Neither control reported Lit errors or returned the matching completions, hovers or definitions below.

These are comparisons of working editor configurations. The SDKs differ, so the experiment cannot isolate the effect of the analyzer alone.

## Local property

In the [extension example](../../packages/vscode-extension/MARKETPLACE.md#try-a-binding), `.count=${'bad'}` passes a string to a number field. Both extensions reported `no-incompatible-type-binding` over `count` on line 8, columns 24–29. TS7 used source `ts7-lit-analyzer`. Legacy included the rule in `lit-plugin(no-incompatible-type-binding)`. Both cleared the error after the unsaved correction to `.count=${2}`.

The [driver](2026-12-22-lit-editor-probes/driver.mjs) requested hover and definition at column 25. Both returned `number` and selected `count` on line 4, columns 3–8. After replacing `.count` with `.co` and invoking completion after the prefix, both offered to replace `co` with `count`, preserving the dot. All positions here are one-based, with exclusive ends.

## Installed button

The probe opens the following `buttons.ts` file. Line 7 uses a string for the property and a Boolean expression for the toggle. Line 10 tests the same `value` assignment outside a Lit template.

<!-- prettier-ignore -->
```ts
import {html} from 'lit';
import '@material/web/button/filled-button.js';
const itemId = 42;
const pendingRequests = 2;
html`<md-filled-button .value=${itemId}></md-filled-button>`;
html`<md-filled-button ?soft-disabled=${pendingRequests}></md-filled-button>`;
html`<md-filled-button .value=${String(itemId)} ?soft-disabled=${pendingRequests > 0}></md-filled-button>`;
html`<md-filled-button .href=${itemId}></md-filled-button>`;
const button = document.createElement('md-filled-button');
button.value = itemId;
```

| Request                                | TS7                                         | lit-plugin 1.4.3  |
| -------------------------------------- | ------------------------------------------- | ----------------- |
| Check `.value` on line 5               | Error at 5:25–30                            | No Lit diagnostic |
| Check `?soft-disabled` on line 6       | Error at 6:25–38                            | No Lit diagnostic |
| Check the corrected bindings on line 7 | No errors                                   | No errors         |
| Check `.href` on line 8                | Error at 8:25–29                            | Error at 8:25–29  |
| Hover at 5:26                          | `.value: string` and a description          | No hover          |
| Go to Definition at 5:26               | `value` in `form-submitter.d.ts` at 45:5–10 | No target         |
| Complete `.va` on line 5               | Replace `va` with `value`                   | No matching item  |

Both extensions suggested `.href` after `.hr`, showed its string type and opened `button.d.ts` at 28:5–9. Both TypeScript services also navigated from line 10 to the same `value` declaration in `form-submitter.d.ts`. This confirms that the classic project loaded the button’s declarations. The experiment does not establish why lit-plugin missed the binding.

The TS7 rule expects a Boolean, `null` or `undefined` for `?soft-disabled`. Lit itself can coerce a number at runtime.

## Reproduce

Use Node 26 (tested with 26.12.1), pnpm 12.14.0, a macOS arm64 desktop session, the [pinned Native Preview archive](../../packages/vscode-extension/README.md#native-preview-archive) and an unpacked copy of [lit-plugin](https://marketplace.visualstudio.com/items?itemName=runem.lit-plugin) 1.4.3. From the repository root, set both paths and run the probe.

```sh
export NATIVE_PREVIEW_VSIX=/absolute/path/to/native-preview-1.0.2.vsix
export LIT_LEGACY_EXTENSION=/absolute/path/to/runem.lit-plugin-1.4.3
pnpm install --frozen-lockfile
pnpm perf:setup
pnpm build
node --import tsx/esm docs/research/2026-12-22-lit-editor-probes/run.mjs
```

Each profile prints its SDK and provider results as JSON using zero-based VS Code ranges. The driver waits for TS2322 and, in the two Lit profiles, the counter diagnostic. It repeats diagnostics, hover and definition for `.value` after 3.5 seconds. The results were unchanged. It samples completion 700 ms after shortening each name. An empty result records that request only. The probe measures neither typing latency nor popup rendering.
