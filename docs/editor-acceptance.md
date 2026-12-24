# Test the VS Code extension manually

Use the [short pass](#short-pass) to check a candidate VSIX in a focused VS Code window. It covers diagnostics in two files, automatic suggestions, deletion and recovery without saving. Record each case as **pass**, **fail** or **blocked** and include any missing prerequisite.

## Prepare a disposable workspace

From the repository root, [build the VSIX](../packages/vscode-extension/README.md#build-a-vsix), then run these commands. Choose a new or empty directory outside the checkout.

```sh
pnpm perf:setup
pnpm editor:prepare ../lit-editor-standard --size 250 --catalog-errors
```

Setup builds the libraries. The second command copies the installed workspace offline. Keep the copied folder in place because its settings include an absolute SDK path.

1. In a temporary desktop VS Code profile, enable TypeScript Native Preview, install the candidate VSIX and disable competing Lit providers. Record the VSIX revision or checksum, OS and extension versions.
2. Open the **copied root**. Pin `apps/catalog/src/selection-preview.ts` and `selection-total.ts` side by side. These are **A** and **B** in the checklist.
3. [Verify the running SDK](../packages/vscode-extension/MARKETPLACE.md#enable-template-checks). If needed, select the copied `node_modules/typescript` SDK and restart the TypeScript server. Record the active version.
4. Open **View → Output → TypeScript 7 Lit Analyzer** and look for `server.ready`. If it is missing, [check the connection](../packages/vscode-extension/README.md#troubleshooting) before continuing.

Keep the copied workspace settings for the short pass. They enable `onType`, automatic suggestions and debug logging, and disable Auto Save, format on save and word suggestions.

### Reference workspace

After `pnpm fixtures:reference`, open [the checked-in workspace](../tests/fixtures/reference/README.md) directly and select its SDK in Native Preview. For an Extension Development Host, build the extension and launch **Reference workspace** with F5 from the repository root. The [launch task](../.vscode/tasks.json) prepares an isolated profile using the workspace's relative SDK path. Verify that Native Preview uses the local SDK in either case.

Inspect the compiled action in `packages/ui` and its project-reference consumer in `apps/references`. For a local preview run `pnpm --dir tests/fixtures/reference dev`. Select a card in each app and open and close the Offers dialog.

For edits use `pnpm editor:prepare ../lit-demo`. The offline copy has the same source and pinned dependencies by default. Use `--size` from 0 to 10,000 only to expand the unrelated Search graph. Add `--material` to exercise a large Material import graph in Search. Use `--catalog-errors` for the two initial errors in the checklist below. The Rules, Search, Buttons and Actions projects live under `apps/playground`.

For the shared change, replace `GenericCard<Product>` with `GenericCard<string>` in `packages/components/src/product-card.ts` in a fresh copy. Both Catalog and Offers should flag their item bindings. Playground must stay independent. The following Catalog-only change uses a different copy.

To reproduce the Catalog-only change, start from S1 below. Keep A and B unchanged, then replace `count = 0;` in `apps/catalog/src/counter.ts` with `count = '';` and save. B should clear and A should flag only the number on line 5. Hover shows `string` and F12 reaches the updated field. Restore the original field before continuing.

### Files and expected starting results

With default rules, expect one `no-incompatible-type-binding` error per open file in this table. The underline covers the property name.

| App                 | File in each app’s `src/` | Property  | Invalid value |
| ------------------- | ------------------------- | --------- | ------------- |
| `catalog`           | `selection-preview.ts`    | `count`   | `'bad'`       |
| `catalog`           | `selection-total.ts`      | `count`   | `'two'`       |
| `playground/search` | `filters.ts`              | `trigger` | `"invalid"`   |
| `playground/search` | `results.ts`              | `side`    | `"left"`      |

In Search, the Custom Elements Manifest supplies `badge-label` without its converter. Expect `attribute-conversion-unavailable` in Output separately from the two errors.

## Short pass

Inspect **Problems** across all files, filtering by source `ts7-lit-analyzer`. Wait for each final state before continuing. Use **Trigger Suggest** for explicit completion and **Go to Definition** (F12) for navigation. A vertical bar marks the caret in examples.

- [ ] **S1 · Two open files.** Expect one `no-incompatible-type-binding` error on the five letters of `count` beside `'bad'` in A and one beside `'two'` in B. A's numeric binding is clean. Hover in B shows `.count: number`. F12 lands on the `count` field in `counter.ts`. Keep A and B open.
- [ ] **S2 · Ordinary TypeScript.** In A change the model initializer from `1` to `'oops'` without saving. A now has errors on both bindings. Undo the change. Remove `selectedCountForPreview` after `model.` inside the interpolation, invoke completion and accept that TypeScript member. F12 on the member returns to the model. Expect the S1 errors again.
- [ ] **S3 · Automatic completion.** In A delete just `.count` before `=${'bad'}`. Quickly type `.co` one key at a time without invoking a command. Accept `count` from the visible list. Expect exactly `.count=${'bad'}`, one dot and the S1 error. Record a missing automatic list even if explicit completion succeeds.
- [ ] **S4 · Hold Backspace.** Put the caret after the closing brace in `.count=${model.selectedCountForPreview}|>`. Hold Backspace through the expression, finish with single presses and stop at `<x-counter |>`. Immediately invoke completion. Expect `display-name` and `active`. Restore the removed binding. Check for dropped keys, delayed lists from inside the expression or a persistent loss of B's error.
- [ ] **S5 · Repair and undo.** Replace `'bad'` with `2`. Only B's error remains. Undo without saving. Both S1 errors return once at their original names. Confirm B's hover and F12 again.

## Independent cases

Choose a case by the behavior you want to test.

| Cases   | What to check                                                           |
| ------- | ----------------------------------------------------------------------- |
| T1–T9   | Edits, suggestions, save and discard, closing tabs and server restart   |
| T10–T13 | Inheritance, installed packages, declaration maps and separate projects |
| T14–T16 | Workspace size, imports and a package open through two paths            |
| T17–T18 | Compiled mixins, attribute values, slots and event documentation        |
| T19–T20 | Inherited rules and window restore                                      |
| T21–T22 | Readonly fields and inherited static declarations                       |
| T23     | Inline SVG, tagged fragments and HTML inside SVG                        |

Start from the generated files, `onType` and the consumers listed for the case. For Catalog or Search, keep both files open unless the case says otherwise. Wait for the starting results. Back up files outside the workspace before saving edits. After each case revert unsaved changes, restore saved files and settings, close extra tabs and check the starting results. If necessary generate a fresh workspace in a different empty directory.

### T1 · Ordinary method edits before a template

- [ ] **Search.** With `filters.ts` and `results.ts` open, F12 on `.opened` in Results should select `opened` in Filters. In `close(): void` replace the single-line `if` in one edit with the three lines below. Leave `HTMLElementTagNameMap` and the registration intact. Check that the `trigger` error moves down two lines, the `side` error stays put and F12 on `.opened` reaches its new line.

```ts
if (this.opened) {
  this.opened = false;
}
```

- [ ] **Work check.** For this complete edit, expect no repeat of the template rules for `results.ts`. Contrast it with changing `opened = true` to `opened = 1`. The unchanged `.opened=${true}` in Results should now fail and its hover should show `number`. TypeScript can separately flag the assignment of `false` in `close()`. Undo and check recovery.
- [ ] **Sustained typing.** Revert Filters. Before the condition type `const label = 'preview label for the selected filter'`. Place the caret before the closing quote and hold Backspace to erase the text. Pause briefly with the closing quote removed, then repair it. Immediately request `trigger` in the empty popover. Expect a usable list and the two Search errors at their current ranges. Record pauses and any late replies separately from the single-edit work check.

### T2 · Automatic suggestions and cancellation

- [ ] In A's empty template type `<x-co` quickly and accept `x-counter`. Expect a single `<x-counter`. Finish the element as `<x-counter ></x-counter>`. Before `>` try each prefix separately, clearing the inserted name between attempts. Expect `displ` → `display-name`, `.dis` → `.displayName`, `?ac` → `?active` and `@re` → `@ready`. Accept each from the automatic list and check the surrounding text. Repeat `displ` after a newline and indentation.
- [ ] Finish one element with `display-name="demo" ?active=${true} @ready=${() => {}}`. F12 on the three names should reach `displayName`, `active` and the documented `ready` name. A further attribute request on this element should exclude `active`.
- [ ] Start `.co` and immediately switch to B. No list for A should open there. Disable trigger characters and retry in A. Explicit **Trigger Suggest** should still offer `count`. Re-enable trigger characters.

### T3 · Interrupted deletion and recovery

- [ ] In A hold Backspace from `.count|=${'bad'}` until `.c` remains. Invoke completion and accept `count`. Preserve the existing assignment. Delete only `'bad'` and pause at `.count=${}`. The previous string error must disappear. Numeric hover may remain if the field is still identifiable. Restore the expression with `2`. Expect numeric hover, no error in A and B's original error. Repeat the break and repair quickly without pausing.

### T4 · Change an API and its registration

- [ ] In `counter.ts` replace `count = 0` with `count = ''` without saving. Leave both consumers untouched. Only A's numeric binding should fail. Hover and completion detail at `.co|unt` should show `string` and F12 should still target the field. Undo and verify S1.
- [ ] In `register.ts` rename the tag literal to `x-other`. The original bindings should lose the two type errors, component hover, `count` completion and definition. Undo. Verify S1 in both files, including B which has no registration import. This checks static discovery only.

### T5 · Save and discard

- [ ] Open `counter.ts` first. Set the trigger to `onSave` and repeat the string field edit from T4. Keep the same tabs open. Both old errors should disappear. Hover, explicit completion and F12 in A should supply no Lit answer for `count` while deferred. Save the component. Expect T4's string result.
- [ ] Restore and save `count = 0`. Change to string once more and close only the component with **Don't Save**. Expect S1 without editing A or B. Opening, saving or closing a tracked tab can release deferred work, so avoid these actions during the waiting step.

### T6 · Change a closed dependency on disk

- [ ] Requires working file notifications and a separate text editor. With `counter.ts` closed in VS Code, change the field to `count = ''` externally and save. Leave VS Code untouched until Problems updates. Expect T4's single numeric binding error automatically. Restore the file externally and check the S1 errors without navigating. Repeat under `onSave` with clean buffers. Record a missed refresh before trying any command that could trigger analysis.
- [ ] Under `onSave` change A's `'bad'` to `2` without saving. Repeat the external string edit. Neither the disk event nor a provider request should release the pending edit. Save A. Both numeric bindings in A should now fail and B should be clean. Restore both saved files.

### T7 · Tab lifetime and server restart

- [ ] Split B into two views. Close one and keep its error. Close the last view and expect only A's error. Reopen B and expect one copy of each error.
- [ ] With A and B open, change the field to string as in T4 and restart the Native Preview TypeScript server from the Command Palette. After `server.ready` expect the unsaved string result, one hover and one definition per binding. Revert the component and check S1.

### T8 · Requests after a template and inside new markup

- [ ] **Search.** Temporarily set `ts7LitAnalyzer.analysis.debounceMs` to `10000` and `ts7LitAnalyzer.analysis.maxWaitMs` to `20000`. Wait for both files to settle. In `clear(): void` below `render()` insert one space before `this.close()`. Immediately hover over `close`. Repeat with a fresh edit for F12 and for explicit completion at `this.cl|ose()`. Expect TypeScript's method, navigation to `close(): void` and no Lit binding list.
- [ ] **Work check.** Confirm the requests arrived while the edit was pending. A known non-template request should neither advance the pending Lit analysis nor acquire a snapshot or run rules. A scheduled run can still start on its own deadline. Repeat if the interval expired first.
- [ ] In the same `clear()` method insert the line below after `this.close()`. Immediately request completion at `.tr|igger` inside the new nested template. Expect `trigger`, its hover and a new error on that name. Replace `'nested'` with `'manual'`. Only the new error clears. Restore both intervals.

```ts
html`<section>${html`<x-popover .trigger=${'nested'}></x-popover>`}</section>`;
```

### T9 · Repeated queries and saves

- [ ] **Catalog.** Open `counter.ts` alongside A and B first. Under `onType` replace `'bad'` in A with `'changed'`. Wait for the updated error while A is dirty. Repeat hover and F12 on `count` twice, returning to A each time. Expect one current answer per query. Save A without another edit and check both errors.
- [ ] **Work check.** Compare the accepted dirty revision with this save. With unchanged text, ownership and inputs, neither the repeated queries nor the save should cause another discovery or rule pass. Look for an actual save event.
- [ ] **Save B with A pending.** Set `onSave`, replace A's string with `2` and leave A dirty. With the same tabs open, use **Save** on unchanged B. Confirm VS Code delivered B's save. If it skipped the event, mark this step blocked. An actual save must reconcile A's outstanding edit. Expect only B's error and A still dirty. Save A, capture Output and reload the window. Activate A and B in turn to load both models. Check that the saved files give the same result.

### T10 · Inherited popover bindings

- [ ] **Search.** In `filters.ts` use the empty `<x-popover |>`. Invoke completion after the space, then try each modifier separately, undoing the edit between requests. Expect ordinary `trigger`, `placement`, `arrow` and `modeless`. The toggle list should include `?arrow` and `?modeless` and exclude `?trigger`. Try `@po` → `@position-updated` and `.si` → `.side`. The component's `.open` and inherited `.internal` should be available as properties.
- [ ] In the empty popover type only `?` after whitespace. Wait for the list without pressing a shortcut. Accept `arrow` and check that the source has exactly one `?`. Undo and type `?mod` quickly. Accept `modeless` and check `?modeless`. With automatic triggers disabled, check that only a manual request opens the list. Restore the setting.
- [ ] In the first popover, invoke completion after a new space. Expect no duplicate `trigger` or `arrow`. In `trigger=""` request values and accept `manual`, keeping the quotes. Expect `manual` and `click` as choices. Repeat for `placement=""` with `top` and `bottom`. Undo each change.
- [ ] F12 on `x-popover` should select `Popover` in `packages/popover/src/popover.ts`. F12 on `?arrow` and `placement` should select `arrow` and `side` in `packages/headless/src/base.ts`. Check the same `side` target from Results. On `@hide` and the child slot value `heading` expect the corresponding names in the base class's JSDoc.

### T11 · Installed JavaScript and manifest evidence

Use Search and a separate editor for disk writes. Edit only the copied workspace’s dependencies, keeping their tabs closed in VS Code. Wait for each refresh and check the next completion on the empty element.

- [ ] **JavaScript wins a conflict.** The installed `node_modules/@demo/headless/custom-elements.json` lists `stale-side` and `internal`. Neither should appear as an ordinary attribute. In `node_modules/@demo/headless/dist/base.js` change only the decorator's `placement` string to `panel-side`. Keep the declaration, source and manifest unchanged. Expect `panel-side` instead of `placement`. The old name should lose its component hover and link. Insert `panel-side="top"` on the empty popover. Verify hover and F12 to `side`. The `.side` property still works. Undo the insertion, restore the JS and verify the reverse change.
- [ ] **Independent CEM evidence.** On the empty `<x-badge |>` expect `badge-label`. Hover distinguishes the backing `label` property's string type from unknown conversion. F12 selects `label` in `node_modules/@demo/badges/dist/badge.d.ts`. Change only `badge-label` to `badge-caption` in `node_modules/@demo/badges/custom-elements.json`. Expect the new suggestion in place of `badge-label`. Use the new spelling in Filters and check that F12 reaches the same field and that conversion remains unverified. Restore both files and check the starting coverage gap.

### T12 · Declaration map fallback

- [ ] **Search.** Follow `placement` to `packages/headless/src/base.ts`. In that source change the decorator alias from `placement` to `alignment`, keeping the field in place. Do not rebuild. Completion should still offer `placement`. Undo and close the source.
- [ ] Temporarily move `node_modules/@demo/headless/dist/base.d.ts.map` outside the workspace. The next F12 on `placement` and `.side` should select `side` in the adjacent `base.d.ts`. Restore the exact map and repeat. Both should return to `base.ts`. A source opened by F12 can have its own project. Its unbuilt decorator must never override the installed package in Search.

### T13 · Two independent projects

- [ ] Pin A, B, Filters and Results. Verify four errors. Open `counter.ts` and repeat T4's field edit under `onType`. While Catalog updates, the Search errors should stay visible without flicker. Hover and completion at `.si|de` in Results should still describe `top` and `bottom`. Undo the field edit in `counter.ts`.
- [ ] Repeat under `onSave`. Keep all tabs open. Search queries should work while Catalog waits. Save the field edit. Only Catalog's two errors should change to a single error. Restore the component and save. Return to `onType` and edit `Filters.close()` as in T1 while Catalog stays open.
- [ ] **Work check.** The other project should have no analysis starts or rule passes attributable to these independent edits. Separate activity caused by opening a definition target or changing settings.

### T14 · Compare workspace sizes

Run `pnpm editor:prepare ../lit-editor-small --size 0 --catalog-errors` to create a second workspace. The standard workspace adds 250 files under `apps/playground/search/src/catalog/`.

- [ ] Run Search alone in each copied root, one window at a time. Verify the SDK in each. Use the same VSIX, settings, tab order and key repeat. Wait for both initial errors, then repeat T1's complete edit, its reversal, sustained deletion and T10's `.si` completion. Repeat the same sequence after warming each project.
- [ ] **Work check.** Compare equivalent accepted edits at sizes 0 and 250. Record the consumers checked, source and metadata queries, import checks, registration scans and dependency processing. Adding unrelated items should not cause a scan of all those items per neutral edit. Record the reason for any wider work. Compare initial opening separately. Repeat with `normal` logging to assess typing and suggestion responsiveness.

### T15 · Imports and inferred methods

For the Material case, run `pnpm editor:prepare ../lit-editor-material --catalog-errors --size 2000 --material`. This adds Material Web, a generated import tree and the `renderBadge` method.

- [ ] **Search.** Pin Filters and Results. In Filters insert `import './results.js';` above the first line. Then add `import '../optional/price-filter.js';` on its own line. The first file is already a project member. The second brings in a new component. In a template start typing `<x-price-`. Expect `x-price-filter`, then remove the partial tag. Add `import './missing.js';` and check for an unresolved import in Output. The popover suggestions should remain available. Remove all three imports. Verify the optional tag is gone, the import gap clears and the original diagnostic ranges return.
- [ ] **Repeated additions.** Add imports from `../optional/` for `price-filter.js`, `brand-filter.js`, `category-filter.js`, `rating-filter.js`, `availability-filter.js` and `delivery-filter.js` with about half a second between pastes. Remove them, then repeat about one second apart. Also try adding the next import while the previous revision is running. Expect one new tag per reachable component. Check the last accepted revision and look for missed keys, a stale list or an increasing backlog. An earlier check can be cancelled or combined with a later one. Use the [scripted comparison](research/2026-12-21-performance-report.md) for precise intervals.
- [ ] **Material workspace.** In `renderBadge`, change `value !== this.opened` to `value === this.opened` and back. At `@po|` on the empty popover request `position-updated` after each edit. In `close(): void`, change `if (this.opened)` to `if (!!this.opened)` and back, then check completion at `.ch|ecked` on `md-checkbox`. A method whose type depends on its body may have more consumers to check. Compare `metadataChecks`, `resolutionChecks`, `strategyFiles` and `checkedFiles` with T1.

### T16 · A package open through two paths

- [ ] **Search.** Use a fresh copied root on macOS or Linux. Verify that `node_modules/@demo/linked-headless` is absent, then run `ln -s headless node_modules/@demo/linked-headless` once from that root. Open both `node_modules/@demo/headless/dist/base.js` and `node_modules/@demo/linked-headless/dist/base.js` as pinned tabs. If the editor collapses the two paths into one tab, record that limitation.
- [ ] In only the linked tab, change `placement` to `linked-side` without saving. The conflicting texts should prevent a JS-confirmed alias from either tab. Close the clean original tab. Expect `linked-side` on the empty popover before saving. Save the linked tab, restore `placement`, save and close it. Confirm the original completion and repeat the method edit from T1. Check for any repeated verification of an already closed tab. After closing the test window, remove only the link you created if keeping the workspace.

### T17 · A button inherited through a compiled mixin

- [ ] Open `apps/playground/buttons/src/button.ts`. After the space in the empty `<x-button |>` expect `appearance`, `rounding` and `disabled`. Neither `plain` nor `context` is a confirmed attribute. Check that `?disabled` is available. The dependency has declarations, a barrel, a compiled mixin and a decorator helper. It has no source map or manifest.
- [ ] Invoke value completion inside `appearance="|"`. Expect 14 literals, including `outline` and `extra-subtle`. Accept `outline` and check for exactly one pair of quotes. Hover the attribute and the property in `.appearance=`. Both show `Appearance | undefined` and the literal union. Check line breaks between literals. F12 should select the field in `node_modules/@demo/buttons/dist/base/base.d.ts`.

### T18 · Partial values, slots and event details

- [ ] In Search, open `apps/playground/search/src/filters.ts`. On the first popover remove `"click"` and insert a line break and `placement="top"` before `?arrow`. Put the caret after the existing `trigger=`. Invoke completion manually and try automatic completion by retyping `=`. Choose `click`. Expect `trigger="click"` followed by the same newline and the intact placement.
- [ ] Repeat between matching quotes. Temporarily set `editor.autoClosingQuotes` to `never` in the disposable profile. Type a lone `"` and then `c`. Check automatic suggestions at both steps. Move the caret away and back and use Ctrl+Space. Accept `click` and expect exactly one closing double quote. Repeat with a single quote and expect `trigger='click'`. Undo the edits and restore the setting.
- [ ] Check the opposite case. Type `trigger="cl` on one line and `placement='top'"` on the next line. The final double quote closes one multiline value. With the caret after `cl`, a suggestion must not split that value or overwrite the next line.
- [ ] Delete the value of the direct child's `slot="heading"` and request values between the quotes. Expect `heading`. Repeat with `<slot slot="|"></slot>` in place of the span and then after an interpolation. Wrapping that child in a `div` must not offer the grandparent's named slots.
- [ ] As a negative control try `<slot slot="he|></slot>` with no matching quote. The ambiguous same-line suffix must prevent a Lit edit. With word suggestions enabled the editor may still offer plain words. Restore the closing quote and check that accepting `heading` edits only the value.
- [ ] After `@` on the empty popover expect component events first. For `position-updated` expect `x-popover · CustomEvent<void>` on the right and “Position changed.” in the details. Accept it and check for one `@`. Standard DOM events have no component label. Hover the `slot` attribute in a narrow editor. Its prose should wrap.
- [ ] Append the following unrelated component to Filters, outside the template. Add `<x-image @abort=${() => {}}></x-image>` inside the template. Invoke Trigger Suggest at `<x-image @|abort=${…}>` and after a new `@` in the empty popover. A second binding with the same name can be filtered out. Only `x-image` should have the component label and “Image cancelled.” The popover should have one standard DOM `abort`. Undo the changes.

```ts
/** @fires {CustomEvent<void>} abort - Image cancelled. */
class DemoImage extends LitElement {}
customElements.define('x-image', DemoImage);
```

### T19 · Inherited project rules

- [ ] Open `apps/playground/rules/src/apply-button.ts` and `reset-button.ts`, leaving one Search consumer open. Each Rules file should have `no-unknown-tag-name` as an error on `x-absent` and `no-unknown-property` as a warning on `excess` in `.excess`. Expect no diagnostic on `@mystery`. Check `strict: true` in the Rules project's `analysis.accepted`. In `apply-button.ts` change `Apply` to `Edit` and hover `button`. Expect zero configuration lookups on the observed edit and query.
- [ ] In `apps/playground/rules/tsconfig.json` add `"compilerOptions": {"plugins": []}` alongside `extends` and save. Both Rules files should lose these findings. Undo and save to restore them. In `node_modules/@demo/rules/package.json` swap the targets of `./first` and `./last`. Save, confirm both files switch to ordinary levels, then restore and save. Search results should stay unchanged throughout.
- [ ] In `node_modules/@demo/rules/checks.json` replace `[2]` with `"2"` and save. Expect default levels, one `[INFO] configuration.invalid` entry and working hover. An unrelated template edit must not repeat the warning. Restore `[2]`, save and verify that both files recover.

### T20 · Window restore

- [ ] In one editor group pin Catalog A, Rules A and Search Filters, in that order. Leave Filters active, save or discard any edits and run **Developer: Reload Window**. Leave the editor alone until the diagnostic on `trigger` next to `"invalid"` appears. In Output check that the active document reached an accepted revision without a keystroke. Restoring a clean tab without a loaded text model should not route it.
- [ ] Reload again. As early as possible invoke F12 on `x-popover`. Expect `packages/popover/src/popover.ts` on the first request received by the extension. Repeat from the original three tabs for event completion at `@|hide=`. Expect `position-updated`. Record the time from reload and whether another action was necessary. If a first reply is empty, compare `startupMs` with the five-second wait limit and check for a cancelled request or a version change. Keep the log through the first `analysis.accepted` so a slow start can be distinguished from a project that never ran. The [automated reload check](../packages/vscode-extension/e2e/reload-driver.ts) issues both requests together as soon as the extension activates.
- [ ] Activate each previously idle tab and check its own diagnostics. Split the editor, keep Filters visible and open Results beside it. Check both after a reload. Close one side of a duplicated tab and confirm that the remaining copy still works.

### T21 · An image with readonly fields

- [ ] Open `apps/playground/buttons/src/thumbnail.ts`. On the empty `<x-thumbnail |>`, expect `width`, `height`, `loading`, `src` and inherited `appearance`. The unconfigured `internal` field should be absent. At `<x-thumbnail .|>`, expect writable `src` and no readonly `width`.
- [ ] In the nested template, hover `width="400"`. Look for `number | undefined`. F12 should select `width` in `node_modules/@demo/buttons/dist/thumbnail.d.ts`. Replace the entire binding with `wi`. Accept `width` and check that only `wi` changed. The following `loading` binding should stay intact and disappear from the available names. Delete and type `width` one character at a time. Check completion on the empty line and after each prefix. Type `.width=${400}` explicitly and check the hover and F12 on the name. Undo the edits.
- [ ] Keep `thumbnail.ts` open. In the disposable copy of `node_modules/@demo/buttons/dist/base/base.js`, add `_Base.release = 2;` and `_Base.labels = ["new"];` after `_Base = Base;`. Save. Check that the component still offers its own `width` and the inherited `appearance`. Neither `release` nor `labels` should become an attribute. Verify the hover and F12 on `width`, then undo the additions and save.
- [ ] To check an intentional change, add `Thumbnail.properties = {width: {attribute: "image-width", type: Number}};` immediately before `Thumbnail = apply(` in `node_modules/@demo/buttons/dist/thumbnail.js`. Save. On the empty tag expect `image-width` in place of `width`. The inherited `appearance` should stay available. Undo this change and save.
- [ ] In the disposable copy, change the re-export in `node_modules/@demo/buttons/dist/base/index.js` from `./base.js` to `./other.js` and save. Check that `width` disappears. Restore the original re-export and save. The name should return without an edit to the consumer. Repeating the prefix edit should show zero dependency parses and artifact checks in the accepted run.

### T22 · Inherited statics across packages

- [ ] Open `apps/playground/actions/src/action.ts`. On `<x-action |>`, expect one entry each for `busy`, `disabled`, `kind`, `quiet`, `shape`, `size`, `value`, `variant` and `width`. The three Boolean flags should also appear after `?`. The class fields `defaults`, `styles` and `buildTheme` should stay out of the list. On `<x-action sha|>`, accept `shape` and check that it replaces exactly `sha`. Undo the edit.
- [ ] Invoke value completion between the empty quotes. Expect 14 distinct values for `variant`, eight for `shape` and five for `size`. Hover `variant="outline"` and `.variant=`. Both should expand the same 14 literals. F12 should select `variant` in `node_modules/@demo/actions/dist/base/base.d.ts`.
- [ ] Keep the file open. On `<x-simple-action |>`, expect the shared fields `variant`, `shape`, `size` and `width` along with its own `label`. The direct subclass and the subclass using a mixin both call a static function inherited from another package.
- [ ] Open `apps/playground/actions/src/maps.ts`. Both `x-mapped-action` and `x-mapped-simple` disable `variant` through their own property maps. Both keep `shape`, `size` and `width`. Expect `caption` only on the first and `label` only on the second. The unrelated `x-unrelated-action` has a lookalike static object that should supply neither attribute. Return to `action.ts` and confirm that both original tags still offer `variant`.

### T23 · Inline SVG and Lit fragments

- [ ] In Catalog A, replace the file contents without saving with the [SVG example](svg.md). Expect A's original error to disappear and B's to remain. In the fragment, hover `circle` and expect `SVGCircleElement`. Add `.id=${radius}` to `circle`. Check for `no-incompatible-type-binding` on `id` and undo that edit.
- [ ] In the inline SVG, shorten `viewBox` to `viewB`. Accept `viewBox` and verify that the value stays intact. F12 should select the corresponding DOM member. Before `<rect`, type `<linearGra|` and check for `linearGradient`. Undo the insertion.
- [ ] Insert `<foreignObject><bu|</foreignObject>` before `</svg>`. Expect `button` at the caret. Replace `<bu` with `<svg><lin|` and check that `linearGradient` returns. Revert A and confirm both original errors.

## Capture debug Output

1. The workspace sets `ts7LitAnalyzer.logging.level` to `debug`. Open **View → Output** and choose **TypeScript 7 Lit Analyzer**. Keep Info visible. Debug entries carry a `[DEBUG]` prefix. Note the start time, workspace size and case ID.
2. Open the files for the case. Look for `server.ready`. If setup fails, save the channel and check for `server.unavailable`, `project.unavailable` or `analysis.failed`. Check SDK selection, dependencies and project membership before judging editor features.
3. Before reloading or clearing Output, focus the channel text, select all and copy into a new plain text file. Save it outside both workspaces as `case-id-size-trigger.log`. Keep original logs local. Redact paths, user names, source text and private module names from any shared excerpts.
4. Record the trigger, open and dirty files, caret, keystrokes, expected and actual Problems ranges, menu item, inserted text and navigation target. Note typing pauses separately from delays after release. Repeat slow cases at `normal` because debug instrumentation adds work.

### Read one edit in Output

Keep the lines for the whole session, including the initial open. Project and operation numbers are local to the running extension. A single event can affect several projects. A single analysis can serve several requests.

| Entry            | How to follow it                                                                                                                                                                                                                                            |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `work.document`  | Start with the file, `action`, `version` and `id`. A `disk` event uses version 0. Check `dirty` and `deferred` before expecting immediate results.                                                                                                          |
| `work.routing`   | The initial owner lookup has its own cost. Match `eventId` when available. `resolved` means that TypeScript returned an association.                                                                                                                        |
| `work.scheduled` | Match `eventId` to the document ID. Record the `project` and `run` for each affected resident. A deferred event can wait for an open, save or close.                                                                                                        |
| `work.analysis`  | Match the same `project` and `id` equal to the scheduled `run`. Check `revision`, `outcome` and `generation`. The last cause supplies `action` and `file`. `eventCount` counts all events in the batch. `events` keeps the last eight IDs.                  |
| `work.feature`   | Find `kind` (`completion`, `hover` or `definition`), file, version and UTF-16 `offset`. Each request gets an ID. The optional `run` connects it to shared work in that project. `results` counts suggestions or definition targets. For hover it is 0 or 1. |

For example, document 17 and document 19 can both schedule run 18 in project 3. If two completions also name run 18, count the analysis **once**. A cancelled request can finish before the shared work ends. A new run can supersede an earlier one. Use the IDs even when two updates touch the same path and position.

- **Waiting and execution.** For analysis, `waitingMs` runs from the first contributing event to execution and includes debounce and queueing. `executionMs` includes waits for the server. For a provider, `responseMs` ends at the reply or cancellation. On an early request `startupMs` is the part of `responseMs` spent waiting for the connection and the first publication. A request cancelled before association can have no project or run. The time before the extension received a request, including editor activation, is outside that interval. `durationMs` can include work that finished later. Provider `executionMs` covers the operation it initiated. The remainder is `waitingMs`. Adding the shared analysis time again would double count overlapping work.
- **Replies.** A `prepared` response uses names from an admitted generation while analysis is running. A `continuation` hands off the prepared list for the matching prefix. A `query` executes a provider operation. Look at `outcome` for empty, skipped, deferred, cancelled, stale or failed requests. Only an `accepted` analysis advances the accepted project revision. A returned item does not prove that the widget appeared or inserted it.
- **Work.** `counts` records logical operations. Zero means the operation was measured and did not occur. Treat null or missing evidence as unknown. These numbers do not measure transport bytes, individual disk reads or work internal to TypeScript. `decisions` records up to twelve reasons, in order.

| Question                                           | Useful fields under `counts`                                                                                                                                                                                                                                                            |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Did we reacquire the program?                      | `acquisitions`, `defaultProjects`, `ownerChecks`. Retries contribute to the total.                                                                                                                                                                                                      |
| Did the project re-read settings?                  | `configLookups` includes evidence from config sources, saved files, SDK confirmation, candidate paths and manifests. Initial and structural runs can require these. An ordinary edit under continuous observation should have zero.                                                     |
| Did a long list of names cause source reads?       | `membershipLists` and `members` measure listing. `metadataChecks` counts `getSourceFileMetadata`. `metadataByPath` counts separate `getSourceFileMetadataByPath` calls. `sourceLookups` counts source requests and `sourceFiles` counts distinct requested paths, including cache hits. |
| Did we resolve imports or traverse existing edges? | `resolutionChecks`, `modeChecks`, `referenceResolutions`, `resolutionFallbacks`, `graphModules`, `graphEdges`, `signatureEdges`. A changed shortest import path can affect traversal without another resolution.                                                                        |
| Did we repeat package searches?                    | `packageProbes` counts filesystem existence checks for package owners and importer scopes in the resolution watch index. With continuous observation, a method edit or a move of a relative import should need none.                                                                    |
| Did we rebuild component data?                     | `strategyFiles`, `registrationChecks`, `indexFiles`, `classCollections`, `memberOrderChecks`, `enriched`, `dependencyParses`, `artifactChecks`. `physicalChecks` includes resolving watched paths and package overlays.                                                                 |
| Did we rebuild lookup tables?                      | `publicRecords` counts entries in an ordered result. `lookupRecords` and `templateLookupRecords` count records used to build tag, declaration, file and ambiguity indexes. Both can stay zero when only the ranges of a record move.                                                    |
| Did we run template rules?                         | `checkedFiles` is the total. The top-level `checked` lists up to eight file checks. `kept` counts consumers retained at publication. `templateParses`, `preparedNames`, `queries` and `cacheHits` describe separate work.                                                               |
| Did F12 read a declaration map?                    | Check `mapLookups`, `mapReads`, `sourceReads`, `sourceVerification` and `navigationHits` on the request.                                                                                                                                                                                |

For the complete method edit in T1, look for `local-implementation`, a check of Filters, no new resolutions and no dependency parses. For an API change look for `affected-sources` and checks of both consumers. A settled save can report `unchanged`. Investigate repeated `verify-unobserved-inputs` or `verify-uncertain-inputs` on ordinary typing. Include earlier disk, configuration, close and cancellation events when reporting them. A cold open, restart or changed package can legitimately require wider work.

The [performance report](research/2026-12-21-performance-report.md) explains how to reproduce the measurements without the debug instrumentation.

## Interpretation and cleanup

Temporary syntax errors during deletion are expected. Within one project findings may disappear briefly while inputs are uncertain. A visible suggestion alone cannot establish that diagnostics have finished. UI observations cannot establish internal counts, cancellation order or a latency budget. See the [editor requirements](../openspec/specs/vscode-lit-analysis/spec.md), [host requirements](../openspec/specs/editor-host-orchestration/spec.md) and [automated typing checks](../packages/vscode-extension/README.md#typing-regressions).

Save the last log, restore any pending files and switch logging to `normal` if keeping the workspace. Close the test window and switch back to the original profile. Keep or discard only the disposable copies.
