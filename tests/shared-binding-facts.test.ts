import assert from 'node:assert/strict';
import {test} from 'vitest';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '../packages/analyzer-core/dist/index.js';
import {
  currentDirectory,
  fileName,
  imports,
  markup,
  project,
} from '../packages/analyzer-core/test/rule-fixture.js';

const modes = ['eager', 'lazy'] as const;

for (const mode of modes) {
  test(`${mode} shares inherited aliases, accessor writes and generic availability`, async (t) => {
    const source =
      imports +
      [
        'class Base extends LitElement {',
        '  static properties = {',
        '    quantity: {attribute: "amount", type: String},',
        '    fixed: {attribute: "readonly-value", type: String},',
        '  };',
        '  get quantity(): number { return 1; }',
        '  set quantity(value: string) { void value; }',
        '  get fixed(): number { return 1; }',
        '}',
        'class Card extends Base {}',
        'class List<T> extends HTMLElement { value!: T; }',
        'customElements.define("x-card", Card);',
        'customElements.define("x-list", List);',
        markup(
          '<x-card amount="7" readonly-value=${"1"} .quantity=${"7"} data-active=${true}></x-card><x-card .quantity=${7} .fixed=${1}></x-card><x-list .value=${"x"}></x-list>'
        ),
      ].join('\n');
    const {registry, analyze} = await project(t, source, mode);
    const result = await analyze({
      strict: true,
      rules: {
        'no-boolean-in-attribute-binding': 'off',
        'no-missing-generic-element-type-definition': 'off',
      },
    });

    assert.deepEqual(result.ids, ['no-incompatible-type-binding']);
    assert.deepEqual(result.names, ['quantity']);
    assert.deepEqual(result.codes, [
      'attribute-conversion-unavailable',
      'binding-type-unavailable',
      'binding-type-unavailable',
    ]);

    const session = createTemplateAnalysisSession(registry, {
      rules: {'no-unknown-attribute': 'off'},
    });
    const propertyOffset = source.indexOf('.quantity') + 2;
    assert.equal(
      (await session.hover(fileName, propertyOffset))?.typeText,
      'number'
    );

    const aliasOffset = source.indexOf('amount="7"') + 1;
    const aliasHover = await session.hover(fileName, aliasOffset);
    const definition = await session.definition(fileName, aliasOffset);
    assert.equal(aliasHover?.signature, '(attribute) amount: number');
    assert.ok(definition && 'identifierRange' in definition.target);
    const identifier = definition.target.identifierRange;
    assert.ok(identifier);
    assert.equal(source.slice(identifier.start, identifier.end), 'quantity');

    const readonlyOffset = source.indexOf('readonly-value=') + 1;
    const readonlyHover = await session.hover(fileName, readonlyOffset);
    const readonlyDefinition = await session.definition(
      fileName,
      readonlyOffset
    );
    assert.equal(
      readonlyHover?.signature,
      '(attribute) readonly-value: number'
    );
    assert.ok(
      readonlyDefinition && 'identifierRange' in readonlyDefinition.target
    );
    const readonlyIdentifier = readonlyDefinition.target.identifierRange;
    assert.ok(readonlyIdentifier);
    assert.equal(
      source.slice(readonlyIdentifier.start, readonlyIdentifier.end),
      'fixed'
    );
  });

  test(`${mode} distinguishes positive, absent and unavailable event evidence`, async (t) => {
    const source =
      imports +
      [
        'const listener = () => {};',
        'class Incomplete extends HTMLElement {}',
        '/** @fires save - Saved. */',
        'class Documented extends HTMLElement {}',
        'customElements.define("x-incomplete", Incomplete);',
        'customElements.define("x-documented", Documented);',
        markup(
          '<x-incomplete @click=${listener} @custom=${listener} @unknown=${listener}></x-incomplete><x-documented @save=${listener} @missing=${listener}></x-documented>'
        ),
      ].join('\n');
    const {analyze} = await project(t, source, mode);
    const result = await analyze({
      strict: true,
      rules: {'no-unknown-event': 'error'},
      htmlData: [{tag: 'x-incomplete', events: ['custom']}],
    });

    assert.deepEqual(result.ids, ['no-unknown-event']);
    assert.deepEqual(result.names, ['missing']);
    assert.deepEqual(result.codes, ['binding-type-unavailable']);
    assert.equal(result.issues[0].range?.start, source.indexOf('@unknown') + 1);
  });
}

for (const mode of modes) {
  test(`${mode} shares native and session HTML vocabulary with markup features`, async (t) => {
    const source =
      imports +
      [
        'declare const text: string;',
        markup(
          '<time datetime=${text}></time><img srcset=${text}><time datetim=${text}></time>'
        ),
        markup(
          '<button tenant="a" tone="dark" @custom=${() => {}}></button><button ></button><button @></button>'
        ),
        markup('<svg><circle cx="1"></circle></svg>'),
      ].join('\n');
    const {registry} = await project(t, source, mode);
    const options = {
      strict: true,
      rules: {'no-unknown-event': 'error'},
    } as const;
    const custom = createTemplateAnalysisSession(registry, {
      ...options,
      htmlData: [
        {
          tag: 'button',
          events: ['custom'],
          attributes: [{name: 'tone', values: ['dark']}],
        },
        {attributes: [{name: 'tenant'}]},
      ],
    });
    const plain = createTemplateAnalysisSession(registry, options);
    const customResult = await custom.analyzeFile(fileName);
    const plainResult = await plain.analyzeFile(fileName);

    assert.deepEqual(
      customResult.diagnostics.map(({source: id, range}) => [
        id,
        source.slice(range.start, range.end),
      ]),
      [
        ['no-unknown-attribute', 'datetime'],
        ['no-unknown-attribute', 'srcset'],
        ['no-unknown-attribute', 'datetim'],
      ]
    );
    assert.deepEqual(
      plainResult.diagnostics.map(({source: id, range}) => [
        id,
        source.slice(range.start, range.end),
      ]),
      [
        ['no-unknown-attribute', 'datetime'],
        ['no-unknown-attribute', 'srcset'],
        ['no-unknown-attribute', 'datetim'],
        ['no-unknown-attribute', 'tenant'],
        ['no-unknown-attribute', 'tone'],
        ['no-unknown-event', 'custom'],
      ]
    );
    assert.deepEqual(
      customResult.issues.map(({code}) => code),
      Array(3).fill('unknown-template-member')
    );

    const attributeOffset = source.indexOf('tenant') + 1;
    const customHover = await custom.hover(fileName, attributeOffset);
    assert.equal(customHover?.signature, '(attribute) tenant: string');
    assert.equal(
      source.slice(customHover!.range.start, customHover!.range.end),
      'tenant'
    );
    assert.equal(await plain.hover(fileName, attributeOffset), undefined);

    const datetimeOffset = source.indexOf('datetime') + 1;
    for (const session of [custom, plain]) {
      const hover = await session.hover(fileName, datetimeOffset);
      assert.equal(hover?.signature, '(attribute) datetime: string');
      assert.ok(hover?.documentation);
    }

    const buttonOffset = source.indexOf('<button >') + '<button '.length;
    const customNames = (await custom.complete(fileName, buttonOffset)).map(
      ({label}) => label
    );
    const plainNames = (await plain.complete(fileName, buttonOffset)).map(
      ({label}) => label
    );
    assert.ok(customNames.includes('tenant'));
    assert.ok(customNames.includes('tone'));
    assert.ok(!plainNames.includes('tenant'));
    assert.ok(!plainNames.includes('tone'));

    const eventOffset = source.indexOf('<button @>') + '<button @'.length;
    const customEvents = (await custom.complete(fileName, eventOffset)).map(
      ({label}) => label
    );
    const plainEvents = (await plain.complete(fileName, eventOffset)).map(
      ({label}) => label
    );
    assert.ok(customEvents.includes('custom'));
    assert.ok(!plainEvents.includes('custom'));
  });
}

for (const mode of modes) {
  test(`${mode} keeps alias features independent of rule level and suppression`, async (t) => {
    const source =
      imports +
      [
        'class Card extends LitElement {',
        '  static properties = {variant: {attribute: "amount", type: String}};',
        '  variant = "wide";',
        '}',
        'customElements.define("x-card", Card);',
        markup(
          '<x-card amount="wide"></x-card><x-card quantity="wide"></x-card><!-- @ts-ignore --><x-card quantity="wide"></x-card><x-card ></x-card>'
        ),
      ].join('\n');
    const {registry} = await project(t, source, mode);
    const enabled = createTemplateAnalysisSession(registry, {strict: true});
    const disabled = createTemplateAnalysisSession(registry, {
      strict: true,
      rules: {'no-unknown-attribute': 'off'},
    });

    assert.deepEqual(
      (await enabled.analyzeFile(fileName)).diagnostics.map(
        ({source: id}) => id
      ),
      ['no-unknown-attribute']
    );
    assert.deepEqual((await disabled.analyzeFile(fileName)).diagnostics, []);

    const offset = source.indexOf('amount="wide"') + 1;
    for (const session of [enabled, disabled]) {
      assert.equal(
        (await session.hover(fileName, offset))?.signature,
        '(attribute) amount: string'
      );
      const definition = await session.definition(fileName, offset);
      assert.ok(definition && 'identifierRange' in definition.target);
      const identifier = definition.target.identifierRange;
      assert.ok(identifier);
      assert.equal(source.slice(identifier.start, identifier.end), 'variant');
    }

    const completionOffset = source.indexOf('<x-card >') + '<x-card '.length;
    const labels = (await disabled.complete(fileName, completionOffset)).map(
      ({label}) => label
    );
    assert.ok(labels.includes('amount'));
    assert.ok(!labels.includes('quantity'));
  });
}

for (const mode of modes) {
  test(`${mode} refreshes shared alias evidence after edits and overlay removal`, async (t) => {
    const source =
      imports +
      [
        'class Card extends LitElement {',
        '  static properties = {variant: {attribute: "amount", type: String}};',
        '  variant = "wide";',
        '}',
        'customElements.define("x-card", Card);',
        markup('<x-card amount="wide"></x-card>'),
      ].join('\n');
    const {registry} = await project(t, source, mode);
    const session = createTemplateAnalysisSession(registry, {strict: true});
    const initial = await session.analyzeFile(fileName);
    const initialOffset = source.indexOf('amount="wide"') + 1;
    const initialHover = await session.hover(fileName, initialOffset);

    const updated = source
      .replace('variant:', 'count:')
      .replace('variant =', 'count =')
      .replace('attribute: "amount"', 'attribute: "total"')
      .replace(
        'html`<x-card amount="wide"></x-card>`',
        'html`😀\n<x-card amount="wide" total="wide"></x-card><x-card ></x-card>`'
      );
    await registry.update([{fileName, text: updated}]);
    const incremental = await session.analyzeFile(fileName);
    const totalOffset = updated.indexOf('total="wide"') + 1;
    const staleOffset = updated.indexOf('amount="wide"') + 1;
    const incrementalHover = await session.hover(fileName, totalOffset);
    const incrementalDefinition = await session.definition(
      fileName,
      totalOffset
    );

    const freshProject = await project(t, updated, mode);
    const freshSession = createTemplateAnalysisSession(freshProject.registry, {
      strict: true,
    });
    const fresh = await freshSession.analyzeFile(fileName);
    const freshHover = await freshSession.hover(fileName, totalOffset);
    const freshDefinition = await freshSession.definition(
      fileName,
      totalOffset
    );

    assert.deepEqual(incremental.diagnostics, fresh.diagnostics);
    assert.deepEqual(incremental.issues, fresh.issues);
    assert.deepEqual(incrementalHover, freshHover);
    assert.deepEqual(incrementalDefinition, freshDefinition);
    assert.deepEqual(
      incremental.diagnostics.map(({source: id, range}) => [
        id,
        updated.slice(range.start, range.end),
      ]),
      [['no-unknown-attribute', 'amount']]
    );
    assert.equal(incrementalHover?.signature, '(attribute) total: string');
    assert.equal(
      updated.slice(incrementalHover!.range.start, incrementalHover!.range.end),
      'total'
    );
    assert.equal(await session.hover(fileName, staleOffset), undefined);
    assert.equal(await session.definition(fileName, staleOffset), undefined);
    assert.ok(
      incrementalDefinition && 'identifierRange' in incrementalDefinition.target
    );
    const identifier = incrementalDefinition.target.identifierRange;
    assert.ok(identifier);
    assert.equal(updated.slice(identifier.start, identifier.end), 'count');

    const completionOffset = updated.indexOf('<x-card >') + '<x-card '.length;
    const labels = (await session.complete(fileName, completionOffset)).map(
      ({label}) => label
    );
    assert.ok(labels.includes('total'));
    assert.ok(!labels.includes('amount'));

    await registry.removeOverlays([fileName]);
    const restored = await session.analyzeFile(fileName);
    const restoredHover = await session.hover(fileName, initialOffset);
    assert.deepEqual(restored.diagnostics, initial.diagnostics);
    assert.deepEqual(restoredHover, initialHover);
    const restoredDefinition = await session.definition(
      fileName,
      initialOffset
    );
    assert.ok(
      restoredDefinition && 'identifierRange' in restoredDefinition.target
    );
    const restoredIdentifier = restoredDefinition.target.identifierRange;
    assert.ok(restoredIdentifier);
    assert.equal(
      source.slice(restoredIdentifier.start, restoredIdentifier.end),
      'variant'
    );
  });
}

for (const mode of modes) {
  test(`${mode} scopes unavailable event coverage to the active name check`, async (t) => {
    const source =
      imports +
      [
        'const listener = () => {};',
        'class Incomplete extends HTMLElement {}',
        'customElements.define("x-incomplete", Incomplete);',
        markup(
          '<x-incomplete @unknown=${listener} @click=${1}></x-incomplete><!-- @ts-ignore --><x-incomplete @unknown=${listener}></x-incomplete>'
        ),
      ].join('\n');
    const {analyze} = await project(t, source, mode);

    for (const level of ['off', 'warn', 'error'] as const) {
      const result = await analyze({
        strict: true,
        rules: {'no-unknown-event': level},
      });
      assert.deepEqual(result.ids, ['no-noncallable-event-binding']);
      assert.deepEqual(result.names, ['click']);
      assert.deepEqual(
        result.issues.map(({code, range}) => [
          code,
          range && source.slice(range.start, range.end),
        ]),
        level === 'off'
          ? []
          : [
              ['binding-type-unavailable', 'unknown'],
              ['binding-type-unavailable', 'unknown'],
            ]
      );
    }
  });
}

for (const mode of modes) {
  test(`${mode} refreshes shared event evidence after edits and overlay removal`, async (t) => {
    const source =
      imports +
      [
        'const listener = () => {};',
        '/** @fires before - Current event. */',
        'class Card extends HTMLElement {}',
        'customElements.define("x-card", Card);',
        markup('<x-card @before=${listener}></x-card>'),
      ].join('\n');
    const {registry} = await project(t, source, mode);
    const options = {
      strict: true,
      rules: {'no-unknown-event': 'error'},
    } as const;
    const session = createTemplateAnalysisSession(registry, options);
    const initial = await session.analyzeFile(fileName);
    const initialOffset = source.indexOf('@before') + 1;
    const initialHover = await session.hover(fileName, initialOffset);
    assert.deepEqual(initial.diagnostics, []);

    const updated = source
      .replace('@fires before', '@fires current')
      .replace(
        'html`<x-card @before=${listener}></x-card>`',
        'html`😀\n<x-card @before=${listener} @current=${listener}></x-card>`'
      );
    await registry.update([{fileName, text: updated}]);
    const incremental = await session.analyzeFile(fileName);
    const currentOffset = updated.indexOf('@current') + 1;
    const staleOffset = updated.indexOf('@before') + 1;
    const incrementalHover = await session.hover(fileName, currentOffset);
    const incrementalDefinition = await session.definition(
      fileName,
      currentOffset
    );

    const freshProject = await project(t, updated, mode);
    const freshSession = createTemplateAnalysisSession(
      freshProject.registry,
      options
    );
    const fresh = await freshSession.analyzeFile(fileName);
    assert.deepEqual(incremental.diagnostics, fresh.diagnostics);
    assert.deepEqual(incremental.issues, fresh.issues);
    assert.deepEqual(
      incrementalHover,
      await freshSession.hover(fileName, currentOffset)
    );
    assert.deepEqual(
      incrementalDefinition,
      await freshSession.definition(fileName, currentOffset)
    );
    assert.deepEqual(
      incremental.diagnostics.map(({source: id, range}) => [
        id,
        updated.slice(range.start, range.end),
      ]),
      [['no-unknown-event', 'before']]
    );
    assert.equal(incrementalHover?.signature, '(event) @current');
    assert.equal(incrementalHover?.documentation, 'Current event.');
    assert.equal(
      updated.slice(incrementalHover!.range.start, incrementalHover!.range.end),
      'current'
    );
    assert.equal(await session.hover(fileName, staleOffset), undefined);
    assert.ok(incrementalDefinition);
    assert.equal(
      updated.slice(
        incrementalDefinition.originRange.start,
        incrementalDefinition.originRange.end
      ),
      'current'
    );

    await registry.removeOverlays([fileName]);
    const restored = await session.analyzeFile(fileName);
    assert.deepEqual(restored.diagnostics, initial.diagnostics);
    assert.deepEqual(
      await session.hover(fileName, initialOffset),
      initialHover
    );
  });
}

for (const mode of modes) {
  test(`${mode} retains native conversion and reflection without generated descriptions`, async (t) => {
    const source =
      imports +
      markup(
        '<div ?inert=${true} ?autofocus=${true}></div><video ?playsinline=${true}></video>'
      );
    const {registry, analyze} = await project(t, source, mode);

    for (const strict of [false, true]) {
      const result = await analyze({strict});
      assert.deepEqual(result.diagnostics, []);
      assert.deepEqual(result.issues, []);
    }

    const session = createTemplateAnalysisSession(registry, {strict: true});
    for (const name of ['inert', 'autofocus', 'playsinline']) {
      const offset = source.indexOf('?' + name) + 2;
      const hover = await session.hover(fileName, offset);
      assert.equal(hover?.typeText, 'boolean', name);
    }
  });

  test(`${mode} distinguishes native event names from erroneous payloads`, async (t) => {
    const source =
      imports +
      [
        'declare global { interface HTMLElementEventMap { bad: NonexistentType } }',
        markup('<button @bad=${() => {}} @absent=${() => {}}></button>'),
      ].join('\n');
    const {registry, analyze} = await project(t, source, mode);
    const result = await analyze({
      strict: true,
      rules: {'no-unknown-event': 'error'},
    });

    assert.deepEqual(result.ids, ['no-unknown-event']);
    assert.deepEqual(result.names, ['absent']);
    assert.deepEqual(result.issues, []);

    const session = createTemplateAnalysisSession(registry, {
      strict: true,
      rules: {'no-unknown-event': 'error'},
    });
    const hover = await session.hover(fileName, source.indexOf('@bad') + 1);
    assert.equal(hover?.signature, '(event) @bad');
    assert.equal(hover?.typeText, undefined);
  });

  test(`${mode} retains session events when the platform event map is unavailable`, async (t) => {
    const source =
      imports +
      markup('<button @custom=${() => {}} @unknown=${() => {}}></button>');
    const {analyze} = await project(t, source, mode, {}, {lib: ['ESNext']});
    const result = await analyze({
      strict: true,
      rules: {'no-unknown-event': 'error'},
      htmlData: [{events: ['custom']}],
    });

    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.names, []);
    assert.deepEqual(result.codes, ['binding-type-unavailable']);
    assert.equal(
      result.issues[0]?.range?.start,
      source.indexOf('@unknown') + 1
    );
  });

  test(`${mode} offers native values independently of diagnostic recognition`, async (t) => {
    const source =
      imports +
      [
        'class Card extends LitElement {',
        '  static properties = {level: {attribute: "amount", type: String}};',
        '  declare level: 1 | 2;',
        '}',
        'customElements.define("x-card", Card);',
        markup(
          '<img loading=""><form method=""></form><link crossorigin=""><video preload=""></video><div loading=""></div><x-card amount=""></x-card>'
        ),
      ].join('\n');
    const {registry} = await project(t, source, mode);
    const session = createTemplateAnalysisSession(registry, {strict: true});
    const labels = async (name: string) => {
      const offset = source.indexOf(name) + name.length;
      return (await session.complete(fileName, offset)).map(({label}) => label);
    };

    assert.deepEqual(await labels('loading="'), ['eager', 'lazy']);
    assert.deepEqual(await labels('method="'), ['dialog', 'get', 'post']);
    assert.deepEqual(await labels('crossorigin="'), [
      'anonymous',
      'use-credentials',
    ]);
    assert.deepEqual(await labels('preload="'), ['auto', 'metadata', 'none']);
    assert.deepEqual(await labels('loading="'), ['eager', 'lazy']);
    const wrongElement =
      source.indexOf('<div loading="') + '<div loading="'.length;
    assert.deepEqual(
      (await session.complete(fileName, wrongElement)).map(({label}) => label),
      []
    );
    assert.deepEqual(await labels('amount="'), []);
  });

  test(`${mode} does not restore displaced component names from session HTML data`, async (t) => {
    const source =
      imports +
      [
        'class Card extends LitElement {',
        '  static properties = {',
        '    variant: {attribute: "appearance"},',
        '    hiddenValue: {attribute: false},',
        '  };',
        '  variant = "wide";',
        '  hiddenValue = true;',
        '}',
        'customElements.define("x-card", Card);',
        markup(
          '<x-card variant="wide" hiddenvalue="x"></x-card><x-card ></x-card><x-card ?></x-card>'
        ),
      ].join('\n');
    const {registry} = await project(t, source, mode);
    const htmlData = [
      {
        attributes: [
          {name: 'variant'},
          {name: 'hiddenvalue'},
          {name: 'tenant'},
          {name: 'sessionflag', values: 'v' as const},
        ],
      },
    ];
    const enabled = createTemplateAnalysisSession(registry, {
      strict: true,
      htmlData,
    });
    const disabled = createTemplateAnalysisSession(registry, {
      strict: true,
      rules: {'no-unknown-attribute': 'off'},
      htmlData,
    });

    assert.deepEqual(
      (await enabled.analyzeFile(fileName)).diagnostics.map(({range}) =>
        source.slice(range.start, range.end)
      ),
      ['variant', 'hiddenvalue']
    );
    assert.deepEqual((await disabled.analyzeFile(fileName)).diagnostics, []);

    const ordinaryOffset = source.indexOf('<x-card >') + '<x-card '.length;
    const toggleOffset = source.lastIndexOf('<x-card ?') + '<x-card ?'.length;
    for (const session of [enabled, disabled]) {
      const ordinary = (await session.complete(fileName, ordinaryOffset)).map(
        ({label}) => label
      );
      assert.ok(ordinary.includes('appearance'));
      assert.ok(ordinary.includes('tenant'));
      assert.ok(ordinary.includes('sessionflag'));
      assert.ok(!ordinary.includes('variant'));
      assert.ok(!ordinary.includes('hiddenvalue'));

      const toggle = (await session.complete(fileName, toggleOffset)).map(
        ({label}) => label
      );
      assert.ok(toggle.includes('sessionflag'));
      assert.ok(!toggle.includes('tenant'));
      assert.ok(!toggle.includes('variant'));
      assert.ok(!toggle.includes('hiddenvalue'));
    }
  });

  test(`${mode} merges session event names with specific presentation evidence`, async (t) => {
    const source =
      imports +
      [
        'const listener = () => {};',
        '/** @fires save - Saved changes. */',
        'class Card extends HTMLElement {}',
        'customElements.define("x-card", Card);',
        markup(
          '<button @click=${listener}></button><x-card @save=${listener} @custom=${listener}></x-card><button @></button><x-card @></x-card>'
        ),
      ].join('\n');
    const {registry, analyze} = await project(t, source, mode);
    const options = {
      strict: true,
      rules: {'no-unknown-event': 'error'},
      htmlData: [{events: ['click', 'save', 'custom']}],
    } as const;
    const result = await analyze(options);
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.issues, []);

    const session = createTemplateAnalysisSession(registry, options);
    const click = await session.hover(fileName, source.indexOf('@click') + 1);
    assert.equal(click?.typeText, 'PointerEvent');
    assert.ok(click?.documentation);
    const save = await session.hover(fileName, source.indexOf('@save') + 1);
    assert.equal(save?.documentation, 'Saved changes.');
    const custom = await session.hover(fileName, source.indexOf('@custom') + 1);
    assert.equal(custom?.signature, '(event) @custom');

    const nativeOffset = source.indexOf('<button @>') + '<button @'.length;
    const native = await session.complete(fileName, nativeOffset);
    const nativeClick = native.filter(({label}) => label === 'click');
    assert.equal(nativeClick.length, 1);
    assert.ok(nativeClick[0]?.documentation);

    const componentOffset = source.indexOf('<x-card @>') + '<x-card @'.length;
    const component = await session.complete(fileName, componentOffset);
    const componentSave = component.filter(({label}) => label === 'save');
    assert.equal(componentSave.length, 1);
    assert.equal(componentSave[0]?.documentation, 'Saved changes.');
    assert.deepEqual(componentSave[0]?.componentEvent, {tagName: 'x-card'});
    assert.ok(component.some(({label}) => label === 'custom'));
  });

  test(`${mode} warm native name completion avoids checker requests`, async (t) => {
    const source =
      imports +
      [
        markup('<input >'),
        markup('<button ></button>'),
        markup('<div ></div>'),
        markup('<img >'),
      ].join('\n');
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness: mode,
      currentDirectory,
      rootFiles: [fileName],
      files: [{fileName, text: source}],
      compilerOptions: {strict: true, skipLibCheck: true},
      collectTiming: true,
    });
    t.onTestFinished(() => registry.dispose());
    const session = createTemplateAnalysisSession(registry);

    for (const tag of ['input', 'button', 'div', 'img']) {
      const offset = source.indexOf('<' + tag + ' ') + tag.length + 2;
      await session.complete(fileName, offset);
      await registry.resetTimingInfo();
      await session.complete(fileName, offset);
      assert.equal(
        (await registry.getTimingInfo()).totals.requestCount,
        0,
        tag
      );
    }
  });
}

for (const mode of modes) {
  test(`${mode} event name checks defer payload and skip DOM for custom positives`, async (t) => {
    const source =
      imports +
      [
        'const listener = () => {};',
        markup(
          '<button @click=${listener} @input=${listener} @blur=${listener} @focus=${listener} @mousedown=${listener}></button>'
        ),
      ].join('\n');
    const registry = await createRegistrySession({
      mode: 'standalone',
      eagerness: mode,
      currentDirectory,
      rootFiles: [fileName],
      files: [{fileName, text: source}],
      compilerOptions: {strict: true, skipLibCheck: true},
      collectTiming: true,
    });
    t.onTestFinished(() => registry.dispose());
    const options = {
      strict: true,
      rules: {'no-unknown-event': 'error'},
    } as const;
    const native = createTemplateAnalysisSession(registry, options);
    await native.analyzeFile(fileName);
    await registry.resetTimingInfo();
    await native.analyzeFile(fileName);
    assert.equal((await registry.getTimingInfo()).totals.requestCount, 6);

    const custom = createTemplateAnalysisSession(registry, {
      ...options,
      rules: {'no-unknown-event': 'error', 'no-unknown-tag-name': 'off'},
      htmlData: [{events: ['click', 'input', 'blur', 'focus', 'mousedown']}],
    });
    await custom.analyzeFile(fileName);
    await registry.resetTimingInfo();
    await custom.analyzeFile(fileName);
    const timing = await registry.getTimingInfo();
    assert.equal(timing.totals.requestCount, 1, JSON.stringify(timing));
  });

  test(`${mode} session tags preserve native and component documentation`, async (t) => {
    const source =
      imports +
      [
        '/** Session component. */',
        'class Card extends HTMLElement {}',
        'customElements.define("x-card", Card);',
        markup('<but'),
        markup('<x'),
      ].join('\n');
    const {registry} = await project(t, source, mode);
    const session = createTemplateAnalysisSession(registry, {
      htmlData: [
        {tag: 'button', attributes: [{name: 'custom'}]},
        {tag: 'x-session', attributes: [{name: 'custom'}]},
        {tag: 'x-card', attributes: [{name: 'custom'}]},
      ],
    });

    const nativeOffset = source.indexOf('<but') + '<but'.length;
    const native = (await session.complete(fileName, nativeOffset)).filter(
      ({label}) => label === 'button'
    );
    assert.equal(native.length, 1);
    assert.ok(native[0]?.documentation);

    const componentOffset = source.indexOf('<x') + '<x'.length;
    const component = await session.complete(fileName, componentOffset);
    const custom = component.filter(({label}) => label === 'x-session');
    assert.equal(custom.length, 1);
    const card = component.filter(({label}) => label === 'x-card');
    assert.equal(card.length, 1);
    assert.equal(card[0]?.documentation, 'Session component.');
  });
}
