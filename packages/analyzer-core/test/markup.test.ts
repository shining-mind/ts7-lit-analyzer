import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '@ts7-lit-analyzer/analyzer-core';

import {encodeValue} from '../dist/template/markup-position.js';

test('reject unsafe spellings before projection', () => {
  for (const unsafe of ['\0', '\ud800', '\udfff', '']) {
    assert.equal(encodeValue(unsafe, false), undefined);
  }
  assert.equal(encodeValue('', true), '');
  assert.equal(encodeValue('&amp;', true), '&amp;amp;');
});

const fileName = '/app/view.ts';
const component = '/app/card.ts';
const special = [
  'a"b',
  "a'b",
  'a`b',
  '${x}',
  'a\\b',
  '&amp;',
  'a\r\nb',
  'two words',
  'a=b',
  '\0',
];
const card = `
  type IconType = 'search' | 'barcode' | 'faq' | 'back';
  type Variant='small'|'large';
  type Level = 1 | 2;
  type Flag = true | false;
  enum Sizes {Small='small', Large='large', Duplicate='large'}
  enum Scores {Low=1, High=2, Duplicate=2}
  export class Base extends HTMLElement {
    static properties={disabled:{type:Boolean,attribute:'is-disabled'}};
    disabled=false;
    public async refresh(){}
  }
  /**
   * @slot header - Heading
   * @fires {DefinitelyWrong} click - Clicked
   * @fires {DefinitelyWrong} chosen - Selection
   */
  export class Card extends Base {
    notify(){
      this.dispatchEvent(new MouseEvent('click'));
      this.dispatchEvent(new CustomEvent<number>('rated',{detail:1}));
    }
    static properties={
      displayName:{attribute:'display-name'}, icons:{attribute:false},
      level:{type:Number}, plain:{type:String},alias:{type:String},wrong:{type:String},amount:{type:Number},score:{type:Number},size:{type:String},
      enabled:{type:Boolean},flag:{type:Boolean},neverOn:{type:Boolean},unsafe:{converter:unknownConverter},label:{type:String}
    };
    displayName?:string;
    readonly derived=1;
    icons:IconType[]=[];
    level:Level=1;
    plain:'small'|'large'='small';
    alias:Variant='large';
    wrong:1|2=1;
    amount:1|2=1;
    score:Scores=Scores.Low;
    size:Sizes=Sizes.Small;
    enabled:true|false=true;
    flag:Flag=false;
    neverOn:false=false;
    unsafe:'a'|'b'='a';
    label:${special.map((item) => JSON.stringify(item)).join('|')}='two words';
  }
  customElements.define('x-card', Card);
`;

const html = [
  '<x-card .icons=${[]} display-name="x" ?is-disabled=${true} @click=${fn} .refresh=${fn}><span slot="he"></span></x-card>',
  '<button ?disabled=${true} @click=${fn}></button><div class="card" draggable=""></div>',
  '<x-card .disPlAy .icons=${[]} @chosen=${fn}></x-card>',
  '<x-card @rated=${fn}></x-card>',
  '<x-card dis></x-card><x-card ?is></x-card><x-card @ch></x-card>',
  '<x-card level="" amount="" score="" size="" enabled="" flag="" neveron="" unsafe="" wrong="" plain="" alias="" label="pre" ></x-card>',
  "<x-card label='other'></x-card><x-card label=tw></x-card>",
  '<x-card label="prefix${user}" ?enabled=${flag}></x-card>',
  '<!-- <x-card .wrong --> <style>.foo{color:red}</style>',
  'bare <\n   <x-card></x-card>',
  '<div>indent <   </div>',
  '<section>space < ',
  'tail <',
  'parent ${html`nested <\n`}',
  '<!-- comment < -->',
  '<style>css < </style>',
  '<textarea>raw < </textarea>',
  'expr ${"inner < "}',
  'partial <diV class="hello">${user}</div>',
  '<x-ca',
];
const source =
  "import './card.js';\r\n" +
  html.map((text) => 'html`😀' + text + '`;').join('\r\n');

for (const eagerness of ['eager', 'lazy'] as const) {
  test(
    eagerness + ' markup completion, hover and exact navigation',
    async (t) => {
      const registry = await createRegistrySession({
        mode: 'standalone',
        eagerness,
        currentDirectory: '/app',
        rootFiles: [fileName, component],
        files: [
          {fileName, text: source},
          {fileName: component, text: card},
        ],
        compilerOptions: {strict: true},
      });
      t.after(() => registry.dispose());
      const session = createTemplateAnalysisSession(registry, {
        htmlTemplateTags: ['html'],
      });
      await session.analyzeFile(fileName);
      const at = (prefix: string) => {
        const index = source.indexOf(prefix);
        assert.notEqual(index, -1, prefix);
        return index + prefix.length;
      };
      const complete = (prefix: string) =>
        session.complete(fileName, at(prefix));
      const labels = async (prefix: string) =>
        (await complete(prefix)).map((item) => item.label);
      const tags = (
        await session.complete(fileName, source.lastIndexOf('<x-ca') + 5)
      ).map((item) => item.label);
      assert.ok(tags.includes('x-card') && tags.includes('button'));
      for (const prefix of [
        'bare <',
        'indent <',
        'space <',
        'tail <',
        'nested <',
        'partial <di',
      ]) {
        const items = await complete(prefix);
        const end = at(prefix);
        const range = prefix.startsWith('partial')
          ? {start: end - 2, end: end + 1}
          : {start: end, end};
        for (const label of ['div', 'button', 'input', 'x-card']) {
          const matches = items.filter((item) => item.label === label);
          assert.equal(matches.length, 1, prefix + ' ' + label);
          assert.deepEqual(matches[0]!.range, range);
          assert.equal(matches[0]!.insertText, label);
        }
      }
      for (const prefix of [
        'comment <',
        'css <',
        'raw <',
        'inner <',
        'indent < ',
      ]) {
        assert.ok(
          !(await complete(prefix)).some((item) => item.kind === 'tag'),
          prefix
        );
      }
      const fields = await complete('.disP');
      const field = fields.find((item) => item.label === 'displayName');
      assert.ok(field);
      assert.equal(source.slice(field.range.start, field.range.end), 'disPlAy');
      assert.ok(
        !fields.some((item) =>
          ['derived', 'icons', 'refresh'].includes(item.label)
        )
      );
      assert.ok((await labels('<x-card dis')).includes('display-name'));
      assert.ok((await labels('<x-card ?is')).includes('is-disabled'));
      const events = await complete('<x-card @ch');
      for (const [name, type] of [
        ['click', 'MouseEvent'],
        ['chosen', undefined],
        ['rated', 'CustomEvent<number>'],
      ] as const) {
        const completion = events.find((item) => item.label === name);
        const hover = await session.hover(fileName, at('@' + name) - 1);
        assert.ok(completion && hover, name);
        assert.equal(completion.typeText, type, name);
        assert.equal(hover.typeText, type, name);
        if (name === 'chosen') {
          assert.equal(hover.signature, '(event) @chosen');
          assert.equal(hover.documentation, 'Selection');
          assert.equal(completion.documentation, 'Selection');
        }
      }
      assert.deepEqual(await labels('slot="he'), ['header']);
      assert.deepEqual(await labels('draggable="'), ['false', 'true']);
      for (const name of ['level', 'amount', 'score']) {
        assert.deepEqual(await labels(name + '="'), ['1', '2'], name);
      }
      for (const name of ['size', 'plain', 'alias']) {
        assert.deepEqual(await labels(name + '="'), ['large', 'small'], name);
      }
      assert.ok((await labels('<x-card ?is')).includes('enabled'));
      for (const name of ['enabled', 'flag']) {
        assert.deepEqual(await labels(name + '="'), ['true'], name);
      }
      for (const prefix of [
        'neveron="',
        'unsafe="',
        'wrong="',
        'label="prefix',
        '?enabled=${',
        '<!-- <x-card .wr',
        '<style>.fo',
      ]) {
        assert.deepEqual(await labels(prefix), [], prefix);
      }
      for (const [prefix, expected] of [
        ['.icons', '(property) .icons: IconType[]'],
        ['slot', '(attribute) slot: string'],
        ['?disabled', '(attribute) ?disabled: boolean'],
        ['@click', '(event) @click: MouseEvent'],
        ['<div class', '(attribute) class: string'],
        ['<button ?disabled=${true} @click', '(event) @click: PointerEvent'],
      ]) {
        const hover = await session.hover(fileName, at(prefix) - 1);
        assert.equal(hover?.signature, expected, prefix);
        if (prefix === '.icons') {
          assert.deepEqual(hover?.detail?.match(/"[^"]+"/g)?.sort(), [
            '"back"',
            '"barcode"',
            '"faq"',
            '"search"',
          ]);
        }
        if (prefix === '<div class') {
          assert.match(hover!.documentation!, /classes/);
        }
      }
      for (const [prefix, name] of [
        ['<x-card', 'Card'],
        ['</x-card', 'Card'],
        ['display-name', 'displayName'],
        ['?is-disabled', 'disabled'],
        ['.refresh', 'refresh'],
      ]) {
        const link = await session.definition(fileName, at(prefix) - 1);
        assert.ok(link?.target.identifierRange, prefix);
        assert.equal(
          card.slice(
            link.target.identifierRange.start,
            link.target.identifierRange.end
          ),
          name
        );
      }
      for (const prefix of ['label="pre', "label='other", 'label=tw']) {
        const items = await complete(prefix);
        assert.deepEqual(
          items.map((item) => item.label).sort(),
          special.slice(0, -1).sort()
        );
        for (const item of items) {
          const {start, end} = item.range;
          const updated =
            source.slice(0, start) + item.insertText + source.slice(end);
          const raw = prefix.split('=')[1]!.replace(/^['"]/, '');
          assert.equal(source.slice(start, end), raw);
          assert.equal(
            updated,
            source.replace(
              prefix,
              prefix.slice(0, -raw.length) + item.insertText
            )
          );
          assert.equal(updated.split('${').length, source.split('${').length);
          assert.equal(updated.split('`').length, source.split('`').length);
          await registry.update([{fileName, text: updated}]);
          const parsed = await session.analyzeFile(fileName);
          const value = parsed.documents
            .flatMap((doc) => doc.bindings)
            .find((binding) => binding.valueRange?.start === start);
          assert.deepEqual(value?.strings, [item.label], item.label);
          const document = parsed.documents.find((doc) =>
            doc.bindings.includes(value!)
          );
          assert.ok(document?.virtualText.includes(item.insertText));
          assert.equal(parsed.documents.length, html.length + 1); // Includes the nested template.
          assert.ok(
            !parsed.diagnostics.some(
              (d) =>
                d.source === 'no-incompatible-type-binding' &&
                d.range.start === value?.nameRange?.start
            )
          );
        }
        await registry.update([{fileName, text: source}]);
      }
    }
  );
}

for (const eagerness of ['eager', 'lazy'] as const) {
  test(
    eagerness + ' event evidence follows the declaring file across snapshots',
    async (t) => {
      const base = '/app/base.ts';
      const model = `
      import {Base} from './base.js';
      /** @fires {DefinitelyWrong} action - Documented action */
      export class Derived extends Base {}
      customElements.define('x-derived',Derived);
    `;
      const dispatch = (type: string) => `
      export class Base extends HTMLElement {
        notify(other:EventTarget) {
          this.dispatchEvent(new ${type}('action'));
          other.dispatchEvent(new Event('action'));
          this.dispatchEvent(new MouseEvent('mixed'));
          this.dispatchEvent(new KeyboardEvent('mixed'));
          this.dispatchEvent(new Error('invalid'));
        }
      }
    `;
      const text =
        "import './card.js'; html`<x-derived @action=${fn} @mixed=${fn} @invalid=${fn}></x-derived>`;";
      const registry = await createRegistrySession({
        mode: 'standalone',
        eagerness,
        currentDirectory: '/app',
        rootFiles: [fileName, component, base],
        files: [
          {fileName, text},
          {fileName: component, text: model},
          {fileName: base, text: dispatch('MouseEvent')},
        ],
        compilerOptions: {strict: true},
      });

      t.after(() => registry.dispose());
      const session = createTemplateAnalysisSession(registry, {
        htmlTemplateTags: ['html'],
      });
      const position = text.indexOf('@action') + 2;
      const original = await session.hover(fileName, position);
      assert.equal(original?.typeText, 'MouseEvent');
      assert.equal(original?.documentation, 'Documented action');
      for (const name of ['mixed', 'invalid']) {
        const hover = await session.hover(
          fileName,
          text.indexOf('@' + name) + 2
        );
        assert.equal(hover?.signature, '(event) @' + name);
        assert.equal(hover?.typeText, undefined);
      }

      await registry.update([
        {fileName: base, text: '// shifted\n' + dispatch('KeyboardEvent')},
      ]);
      const choices = await session.complete(fileName, position);
      assert.equal(
        choices.find((item) => item.label === 'action')?.typeText,
        'KeyboardEvent'
      );
      assert.equal(
        (await session.hover(fileName, position))?.typeText,
        'KeyboardEvent'
      );
      assert.equal(original?.typeText, 'MouseEvent');
    }
  );
}

test('hover expands only complete, bounded string aliases and reads getters', async (t) => {
  const union = (n: number) =>
    Array.from({length: n}, (_, i) => JSON.stringify('u' + i)).join(' | ');
  const long = (name: string, limit: number) =>
    'type ' +
    name +
    ' = "' +
    'x'.repeat(limit - ('type ' + name + ' = "" | "y"').length) +
    '" | "y"';
  const types = [
    'type Dozen = ' + union(12),
    'type Many = ' + union(13),
    long('Fit', 256),
    long('Over', 257),
    'type Recursive = "first" | Recursive[]',
    'type Complex = "first" | {value:string}',
  ];
  const fields = ['Dozen', 'Many', 'Fit', 'Over', 'Recursive', 'Complex'];
  const model =
    types.join(';\n') +
    ';\nclass Sample extends HTMLElement {' +
    fields.map((type) => 'declare field' + type + ':' + type + ';').join('\n') +
    'get selected():Dozen {return "u1";} set selected(value:string){} } customElements.define("x-sample",Sample);';
  const names = [...fields.map((type) => 'field' + type), 'selected'];
  const text =
    'html`<x-sample ' +
    names.map((n) => '.' + n + '=${value}').join(' ') +
    '></x-sample>`;';
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: '/app',
    rootFiles: [fileName, component],
    files: [
      {fileName, text},
      {fileName: component, text: model},
    ],
    compilerOptions: {strict: true},
  });
  t.after(() => registry.dispose());
  const session = createTemplateAnalysisSession(registry, {
    htmlTemplateTags: ['html'],
  });
  await session.analyzeFile(fileName);
  for (const name of names) {
    const type = name === 'selected' ? 'Dozen' : name.slice(5);
    const hover = await session.hover(fileName, text.indexOf('.' + name) + 1);
    assert.equal(hover?.signature, '(property) .' + name + ': ' + type, name);
    if (type === 'Dozen') {
      assert.equal(hover?.detail?.match(/"u\d+"/g)?.length, 12, name);
    } else if (type === 'Fit') {
      assert.equal(hover?.detail?.length, 256);
    } else {
      assert.equal(hover?.detail, undefined, name);
    }
  }
});

test('indexed names, namespaces, direct parents and protected source', async (t) => {
  const text = [
    'html`<x-c`;',
    'html`<x-conflict .bad=${x}></x-conflict>`;',
    'html`<x-child><span slot="inherited"></span></x-child>`;',
    'html`\\n😀<x-card .icons=${[]} DISPLAY-NAME="hi" .disTail ?is-disabled=${on} @chosen=${fn}`;',
    'html`<x-card ?is-disabled=${on} at .displayName=${x}></x-card>`;',
    'html`<x-card is-disabled ?is></x-card>`;',
    'html`<x-card @chosen=${fn} @ch></x-card>`;',
    'html`<x-card><div><span slot="grand"></span></div></x-card>`;',
    'html`<x-card><span slot="direct"></span></x-card>`;',
    'html`<x-card .i\\u0063ons=${items}></x-card>`;',
    'html`<x-card label="a\\nb"></x-card>`;',
    'html`<x-card label="line\r\nbreak"></x-card>`;',
    'html`<x-card label="${stuff}"></x-card>`;',
    'html`${html`<x-card .nested>`}`;',
    'html`<div class="x" @click=${fn}></div>`;',
    'html`<x-unknown .invalid=${x}></x-unknown>`;',
  ].join('\r\n');
  const registry = await createRegistrySession({
    mode: 'standalone',
    eagerness: 'lazy',
    currentDirectory: '/app',
    rootFiles: [fileName, component],
    files: [
      {fileName, text},
      {
        fileName: component,
        text:
          card +
          `
        class Child extends Card {} customElements.define("x-child", Child);
        class One extends HTMLElement {bad=1;} customElements.define("x-conflict", One);
        class Two extends HTMLElement {bad=2;} const scoped=new CustomElementRegistry(); scoped.define("x-conflict", Two);
      `,
      },
    ],
    compilerOptions: {strict: true},
  });
  t.after(() => registry.dispose());
  const session = createTemplateAnalysisSession(registry, {
    htmlTemplateTags: ['html'],
    rules: {'no-missing-import': 'error'},
  });
  const result = await session.analyzeFile(fileName);
  assert.ok(
    result.diagnostics.some((item) => item.source === 'no-missing-import')
  );
  const at = (prefix: string) => {
    const start = text.indexOf(prefix);
    assert.notEqual(start, -1, prefix);
    return start + prefix.length;
  };
  const labels = async (prefix: string) =>
    (await session.complete(fileName, at(prefix))).map((item) => item.label);
  assert.deepEqual(await labels('slot="inherited'), ['header']);
  assert.deepEqual(await labels('.bad'), []);
  assert.equal(await session.definition(fileName, at('.bad') - 1), undefined);
  assert.equal(await session.hover(fileName, at('.bad') - 1), undefined);
  assert.ok(await session.definition(fileName, at('.displayName') - 1));
  assert.ok(await session.hover(fileName, at('.displayName') - 1));
  const items = await session.complete(fileName, at('.dis'));
  const field = items.find((item) => item.label === 'displayName');
  assert.ok(field);
  assert.equal(
    text.slice(0, field.range.start) +
      field.insertText +
      text.slice(field.range.end),
    text.replace('.disTail', '.displayName')
  );
  assert.ok(!items.some((item) => item.label === 'icons'));
  assert.ok((await labels('on} at')).includes('display-name'));
  assert.ok(
    !(await labels('on} at')).some((item) =>
      ['is-disabled', 'icons', 'displayname'].includes(item)
    )
  );
  assert.ok(!(await labels('is-disabled ?is')).includes('is-disabled'));
  assert.ok(!(await labels('fn} @ch')).includes('chosen'));
  assert.ok((await labels('fn} @ch')).includes('click'));
  assert.ok((await labels('.nest')).includes('displayName'));
  assert.deepEqual(await labels('slot="direct'), ['header']);
  for (const prefix of [
    'slot="grand',
    '.i\\u00',
    'label="a',
    'label="line',
    '${stuff',
    'label="${stuff}',
  ]) {
    assert.deepEqual(await labels(prefix), [], prefix);
  }
  for (const prefix of ['<div', 'class', '@click', '.invalid', '<x-unknown']) {
    assert.equal(
      await session.definition(fileName, at(prefix) - 1),
      undefined,
      prefix
    );
  }
  const short = 'html`<x-c`;';
  await registry.update([{fileName, text: short}]);
  await session.analyzeFile(fileName);
  const view = registry.current();
  assert.ok(
    (await session.complete(fileName, short.indexOf('<x-c') + 4)).some(
      (item) => item.label === 'x-card'
    )
  );
  assert.equal(registry.current(), view);
  await assert.rejects(
    session.complete(fileName, 0, {signal: AbortSignal.abort()})
  );
});

for (const eagerness of ['eager', 'lazy'] as const) {
  test(
    eagerness + ' JSDoc definitions follow binding kind and the nearest owner',
    async (t) => {
      const base = '/app/base.ts';
      const parent = [
        '/** 😀',
        ' * @event inherited - Base',
        ' * @attr inherited-attr',
        ' * @fires changed - Hidden by child',
        ' * @slot heading - Title',
        ' */',
        'export class Parent extends HTMLElement {}',
      ].join('\r\n');
      const child = [
        "import {Parent} from './base.js';",
        '/**',
        ' * @attr {string} [tone=red] - tone',
        ' * @attribute active - Compact layout',
        ' * @property {number} tone',
        ' * @prop onlyProp',
        ' * @prop real',
        ' * @fires {CustomEvent<void>} changed - First',
        ' * @event changed - Second',
        ' * @fires tone',
        ' */',
        'export class Panel extends Parent {',
        '  real = true;',
        '  fire(other: HTMLElement) {',
        '    this.dispatchEvent(new Event("changed"));',
        '    this.dispatchEvent(new Event("sent"));',
        '    this.dispatchEvent(new Event("sent"));',
        '    other.dispatchEvent(new Event("outside"));',
        '  }',
        '}',
        'customElements.define("x-panel", Panel);',
      ].join('\r\n');
      const text =
        "import './card.js';" +
        'html`<x-panel tone="red" ?active=${x} .tone=${y} .onlyProp=${z} .real=${x} @tone=${f} @changed=${f} @inherited=${f} inherited-attr @sent=${f} @outside=${f}><b slot="heading"></b><div><b slot="heading"></b></div></x-panel>`';
      const registry = await createRegistrySession({
        mode: 'standalone',
        eagerness,
        currentDirectory: '/app',
        rootFiles: [fileName, component, base],
        files: [
          {fileName, text},
          {fileName: component, text: child},
          {fileName: base, text: parent},
        ],
      });
      t.after(() => registry.dispose());
      const session = createTemplateAnalysisSession(registry, {
        htmlTemplateTags: ['html'],
      });
      await session.analyzeFile(fileName);
      const active = await session.hover(fileName, text.indexOf('?active') + 1);
      assert.equal(active?.signature, '(attribute) ?active');
      assert.equal(active.documentation, 'Compact layout');
      assert.equal(active.typeText, undefined);
      const lookup = (key: string) =>
        session.definition(fileName, text.indexOf(key) + 1);
      for (const [key, name, part] of [
        ['tone=', 'tone', '@attr '],
        ['?active', 'active', '@attribute '],
        ['.tone', 'tone', '@property '],
        ['.onlyProp', 'onlyProp', '@prop '],
        ['.real', 'real', 'real = true'],
        ['@tone', 'tone', '@fires '],
        ['@inherited', 'inherited', '@event '],
        ['inherited-attr', 'inherited-attr', '@attr '],
        ['heading', 'heading', '@slot '],
      ] as const) {
        const result = await lookup(key);
        assert.ok(result?.target.identifierRange, key);
        const {
          fileName: owner,
          range,
          identifierRange: selection,
        } = result.target;
        const original = owner === base ? parent : child;
        assert.equal(
          text.slice(result.originRange.start, result.originRange.end),
          name
        );
        assert.equal(original.slice(selection.start, selection.end), name);
        assert.ok(original.slice(range.start, range.end).includes(part), key);
      }
      for (const [key, kind] of [
        ['@changed', '@'],
        ['@sent', 'new Event'],
      ] as const) {
        const result = await lookup(key);
        assert.ok(result?.additionalTargets);
        assert.equal(result.additionalTargets.length, 1);
        const second = result.additionalTargets[0]!;
        assert.ok(result.target.range.start < second.range.start);
        for (const location of [result.target, second]) {
          assert.equal(location.fileName, component);
          assert.ok(
            child
              .slice(location.range.start, location.range.end)
              .startsWith(kind)
          );
          assert.equal(
            child.slice(
              location.identifierRange!.start,
              location.identifierRange!.end
            ),
            key.slice(1)
          );
        }
      }
      assert.equal(await lookup('@outside'), undefined);
      assert.equal(
        await session.definition(fileName, text.lastIndexOf('heading') + 1),
        undefined
      );
      const original = await lookup('@inherited');
      const prefix = '// shifted 😀\r\n';
      await registry.update([{fileName: base, text: prefix + parent}]);
      await session.analyzeFile(fileName);
      const shifted = await lookup('@inherited');
      assert.equal(
        shifted?.target.identifierRange?.start,
        parent.indexOf('inherited') + prefix.length
      );
      assert.equal(
        original?.target.identifierRange?.start,
        parent.indexOf('inherited')
      );
    }
  );
}

for (const eagerness of ['eager', 'lazy'] as const) {
  test(
    eagerness +
      ' documented tags prefer class names and support anonymous owners',
    async (t) => {
      const text =
        "import './card.js';html`<x-named></x-named><x-anonymous></x-anonymous>`";
      const declarations = [
        '/** @tagname x-named */',
        'export class Named extends HTMLElement {}',
        '/** @tag x-anonymous */',
        'export default class extends HTMLElement {}',
      ].join('\n');
      const registry = await createRegistrySession({
        mode: 'standalone',
        eagerness,
        currentDirectory: '/app',
        rootFiles: [fileName, component],
        files: [
          {fileName, text},
          {fileName: component, text: declarations},
        ],
      });
      t.after(() => registry.dispose());
      const session = createTemplateAnalysisSession(registry, {
        htmlTemplateTags: ['html'],
      });
      await session.analyzeFile(fileName);
      for (const [tag, name] of [
        ['x-named', 'Named'],
        ['x-anonymous', 'x-anonymous'],
      ] as const) {
        const result = await session.definition(
          fileName,
          text.indexOf(tag) + 2
        );
        const selection = result?.target.identifierRange;
        assert.ok(selection, tag);
        assert.equal(declarations.slice(selection.start, selection.end), name);
      }
    }
  );
}
