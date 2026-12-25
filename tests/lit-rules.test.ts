import {extra} from '../packages/analyzer-core/test/extra/rule.js';
import {contextFor} from '../packages/analyzer-core/dist/project-context.js';
import assert from 'node:assert/strict';
import {vi, test} from 'vitest';
import {join} from 'node:path';
import {
  createTemplateAnalysisSession,
  type TemplateAnalysisOptions,
} from '../packages/analyzer-core/dist/index.js';
import {TemplateAnalysisSessionImpl} from '../packages/analyzer-core/dist/template/analysis.js';
import {builtins} from '../packages/analyzer-core/dist/template/rules/builtins.js';
import {RulePolicy} from '../packages/analyzer-core/dist/template/rule-engine/policy.js';
import type {RuleDefinition} from '../packages/analyzer-core/dist/template/rule-engine/context.js';

import {
  currentDirectory,
  fileName,
  imports,
  markup,
  project,
} from '../packages/analyzer-core/test/rule-fixture.js';

const mismatch = 'no-incompatible-type-binding';
const invalid = 'no-invalid-directive-binding';
const toggle = 'no-invalid-boolean-binding';

test('the built-in rule matrix stays exhaustive and session overrides are validated', () => {
  const groups = [
    [
      'error',
      'error',
      'boolean-in-attribute-binding complex-attribute-binding expressionless-property-binding incompatible-type-binding invalid-attribute-name invalid-boolean-binding invalid-directive-binding invalid-tag-name missing-generic-element-type-definition noncallable-event-binding nullable-attribute-binding',
    ],
    ['warn', 'error', 'invalid-css incompatible-property-type unclosed-tag'],
    ['warn', 'warn', 'unintended-mixed-binding'],
    [
      'off',
      'warn',
      'missing-import property-visibility-mismatch unknown-attribute unknown-property unknown-slot unknown-tag-name',
    ],
    [
      'off',
      'off',
      'legacy-attribute missing-element-type-definition unknown-event',
    ],
  ];

  assert.deepEqual(
    builtins.map((item) => [item.id, item.defaults, item.strict]).sort(),
    groups
      .flatMap(([a, b, names]) =>
        names.split(' ').map((name) => ['no-' + name, a, b])
      )
      .sort()
  );

  for (const [options, error] of [
    [{strict: 1}, /strict/],
    [{rules: {custom: 'off'}}, /custom/],
    [{rules: {[toggle]: 'warning'}}, /no-invalid-boolean/],
    [{rules: null}, /rules/],
  ] as const)
    assert.throws(
      () =>
        new RulePolicy(builtins, options as unknown as TemplateAnalysisOptions),
      error
    );

  assert.throws(
    () => new RulePolicy([...builtins, ...builtins], {}),
    /Duplicate/
  );
});

for (const mode of ['lazy', 'eager'] as const) {
  test(`${mode} reports the generic registration once at the configured level`, async (t) => {
    const source =
      imports +
      `
class List<T = string> extends HTMLElement { items!: T[]; }
customElements.define('x-list', List);
`;
    const {analyze} = await project(t, source, mode);
    const id = 'no-missing-generic-element-type-definition';
    const general = 'no-missing-element-type-definition';

    for (const strict of [false, true]) {
      const result = await analyze({strict});
      assert.deepEqual(result.ids, [id]);
      assert.deepEqual(result.names, ["'x-list'"]);
      assert.equal(result.diagnostics[0].severity, 'error');
    }

    const warning = await analyze({rules: {[general]: 'error', [id]: 'warn'}});
    assert.deepEqual(warning.ids, [id]);
    assert.equal(warning.diagnostics[0].severity, 'warning');
    const muted = await analyze({rules: {[general]: 'error', [id]: 'off'}});
    assert.deepEqual(muted.ids, []);
  });

  test(
    mode +
      ' shares policy, ordering, suppression and immutable documents with an extra trusted rule',
    async (t) => {
      const source =
        imports +
        markup(
          '😀\r\n<!-- @ts-ignore --> <!-- ok --><div><input .value></div><input .v\\u0061lue><span>'
        ) +
        '\n' +
        markup('<style>broken {</style>');
      const {registry, analyze} = await project(t, source, mode);
      const options = {
        strict: true,
        rules: {extra: 'error', 'no-unclosed-tag': 'off'},
      } as const;
      const session = new TemplateAnalysisSessionImpl(registry, options, [
        ...builtins,
        extra,
      ]);
      Object.assign(options.rules, {extra: 'off', 'no-unclosed-tag': 'error'});
      const selected = await session.analyzeFile(fileName);
      assert.deepEqual(
        selected.diagnostics.map((item) => [
          item.source,
          item.severity,
          source.slice(item.range.start, item.range.end),
        ]),
        [
          ['extra', 'error', 'v\\u0061lue'],
          ['no-expressionless-property-binding', 'error', 'v\\u0061lue'],
          ['no-invalid-css', 'error', 'broken'],
          ['no-invalid-css', 'error', ''],
        ]
      );

      assert.ok(Object.isFrozen(selected.diagnostics));
      const other = await analyze();
      assert.deepEqual(other.ids, [
        'no-expressionless-property-binding',
        'no-unclosed-tag',
        'no-invalid-css',
        'no-invalid-css',
      ]);
      assert.deepEqual(
        other.diagnostics.map(({severity}) => severity),
        ['error', 'warning', 'warning', 'warning']
      );
      assert.throws(
        () => createTemplateAnalysisSession(registry, options),
        /extra/
      );

      const strict = await new TemplateAnalysisSessionImpl(
        registry,
        {strict: true},
        [...builtins, extra]
      ).analyzeFile(fileName);
      assert.deepEqual(
        strict.diagnostics.map((item) => item.severity),
        ['warning', 'error', 'error', 'error', 'error']
      );
    }
  );

  test(
    mode + ' separates broad listeners from unavailable evidence',
    async (t) => {
      const source =
        imports +
        [
          'type Callback = Function;',
          'declare const broad: Function, alias: Callback, method: {handleEvent: Callback};',
          'declare const missing: MissingType, opaque: unknown;',
          'declare const unresolved: {handleEvent: MissingType};',
          'declare const mixed: Function | {handleEvent(): void} | null | number;',
          markup(
            '<button @click=${broad} @blur=${alias} @focus=${method}></button>'
          ),
          markup(
            '<button @keydown=${missing} @keyup=${opaque} @input=${unresolved} @drop=${absent}></button>'
          ),
          markup('<button @change=${mixed}></button>'),
        ].join('\n');
      const {analyze} = await project(t, source, mode);
      const rule = 'no-noncallable-event-binding';

      for (const level of ['error', 'off'] as const) {
        const result = await analyze({rules: {[rule]: level}});
        assert.deepEqual(result.ids, level === 'error' ? [rule] : []);
        assert.deepEqual(result.names, level === 'error' ? ['change'] : []);
        assert.deepEqual(
          result.issues.map(({code, range}) => {
            assert.ok(range);
            return [code, source.slice(range.start, range.end)];
          }),
          [
            ['binding-type-unavailable', 'keydown'],
            ['binding-type-unavailable', 'keyup'],
            ['binding-type-unavailable', 'input'],
            ['binding-type-unavailable', 'drop'],
          ]
        );
      }
    }
  );

  test(
    mode + ' checks tuple writes independently of Array conversion',
    async (t) => {
      const source =
        imports +
        [
          'export class Pairs extends LitElement {',
          '  static properties = {pair: {type: Array}, frozen: {type: Array}};',
          '  pair!: [string, string];',
          '  frozen!: readonly [string, string];',
          '}',
          'customElements.define("x-pairs", Pairs);',
          'declare global { interface HTMLElementTagNameMap { "x-pairs": Pairs } }',
          'declare const el: Pairs, pair: [string, string], frozen: readonly [string, string];',
          'declare const short: [string], mixed: [string, number];',
          'el.pair = pair; el.frozen = frozen; el.frozen = pair;',
          'el.pair = short; el.frozen = mixed; el.pair = frozen;',
          markup('<x-pairs .pair=${pair} .frozen=${frozen}></x-pairs>'),
          markup('<x-pairs .frozen=${pair}></x-pairs>'),
          markup('<x-pairs .pair=${short} .frozen=${mixed}></x-pairs>'),
          markup('<x-pairs .pair=${frozen}></x-pairs>'),
        ].join('\n');
      const {registry, analyze} = await project(t, source, mode);
      const rejected = [
        ['pair', 'short'],
        ['frozen', 'mixed'],
        ['pair', 'frozen'],
      ] as const;

      for (const level of ['off', 'error'] as const) {
        const result = await analyze({
          rules: {'no-incompatible-property-type': level},
        });

        assert.deepEqual(result.codes, []);
        assert.deepEqual(result.ids, [mismatch, mismatch, mismatch]);
        assert.deepEqual(
          result.diagnostics.map(({range}) => range.start),
          rejected.map(([field, value]) =>
            source.indexOf(field + '=${' + value + '}')
          )
        );
      }

      await contextFor(registry).read(
        registry.current()!,
        async ({program}) => {
          const direct = await program.getSemanticDiagnostics(fileName);
          assert.deepEqual(
            direct.map((item) => item.pos),
            rejected.map(([field, value]) =>
              source.indexOf('el.' + field + ' = ' + value)
            )
          );
        }
      );
    }
  );

  test(
    mode + ' resolves DOM writes and separates toggle causes under overrides',
    async (t) => {
      const source =
        imports +
        'type HTMLElementTagNameMap={input:never};' +
        markup(
          '<input .value=${"ok"} ?disabled=${true}><input .value=${1} ?disabled=${1}><input ?type=${true}><input ?type=${123}><input ?disabled=${null}><input ?disabled=${undefined}>'
        );

      const {analyze} = await project(t, source, mode);
      const result = await analyze();
      assert.deepEqual(result.codes, []);
      assert.deepEqual(result.names, ['value', 'disabled', 'type', 'type']);
      assert.deepEqual(result.ids, [mismatch, mismatch, toggle, toggle]);
      assert.deepEqual((await analyze({rules: {[toggle]: 'off'}})).ids, [
        mismatch,
        mismatch,
      ]);
    }
  );

  test(
    mode +
      ' checks element values separately from directive placement, arity and payload',
    async (t) => {
      const source =
        imports +
        "import {live} from 'lit/directives/live.js';import {repeat as each} from 'lit/directives/repeat.js';import {ref} from 'lit/directives/ref.js';" +
        markup(
          '<div ${42} ${each([],()=>1)} ${ref(()=>{})}></div><input .value=${live()}><input .value=${live(42)}>'
        );

      const {analyze} = await project(t, source, mode);

      for (const a of ['off', 'error'] as const)
        for (const b of ['off', 'error'] as const) {
          const result = await analyze({rules: {[mismatch]: a, [invalid]: b}});
          assert.deepEqual(result.codes, []);
          assert.deepEqual(
            result.ids,
            [mismatch, invalid, invalid, mismatch].filter(
              (id) => (id === mismatch ? a : b) === 'error'
            )
          );

          assert.deepEqual(
            result.names,
            ['42', 'each([],()=>1)', 'value', 'value'].filter(
              (_, i) => (i === 0 || i === 3 ? a : b) === 'error'
            )
          );
        }
    }
  );
}

test('static, mixed and malformed attributes respect structural priority', async (t) => {
  const source =
    imports +
    markup(
      '<input ?disabled @click .value="static"><input required?=${true} value="{{foo}}"><input value=${1}}><input .value=${"ok"}/><p title="${1}%"><li>ok'
    ) +
    markup('<style>.a{color:${1}}</style>') +
    markup('<input .unfinished=');
  const {analyze} = await project(t, source);
  const result = await analyze({rules: {'no-legacy-attribute': 'warn'}});
  assert.deepEqual(result.names, [
    'disabled',
    'click',
    'value',
    'required?',
    'value',
    'value',
  ]);
  assert.deepEqual(result.ids, [
    ...Array(3).fill('no-expressionless-property-binding'),
    'no-legacy-attribute',
    'no-legacy-attribute',
    'no-unintended-mixed-binding',
  ]);
  assert.deepEqual(
    (
      await analyze({
        rules: {
          'no-expressionless-property-binding': 'off',
          'no-unintended-mixed-binding': 'off',
        },
      })
    ).ids,
    []
  );
});

test('concurrent sessions isolate profiles and retain a pending trusted check through cancellation or replacement', async (t) => {
  const source = imports + markup('<div>');
  const {registry} = await project(t, source, 'eager');
  const sessions = [
    {},
    {strict: true},
    {strict: true, rules: {'no-unclosed-tag': 'off' as const}},
  ].map((options) => createTemplateAnalysisSession(registry, options));
  assert.deepEqual(
    (
      await Promise.all(
        sessions.map((session) => session.analyzeFile(fileName))
      )
    ).map((result) => result.diagnostics[0]?.severity),
    ['warning', 'error', undefined]
  );

  for (const cancel of [true, false]) {
    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const controller = new AbortController();
    const definition: RuleDefinition = {
      id: 'extra',
      defaults: 'warn',
      strict: 'error',
      create({checks}, report) {
        return {
          async file() {
            const original = await checks.source();
            entered.resolve();
            await gate.promise;
            assert.equal(original?.text, source);
            report({range: {start: 0, end: 1}, message: 'late'});
          },
        };
      },
    };

    const session = new TemplateAnalysisSessionImpl(registry, {}, [
      ...builtins,
      definition,
    ]);
    const pending = session.analyzeFile(fileName, {signal: controller.signal});
    await entered.promise;
    if (cancel) controller.abort();
    else await registry.update([{fileName, text: source + ' '}]);
    gate.resolve();
    await assert.rejects(pending, /aborted|superseded/i);
    assert.equal(session.current(), undefined);
  }
});

test('ignore boundaries preserve nested template diagnostics, issues and property features', async (t) => {
  const source =
    imports +
    "import './counter-element.js';" +
    markup(
      '<!-- @ts-ignore --><counter-element .count=${"bad"}><div>${missing}${html`<input .value=${1}>`}</div></counter-element><input .value=${2}><!-- @ts-ignore ${1} --><input .value=${3}><style>/* @ts-ignore */</style><input .value=${4}>'
    );

  const {registry} = await project(t, source);
  const session = createTemplateAnalysisSession(registry);
  const result = await session.analyzeFile(fileName);
  assert.deepEqual(
    result.diagnostics.map((item) => item.range.start),
    [...source.matchAll(/\.value/g)].map((item) => item.index + 1)
  );

  assert.ok(
    result.issues.some((item) => item.code === 'binding-type-unavailable')
  );

  assert.equal(
    (await session.hoverProperty(fileName, source.indexOf('.count') + 2))?.name,
    'count'
  );
});

test('native augmentation, readonly, inherited platform members and asymmetric overrides', async (t) => {
  const source =
    imports +
    [
      'declare global { interface HTMLInputElement { extra: number; readonly frozen:string; get variant():number; set variant(v:string); } }',
      'class Widget extends HTMLElement {}',
      'class Override extends HTMLElement { override popover: any=0; }',
      'customElements.define("x-widget",Widget);customElements.define("x-override",Override);',
      markup(
        '<input .extra=${"x"} .frozen=${1} .variant=${1}><input .variant=${"s"}><x-widget .popover=${1}></x-widget><x-override .popover=${1}></x-override>'
      ),
    ].join('\n');
  const {analyze, registry} = await project(t, source);
  const result = await analyze();
  assert.deepEqual(result.names, ['extra', 'variant', 'popover']);
  assert.deepEqual(result.codes, ['binding-type-unavailable']);
  await registry.update([
    {fileName, text: source.replace('extra: number', 'extra: string')},
  ]);
  assert.deepEqual((await analyze()).names, ['variant', 'popover']);
});

test('no DOM library leaves native writes incomplete', async (t) => {
  const {analyze} = await project(
    t,
    imports + markup('<input .value=${1}><svg><circle .id=${1}/></svg>'),
    'lazy',
    {},
    {lib: ['lib.es2022.d.ts']}
  );

  const result = await analyze({strict: true});
  assert.deepEqual(result.ids, []);
  assert.deepEqual(result.codes, [
    'unknown-template-component',
    'unknown-template-component',
  ]);
});

test('unknown names need evidence and slots belong to direct children', async (t) => {
  const source =
    imports +
    [
      '/**',
      ' * @slot header - heading',
      ' * @fires save - saved',
      ' */',
      'class Card extends HTMLElement {}',
      'customElements.define("x-card",Card);',
      markup(
        '<x-card @save=${()=>1} @oops=${()=>2}><b slot="header"><i></i></b><span slot="absent"></span><p></p><div slot=${"dynamic"}></div></x-card><input .missing=${1} foo="" aria-expanded=${true} data-foo="1" ?readonly=${true} @click=${()=>{}}><unknown-thing .oops=${1}></unknown-thing>'
      ),
    ].join('\n');
  const {analyze} = await project(t, source);
  assert.deepEqual((await analyze()).ids, []);
  const result = await analyze({
    strict: true,
    rules: {'no-unknown-event': 'error'},
  });

  assert.deepEqual(result.names, [
    'oops',
    'absent',
    'p',
    'missing',
    'foo',
    'unknown-thing',
  ]);
  assert.deepEqual(result.ids, [
    'no-unknown-event',
    'no-unknown-slot',
    'no-unknown-slot',
    'no-unknown-property',
    'no-unknown-attribute',
    'no-unknown-tag-name',
  ]);
});

const config = [
  'class Card extends LitElement {',
  'static properties={mode:{},size:{type:Number,attribute:"data-size"},active:{type:Boolean,attribute:"is-active"},hiddenField:{attribute:false},opaque:{converter(){throw Error()}},out:{converter:{toAttribute(){throw Error()}}},items:{type:Array},data:{type:Object}};',
  'mode:"compact"|"full"="compact"; size=0;active=false;hiddenField=0;opaque=0;out="";items=[];data={};',
  '}customElements.define("x-card",Card);',
].join('\n');

test('real Lit mappings and conversion keep finite values, aliases, serialization and removal distinct', async (t) => {
  const source =
    imports +
    config +
    [
      'declare const broad:string, nullable:string|null, some:1|"bad", allowed:"full"|"compact";',
      markup(
        '<x-card mode="compact" data-size="12" ?is-active=${true} out=${1}></x-card><x-card mode=${allowed} data-size=${2}></x-card>'
      ),
      markup(
        '<x-card mode="wrong" data-size=${some} ?is-active=${"no"}></x-card><x-card mode=${broad} data-size="abc"></x-card>'
      ),
      markup(
        '<x-card mode=${"invalid"} data-size=${broad} ?active=${true} ?hiddenField=${true} opaque=${2} items="[]" data="{}"></x-card>'
      ),
      markup(
        '<input disabled><input disabled="" aria-expanded=${false} title="a${1}${2}"><input disabled=${false} title=${nullable} value=${{}}><input maxlength=${false} title="${nullable}${nothing}">'
      ),
    ].join('\n');
  const {analyze} = await project(t, source);
  const result = await analyze();
  assert.deepEqual(result.names, [
    'mode',
    'data-size',
    'is-active',
    'mode',
    'data-size',
    'mode',
    'data-size',
    'disabled',
    'title',
    'value',
    'maxlength',
  ]);
  assert.deepEqual(result.ids.slice(-4), [
    'no-boolean-in-attribute-binding',
    'no-nullable-attribute-binding',
    'no-complex-attribute-binding',
    'no-boolean-in-attribute-binding',
  ]);
  assert.deepEqual(result.codes, [
    'unknown-template-member',
    'unknown-template-member',
    ...Array(3).fill('attribute-conversion-unavailable'),
  ]);
  assert.deepEqual(
    (
      await analyze({
        rules: {
          'no-boolean-in-attribute-binding': 'off',
          'no-nullable-attribute-binding': 'off',
          'no-complex-attribute-binding': 'off',
        },
      })
    ).ids,
    Array(7).fill(mismatch)
  );
});

test('nothing follows checker nullability and noChange omits writes across alternatives', async (t) => {
  for (const strictNullChecks of [true, false]) {
    const source =
      imports +
      [
        'declare const bad:string|typeof noChange,good:number|typeof noChange;',
        markup(
          '<input .value=${nothing}><input .value=${noChange}><input .maxLength=${bad}><input .maxLength=${good}><input @click=${nothing} title=${nothing} ?disabled=${nothing}><div>${nothing}${noChange}</div>'
        ),
      ].join('\n');
    const {analyze} = await project(t, source, 'lazy', {}, {strictNullChecks});
    const result = await analyze();
    assert.deepEqual(
      result.names,
      strictNullChecks ? ['value', 'maxLength'] : ['maxLength']
    );

    assert.deepEqual(result.codes, []);
  }
});

test('real directive families, a local impostor, child output and known bad alternatives', async (t) => {
  const source =
    imports +
    [
      "import {classMap} from 'lit/directives/class-map.js';import {styleMap} from 'lit/directives/style-map.js';import {ifDefined} from 'lit/directives/if-defined.js';import {unsafeHTML} from 'lit/directives/unsafe-html.js';import {ref} from 'lit/directives/ref.js';import {repeat} from 'lit/directives/repeat.js';",
      "import {Directive,directive,type DirectiveResult} from 'lit/directive.js';",
      'const live=(x:number)=>x;declare const x:string|null,opaque:DirectiveResult, alternative:DirectiveResult|number;',
      'class Label extends Directive {render(){throw Error();return 42;}} const label=directive(Label);',
      'class Update extends Label {update(){return "text"}} const update=directive(Update);',
      markup(
        '<div class="x ${classMap({})}" style=${styleMap({})} title=${ifDefined(x)}>${unsafeHTML("x")}${repeat([],()=>1)}${1}${[1,2]}${html`<br>`}${document.body}${null}</div>'
      ),
      markup(
        '<div title=${classMap({})} class="${classMap({})}${1}" .style=${styleMap({})} id=${unsafeHTML("x")}>${ref(()=>{})}</div>'
      ),
      markup(
        '<input .value=${live(42)}><input .value=${label()}><input .value=${update()}><input .value=${alternative}><div ${opaque}></div>'
      ),
    ].join('\n');
  const {analyze} = await project(t, source);
  const result = await analyze();
  assert.deepEqual(result.ids, [
    ...Array(5).fill(invalid),
    mismatch,
    mismatch,
    mismatch,
  ]);
  assert.deepEqual(
    result.codes,
    Array(2).fill('unsupported-lit-binding-value')
  );
});

test('source-local declarations work without templates and preserve explicit opt-ins', async (t) => {
  const source =
    imports +
    [
      'class Widget extends LitElement {',
      ' static properties={first:{attribute:"not valid"},label:{type:Number},amount:{},internal:{state:true},secret:{},ignored:{attribute:false},ok:{type:Number}};',
      ' first="";label="";amount=0;internal="";private secret="";ignored=0;ok=1;',
      '}',
      'customElements.define("x-widget",Widget);',
      'class Bad extends HTMLElement{};customElements.define("bad",Bad);',
    ].join('\n');
  const {analyze} = await project(t, source);
  const result = await analyze({
    strict: true,
    rules: {'no-missing-element-type-definition': 'error'},
  });

  assert.deepEqual(result.names, [
    '"not valid"',
    'Number',
    'amount',
    'internal',
    'secret',
    '"x-widget"',
    '"bad"',
  ]);
  assert.deepEqual(result.ids, [
    'no-invalid-attribute-name',
    'no-incompatible-property-type',
    'no-incompatible-property-type',
    'no-property-visibility-mismatch',
    'no-property-visibility-mismatch',
    'no-missing-element-type-definition',
    'no-invalid-tag-name',
  ]);
  assert.deepEqual(
    (
      await analyze({
        rules: {
          'no-invalid-attribute-name': 'off',
          'no-invalid-tag-name': 'off',
          'no-incompatible-property-type': 'off',
        },
      })
    ).ids,
    []
  );
});

test('missing imports are opt-in, type-only paths do not count and intermediary updates invalidate reachability', async (t) => {
  const source =
    imports +
    "import type {Widget} from './widget.js';import './barrel.js';" +
    markup('<x-widget .count=${"bad"}></x-widget>');
  const widget =
    'export class Widget extends HTMLElement {count=0;}customElements.define("x-widget",Widget);';
  const {registry, analyze} = await project(t, source, 'eager', {
    'widget.ts': widget,
    'barrel.ts': 'export {};',
    'bootstrap.ts': "import './widget.js';",
  });

  const options = {rules: {'no-missing-import': 'error' as const}};
  assert.deepEqual((await analyze()).ids, [mismatch]);
  assert.deepEqual((await analyze(options)).ids, [
    'no-missing-import',
    mismatch,
  ]);
  const barrel = join(currentDirectory, 'src/barrel.ts');

  for (const [text, expected] of [
    ["export * from './widget.js';", [mismatch]],
    ["import './rules.js';", ['no-missing-import', mismatch]],
    ["import('./widget.js');", [mismatch]],
    ["import './missing.js';", [mismatch]],
  ] as const) {
    await registry.update([{fileName: barrel, text}]);
    const result = await analyze(options);
    assert.deepEqual(result.ids, expected);
    if (text.includes('missing') || text.includes('import('))
      assert.ok(result.codes.includes('import-path-unavailable'));
  }
});

test('inherited, named, computed and shadowed conversion evidence follows the active overlay', async (t) => {
  const base = [
    'import {LitElement} from "lit";',
    'const key="fromAttribute";const named=()=>{throw Error("must never execute")};',
    'export class Base extends LitElement {',
    'static properties={count:{type:Number,attribute:"qty"},custom:{converter:named},computed:{converter:{[key]:named}},own:{converter:{fromAttribute:named}},flag:{type:Boolean,attribute:"is-ready"}};',
    'count=1;custom=0;computed=0;own=0;flag=false;',
    '}',
  ].join('\n');
  const source =
    imports +
    "import {Base} from './base.js';class Item extends Base{}customElements.define('x-item',Item);" +
    markup(
      '<x-item qty="invalid" custom=${1} computed=${1} own=${1} ?is-ready=${1} ?flag=${1}></x-item>'
    );

  const {registry, analyze} = await project(t, source, 'lazy', {
    'base.ts': base,
  });

  const initial = await analyze();
  assert.deepEqual(initial.names, ['qty', 'is-ready']);
  assert.deepEqual(initial.codes, [
    ...Array(3).fill('attribute-conversion-unavailable'),
    'unknown-template-member',
  ]);

  for (const text of [
    base.replace('type:Number', 'type:Number,converter:named'),
    base + '\nconst Number=()=>0;',
  ]) {
    await registry.update([
      {fileName: join(currentDirectory, 'src/base.ts'), text},
    ]);
    const next = await analyze();
    assert.deepEqual(next.names, ['is-ready']);
    assert.equal(
      next.codes.filter((code) => code === 'attribute-conversion-unavailable')
        .length,
      4
    );
  }
});

test('paired JS conversion uses declaration writes without invoking the implementation', async (t) => {
  const source =
    imports +
    "import 'paired';" +
    markup('<x-paired number="bad" .count=${"bad"}></x-paired>');
  const {analyze} = await project(t, source, 'lazy', {
    '../node_modules/paired/package.json': JSON.stringify({
      name: 'paired',
      exports: {'.': {types: './index.d.ts', default: './index.js'}},
    }),
    '../node_modules/paired/index.d.ts':
      'export declare class Paired extends HTMLElement {count:number} declare global {interface HTMLElementTagNameMap {"x-paired":Paired}}',
    '../node_modules/paired/index.js':
      'export class Paired extends HTMLElement {static properties={count:{attribute:"number",type:Number}}} customElements.define("x-paired",Paired);throw Error();',
  });

  assert.deepEqual((await analyze()).names, ['number', 'count']);
});

test('decorators, state and cross-file tag maps use canonical symbols', async (t) => {
  const source =
    imports +
    [
      "import {property as prop,state,customElement as register} from 'lit/decorators.js';",
      '@register("x-local") export class Local extends LitElement {',
      '@prop({type:String}) mode:"a"|"b"="a";',
      '@state() count=0;',
      '@state() private internal=1;',
      '@prop({type:Number}) text="";',
      '@prop({attribute:false}) private privateData=1;',
      '}',
      'const name="unresolved";customElements.define(name,Local);',
      'const fake={define(...args:unknown[]) {}};fake.define("bad",Local);',
    ].join('\n');
  const {analyze} = await project(
    t,
    source,
    'eager',
    {
      'map.d.ts':
        'import type {Local} from "./rules.js";declare global {interface HTMLElementTagNameMap {"x-local":Local}}',
    },
    {experimentalDecorators: true}
  );

  const result = await analyze({
    strict: true,
    rules: {'no-missing-element-type-definition': 'error'},
  });

  assert.deepEqual(result.names, ['count', 'Number']);
});

test('local and type-only registration evidence and conflicting scopes stay separate', async (t) => {
  const source =
    imports +
    [
      'class Local extends HTMLElement {count=0;}customElements.define("x-local",Local);',
      'class Other extends HTMLElement {count="";}const scoped=new CustomElementRegistry();scoped.define("x-local",Other);',
      'declare global {interface HTMLElementTagNameMap {"x-only":Other}}',
      markup('<x-local .count=${true}></x-local><x-only></x-only>'),
    ].join('\n');
  const {analyze} = await project(t, source);
  const result = await analyze({strict: true});
  assert.deepEqual(result.ids, []);
  assert.ok(result.codes.length);
});

test('opaque directives, mixed retained values, conditional removal and listener callability', async (t) => {
  const source =
    imports +
    [
      "import {ifDefined} from 'lit/directives/if-defined.js';",
      "import {nothing as clear,noChange as keep} from './reexport.js';",
      'declare const flag:string|null;declare const listener: {handleEvent():void}|(()=>void)|null;',
      'declare const dubious:{handleEvent:unknown},bad:{handleEvent:number},opaque:unknown;',
      markup(
        '<input .value=${ifDefined(flag)} title="x${keep}"><input @change=${listener} @bad=${bad} @missing=${dubious} @opaque=${opaque} @clear=${clear} @skip=${keep}>'
      ),
      markup('<div>${new Set([1,2])}${opaque}</div>'),
    ].join('\n');
  const {analyze} = await project(t, source, 'lazy', {
    'reexport.ts': "export {nothing,noChange} from 'lit';",
  });

  const result = await analyze();
  assert.deepEqual(result.names, ['value', 'bad']);
  assert.deepEqual(result.codes, [
    'attribute-conversion-unavailable',
    ...Array(3).fill('binding-type-unavailable'),
  ]);
});

test('native toggle constraints and a complex-only attribute target', async (t) => {
  const source =
    imports +
    [
      'class Entry extends LitElement {static properties={flag:{type:Boolean},value:{}};flag:boolean|string=false;value:{id:number}={id:1}}',
      'customElements.define("x-entry",Entry);',
      'function show<T extends boolean,U extends string,V>(good:T,bad:U,unknown:V){',
      markup(
        '<x-entry ?flag=${good} value=${1}></x-entry><input ?disabled=${bad}><input ?disabled=${unknown}>'
      ),
      '}',
    ].join('\n');
  const {analyze} = await project(t, source);
  const result = await analyze({
    rules: {'no-incompatible-property-type': 'off'},
  });

  assert.deepEqual(result.names, ['value', 'disabled']);
  assert.deepEqual(result.ids, ['no-complex-attribute-binding', mismatch]);
  assert.deepEqual(result.codes, ['binding-type-unavailable']);
});

test('instantiated field and literal writes agree with direct assignments in the captured program', async (t) => {
  const source =
    imports +
    [
      "import {ifDefined} from 'lit/directives/if-defined.js';",
      'class Base<T> extends HTMLElement { item!:T;mode:"a"|"b"="a"; label:string|undefined; }',
      'class Box extends Base<number>{}customElements.define("x-box",Box);',
      'declare const el:Box,input:HTMLInputElement,value:string|null;',
      'el.item=1;el.mode="b";input.value="ok";el.item="bad";el.mode="c";input.value=42;',
      markup(
        '<x-box .item=${1} .mode=${"b"} .label=${ifDefined(value)}></x-box><input .value=${"ok"}><x-box .item=${"bad"} .mode=${"c"}></x-box><input .value=${42}>'
      ),
    ].join('\n');
  const {registry, analyze} = await project(t, source);
  const result = await analyze();
  assert.deepEqual(result.names, ['item', 'mode', 'value']);
  assert.deepEqual(result.codes, []);
  await contextFor(registry).read(registry.current()!, async ({program}) => {
    const direct = await program.getSemanticDiagnostics(fileName);
    assert.equal(
      direct.filter((item) => item.code === 2322).length,
      result.diagnostics.length
    );
  });
});

test('child-only built-ins and aliases keep placement independent of helper outcomes', async (t) => {
  const source =
    imports +
    [
      "import {unsafeSVG as svg} from 'lit/directives/unsafe-svg.js';",
      "import {unsafeMathML as math} from 'lit/directives/unsafe-mathml.js';",
      "import {templateContent} from 'lit/directives/template-content.js';",
      "import {asyncAppend} from 'lit/directives/async-append.js';",
      "import {live} from 'lit/directives/live.js';",
      'declare const template:HTMLTemplateElement,items:AsyncIterable<number>;',
      markup(
        '<div>${svg("")}${math("")}${templateContent(template)}${asyncAppend(items)}</div><input value=${live("ok")} ?disabled=${live(true)}>'
      ),
      markup(
        '<input title=${svg("")} class=${math("")} style=${templateContent(template)} id=${asyncAppend(items)} @click=${live(()=>1)}>'
      ),
    ].join('\n');
  const {analyze} = await project(t, source);
  const result = await analyze();
  assert.deepEqual(result.ids, Array(5).fill(invalid));
  assert.deepEqual(result.codes, []);
});

test('disabled import checks never request module paths and side-effect paths are sufficient', async (t) => {
  const source =
    imports + "import './item.js';" + markup('<x-linked></x-linked>');
  const {registry, analyze} = await project(t, source, 'eager', {
    'item.ts':
      'export class Item extends HTMLElement {} customElements.define("x-linked",Item);',
  });

  const view = await registry.collect();
  await contextFor(registry).read(view, async ({program}) => {
    const lookup = vi.spyOn(program, 'getResolvedModuleFromModuleSpecifier');

    assert.deepEqual((await analyze()).ids, []);
    assert.equal(lookup.mock.calls.length, 0);
    assert.deepEqual((await analyze({strict: true})).ids, []);
    assert.ok(lookup.mock.calls.length > 0);
  });
});

test('directives in comments have no part and a misplaced directive differs from a bad payload', async (t) => {
  const source =
    imports +
    "import {unsafeHTML} from 'lit/directives/unsafe-html.js';" +
    markup(
      '<!-- ${unsafeHTML(1)} --><div title=${unsafeHTML(1)}>${unsafeHTML(1)}</div>'
    );

  const {analyze} = await project(t, source);
  const result = await analyze();
  assert.deepEqual(result.ids, [invalid, mismatch]);
  assert.deepEqual(result.names, ['title', 'unsafeHTML(1)']);
});

test('all non-CSS rules can be disabled together without changing documents or coverage issues', async (t) => {
  const source =
    imports +
    markup('<input .value=${1} ?type=${2} @click=${0}><div>${missing}');
  const {analyze} = await project(t, source);
  const initial = await analyze();
  const rules = Object.fromEntries(
    builtins.map((rule) => [
      rule.id,
      rule.id === 'no-invalid-css' ? 'error' : 'off',
    ])
  );

  const result = await analyze({strict: true, rules});
  assert.deepEqual(result.ids, []);
  assert.deepEqual(result.codes, initial.codes);
  assert.deepEqual(result.documents, initial.documents);
});

test('native keyword sets check decoded text and expression alternatives per element', async (t) => {
  const {analyze} = await project(
    t,
    imports +
      [
        'declare const valid:"tel"|"email", mixed:"text"|"bogus", broad:string;',
        markup(
          '<input type="bogus"><input type=TEXT><input type="em&#97;il"><input type=hidden>'
        ),
        markup(
          '<input type=${valid}><input type=${mixed}><input type=${"date"}><input type=${broad}>'
        ),
        markup(
          '<button type="email"></button><button type="reset"></button><a type="text/plain"></a>'
        ),
        markup('<div dir="auto"></div><div dir=${"wrong"}></div>'),
        markup(
          '<div draggable=${false} spellcheck="true" translate="yes" contenteditable></div>'
        ),
        markup(
          '<textarea wrap="hard"></textarea><textarea wrap="invalid"></textarea>'
        ),
      ].join('\n')
  );

  const result = await analyze();
  assert.deepEqual(result.names, [
    'type',
    'type',
    'type',
    'type',
    'dir',
    'wrap',
  ]);
  assert.deepEqual(result.ids, Array(6).fill(mismatch));
  assert.deepEqual(result.codes, []);
  assert.deepEqual((await analyze({rules: {[mismatch]: 'off'}})).ids, []);
});

test('classMap and styleMap commit strings to the receiving attribute', async (t) => {
  const {analyze} = await project(
    t,
    imports +
      [
        "import {classMap} from 'lit/directives/class-map.js';",
        "import {styleMap} from 'lit/directives/style-map.js';",
        'class Probe extends LitElement {static properties={class:{type:Number},styleCode:{type:Number,attribute:"style"}};class=0;styleCode=0;}',
        'customElements.define("x-probe",Probe);',
        markup('<div class=${classMap({})} style=${styleMap({})}></div>'),
        markup(
          '<x-probe class=${classMap({})} style=${styleMap({})}></x-probe>'
        ),
        markup('<x-probe style=${classMap({})}></x-probe>'),
      ].join('\n')
  );

  const result = await analyze();
  assert.deepEqual(result.names, ['class', 'style', 'style']);
  assert.deepEqual(result.ids, [mismatch, mismatch, invalid]);
  assert.deepEqual(result.codes, []);
  assert.deepEqual((await analyze({rules: {[invalid]: 'off'}})).ids, [
    mismatch,
    mismatch,
  ]);
});

test('self-closing syntax cannot close required HTML tags or hide their parents', async (t) => {
  const {analyze} = await project(
    t,
    imports +
      [
        markup('<div/>'),
        markup('<x-foo/>'),
        markup('<section><x-card/>'),
        markup('<input/><br/><p>one<p>two'),
        markup('<svg><path/></svg>'),
        markup('<div/></div>'),
        markup('<!-- @ts-ignore --><x-hidden/>'),
        markup('<div></di'),
      ].join('\n')
  );

  const result = await analyze();
  assert.deepEqual(result.names, ['div', 'x-foo', 'section', 'x-card']);
  assert.deepEqual(result.ids, Array(4).fill('no-unclosed-tag'));
  assert.ok(result.codes.includes('html-parse-error'));
  assert.deepEqual(
    (await analyze({rules: {'no-unclosed-tag': 'off'}})).codes,
    result.codes
  );
});

test('invalid directives leave independent unknown names under their own policy', async (t) => {
  const {analyze} = await project(
    t,
    imports +
      "import {repeat} from 'lit/directives/repeat.js';" +
      markup('<input unknown=${repeat([],()=>1)} .missing=${repeat([],()=>1)}>')
  );

  const names = ['no-unknown-attribute', 'no-unknown-property'];
  const strict = await analyze({strict: true});
  assert.deepEqual(strict.ids, [invalid, names[0], invalid, names[1]]);
  assert.deepEqual(strict.names, ['unknown', 'unknown', 'missing', 'missing']);
  assert.deepEqual(strict.codes, []);
  assert.deepEqual(
    (await analyze({strict: true, rules: {[invalid]: 'off'}})).ids,
    names
  );

  assert.deepEqual((await analyze()).ids, [invalid, invalid]);
});

test('child iterables use the synchronous iterator protocol and only yielded values', async (t) => {
  const {analyze} = await project(
    t,
    imports +
      [
        'function* values(){yield 1;return {notRendered:true};}',
        'class Rows { *[Symbol.iterator](){ yield html`<b></b>`; yield "text"; } }',
        'const custom = {[Symbol.iterator](){ return [1,2][Symbol.iterator](); }};',
        'declare const iterable: Iterable<number>, items: ReadonlySet<string>;',
        markup(
          '<div>${values()}${new Rows()}${custom}${iterable}${items}${[1,[2]]}</div>'
        ),
      ].join('\n')
  );

  const result = await analyze();
  assert.deepEqual(result.ids, []);
  assert.deepEqual(result.codes, []);
});

test('unproven child iterators, array-like records and non-renderable yields stay incomplete', async (t) => {
  const {analyze} = await project(
    t,
    imports +
      [
        'declare const uncertain: Generator<unknown>, indexed: {[n:number]:string};',
        'const asyncOnly = {async *[Symbol.asyncIterator](){yield 1}};',
        'const opaque = {*[Symbol.iterator](){yield {unproven:true}}};',
        'interface Recursive extends Iterable<Recursive> {} declare const recursive:Recursive;',
        markup(
          '<div>${uncertain}${indexed}${asyncOnly}${opaque}${recursive}</div>'
        ),
      ].join('\n')
  );

  const result = await analyze();
  assert.deepEqual(result.ids, []);
  assert.deepEqual(result.codes, Array(5).fill('binding-type-unavailable'));
});

test('a trusted rule sees the same conversion facts even when the built-in diagnostic is disabled', async (t) => {
  const source =
    imports +
    markup('<!-- @ts-ignore --><p title=${null}></p><p title=${null}></p>');
  const {registry} = await project(t, source);
  const session = new TemplateAnalysisSessionImpl(
    registry,
    {strict: true, rules: {'no-nullable-attribute-binding': 'off'}},
    [...builtins, extra]
  );
  const {diagnostics} = await session.analyzeFile(fileName);
  const start = source.lastIndexOf('title');
  assert.deepEqual(diagnostics, [
    {
      fileName,
      range: {start, end: start + 5},
      source: 'extra',
      severity: 'warning',
      message: 'extra nullable',
    },
  ]);
});

test('a synchronous visitor failure drains pending snapshot work before rejection', async (t) => {
  const {registry} = await project(t, imports + markup('<input .value=${1}>'));
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  let completed = false;
  const failing: RuleDefinition = {
    id: 'failing',
    defaults: 'error',
    strict: 'error',
    create({checks}) {
      return {
        async file() {
          entered.resolve();
          await gate.promise;
          await checks.source();
          completed = true;
        },
        binding() {
          throw new Error('test visitor failed');
        },
      };
    },
  };
  const session = new TemplateAnalysisSessionImpl(registry, {}, [
    ...builtins,
    failing,
  ]);
  const pending = session.analyzeFile(fileName);
  const rejection = assert.rejects(pending, /test visitor failed/);
  await entered.promise;
  await new Promise((resolve) => setImmediate(resolve));
  gate.resolve();
  await rejection;
  assert.ok(completed);
  assert.equal(session.current(), undefined);
});

for (const [cause, type] of [
  ['no-nullable-attribute-binding', 'null | boolean'],
  ['no-boolean-in-attribute-binding', 'boolean | object'],
  ['no-complex-attribute-binding', 'object | "bogus"'],
] as const) {
  test(`${cause} takes precedence over a competing attribute diagnosis`, async (t) => {
    const source =
      imports +
      `declare const value: ${type};\n` +
      markup('<input type=${value}>');
    const {analyze} = await project(t, source);
    const result = await analyze();
    assert.deepEqual(result.ids, [cause]);
  });

  test(`muting ${cause} cannot expose a lower-priority attribute diagnosis`, async (t) => {
    const source =
      imports +
      `declare const value: ${type};\n` +
      markup('<input type=${value}>');
    const {analyze} = await project(t, source);
    const result = await analyze({rules: {[cause]: 'off'}});
    assert.deepEqual(result.diagnostics, []);
  });
}

test('a muted stray suffix cannot turn into a legacy attribute warning', async (t) => {
  const {analyze} = await project(t, imports + markup('<input value$=${1}}>'));
  const result = await analyze({
    rules: {
      'no-unintended-mixed-binding': 'off',
      'no-legacy-attribute': 'warn',
    },
  });
  assert.deepEqual(result.diagnostics, []);
});
for (const mode of ['lazy', 'eager'] as const) {
  test(
    'HTML vocabulary is session-local, preserves checks and survives edits (' +
      mode +
      ')',
    async (t) => {
      const source =
        imports +
        markup(
          '<x-doc .missing=${1}></x-doc><button tenant="ok" @ready=${42}></button><button @Ready=${()=>{}} @done=${()=>{}}></button><div @done=${()=>{}}></div>'
        );
      const {registry} = await project(t, source, mode);
      const htmlData = [
        {tag: 'X-Doc'},
        {events: ['ready'], attributes: [{name: 'TENANT'}]},
        {tag: 'BUTTON', attributes: [{name: 'ondone'}]},
      ];
      const options = {
        strict: true,
        rules: {'no-unknown-event': 'error'},
      } as const;
      const custom = createTemplateAnalysisSession(registry, {
        ...options,
        htmlData,
      });
      const plain = createTemplateAnalysisSession(registry, options);
      htmlData.splice(0);
      for (const edited of [false, true]) {
        if (edited) await registry.update([{fileName, text: source + ' '}]);
        const a = await custom.analyzeFile(fileName);
        const b = await plain.analyzeFile(fileName);
        assert.deepEqual(
          a.diagnostics.map((d) => [
            d.source,
            source.slice(d.range.start, d.range.end),
          ]),
          [
            ['no-noncallable-event-binding', 'ready'],
            ['no-unknown-event', 'Ready'],
            ['no-unknown-event', 'done'],
          ]
        );
        assert.deepEqual(
          a.issues.map((i) => i.code),
          ['unknown-template-component']
        );
        assert.ok(
          b.diagnostics.some((d) => d.source === 'no-unknown-tag-name')
        );
        assert.ok(
          b.diagnostics.some((d) => d.source === 'no-unknown-attribute')
        );
        assert.deepEqual(b.issues, a.issues);
      }
    }
  );
  test(
    'finite HTML choices retain each proven incompatibility and unknown directive (' +
      mode +
      ')',
    async (t) => {
      const source =
        imports +
        "import type {DirectiveResult} from 'lit/directive.js';\n" +
        'declare const allowed:"dark"|"light", broad:string,bad:"dark"|"other", opaque:DirectiveResult,mixed:"other"|DirectiveResult;\r\n' +
        markup(
          '🙂' +
            ['allowed', 'broad', 'bad', 'opaque', 'mixed']
              .map((value) => '<button tone=${' + value + '}></button>')
              .join('') +
            '<!-- @ts-ignore --><button tone=${mixed}></button>'
        );
      const {analyze} = await project(t, source, mode);
      const htmlData = [
        {attributes: [{name: 'tone', values: ['dark', 'light']}]},
      ];
      const result = await analyze({htmlData});
      const starts = [...source.matchAll(/tone=/g)].map((m) => m.index);
      assert.deepEqual(result.ids, [mismatch, mismatch, mismatch]);
      assert.deepEqual(
        result.diagnostics.map((d) => d.range),
        [1, 2, 4].map((i) => ({start: starts[i], end: starts[i] + 4}))
      );
      assert.deepEqual(
        result.codes,
        Array(3).fill('unsupported-lit-binding-value')
      );
      const muted = await analyze({htmlData, rules: {[mismatch]: 'off'}});
      assert.deepEqual(muted.ids, []);
      assert.deepEqual(muted.issues, result.issues);
    }
  );
  test(`custom choices match exact text and HTML keywords ignore ASCII case (${mode})`, async (t) => {
    const source =
      imports +
      markup(
        '<button tone="dark" dir="RTL"></button><button tone=${"dark"} type=${"SUBMIT"}></button>' +
          '<button tone="Dark"></button><button tone=${"Dark"}></button>' +
          '<button tone="other"></button><button tone=${"other"}></button>'
      );
    const {analyze} = await project(t, source, mode);
    const starts = [...source.matchAll(/tone=/g)].map((match) => match.index);

    for (const [choice, rejected] of [
      ['dark', [2, 3, 4, 5]],
      ['Dark', [0, 1, 4, 5]],
    ] as const) {
      const result = await analyze({
        htmlData: [{attributes: [{name: 'TONE', values: [choice]}]}],
      });
      assert.deepEqual(
        result.ids,
        rejected.map(() => mismatch)
      );
      assert.deepEqual(
        result.diagnostics.map((d) => d.range.start),
        rejected.map((i) => starts[i])
      );
      assert.deepEqual(result.issues, []);
    }
  });

  test(`custom choices preserve unresolved component options (${mode})`, async (t) => {
    const source =
      imports +
      'declare const options: object; export class Box extends LitElement {static properties={mode:options};mode="";}customElements.define("x-box",Box);' +
      markup('<x-box mode="dark"></x-box>');
    const {analyze} = await project(t, source, mode);
    const rules = {'no-unknown-attribute': 'error'} as const;
    const baseline = await analyze({rules});
    assert.deepEqual(baseline.codes, ['unknown-template-member']);

    for (const values of [['dark'], ['light'], 'v'] as const) {
      const result = await analyze({
        rules,
        htmlData: [{attributes: [{name: 'mode', values}]}],
      });
      assert.deepEqual(result.diagnostics, []);
      assert.deepEqual(result.issues, baseline.issues);
    }
  });

  test(
    'finite and open choices merge only where applicable (' + mode + ')',
    async (t) => {
      const source =
        imports +
        markup(
          ['button', 'div']
            .flatMap((tag) =>
              ['dark', 'light', 'other'].map(
                (value) => '<' + tag + ' tone="' + value + '"></' + tag + '>'
              )
            )
            .join('')
        );
      const {analyze} = await project(t, source, mode);
      const dark = {attributes: [{name: 'tone', values: ['dark']}]};
      const light = {
        tag: 'button',
        attributes: [{name: 'tone', values: ['light']}],
      };
      const open = {attributes: [{name: 'tone'}]};
      const starts = [...source.matchAll(/tone=/g)].map((m) => m.index);
      for (const [htmlData, expected] of [
        [
          [dark, light, dark],
          [2, 4, 5],
        ],
        [
          [light, dark],
          [2, 4, 5],
        ],
        [
          [dark, {attributes: light.attributes}],
          [2, 5],
        ],
        [
          [dark, {tag: 'button', ...open}],
          [4, 5],
        ],
        [[open, light], []],
        [[dark, open], []],
      ] as const) {
        const result = await analyze({htmlData});
        assert.deepEqual(
          result.ids,
          expected.map(() => mismatch)
        );
        assert.deepEqual(
          result.diagnostics.map((d) => d.range.start),
          expected.map((i) => starts[i])
        );
        assert.deepEqual(result.issues, []);
      }
    }
  );
  test(
    'HTML data cannot relax DOM, property, alias or converter evidence (' +
      mode +
      ')',
    async (t) => {
      const {analyze} = await project(
        t,
        imports +
          'export class Box extends LitElement {static properties={mode:{type:String}, field:{attribute:"alias"},hiddenField:{attribute:false}}; declare mode:"dark"|"light"; field=""; hiddenField="";count=0;}customElements.define("x-box",Box);' +
          markup(
            '<x-box mode="other" field="x" hiddenField="x" .count=${"bad"}></x-box><button dir="other" ?busy=${42}></button>'
          ),
        mode
      );
      const result = await analyze({
        rules: {'no-unknown-attribute': 'warn'},
        htmlData: [
          {
            attributes: [
              {name: 'mode'},
              {name: 'field'},
              {name: 'hiddenfield'},
              {name: 'count'},
              {name: 'dir', values: ['other']},
              {name: 'busy', values: 'v'},
            ],
          },
        ],
      });
      assert.deepEqual(result.names, [
        'mode',
        'field',
        'hiddenField',
        'count',
        'dir',
        'busy',
      ]);
      assert.deepEqual(result.issues, []);
    }
  );
}

for (const mode of ['lazy', 'eager'] as const) {
  test(
    mode +
      ' SVG and HTML anchors have independent targets and keep checking after typos',
    async (t) => {
      const source =
        imports +
        "import {svg} from 'lit';\n" +
        'type SVGElementTagNameMap = {};\n' +
        markup(
          '😀<a .hidden=${true}></a><svg><a .hidden=${true}/><foreignObject><a .hidden=${true}></a><svg><circle .id=${42}/></svg></foreignObject></svg>'
        ) +
        'svg`<circel/><path d="M1 1" @click=${42}/>`;';
      const {analyze} = await project(t, source, mode);
      const result = await analyze({strict: true});
      assert.deepEqual(result.names, ['hidden', 'id', 'circel', 'click']);
      assert.deepEqual(result.ids, [
        'no-unknown-property',
        mismatch,
        'no-unknown-tag-name',
        'no-noncallable-event-binding',
      ]);
      assert.equal(
        result.diagnostics[0].range.start,
        source.indexOf('hidden', source.indexOf('<svg>'))
      );
    }
  );
}
