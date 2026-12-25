import assert from 'node:assert/strict';
import {join} from 'node:path';
import {test} from 'vitest';
import {createTemplateAnalysisSession} from '../packages/analyzer-core/dist/index.js';
import {contextFor} from '../packages/analyzer-core/dist/project-context.js';
import {
  currentDirectory,
  fileName,
  imports,
  markup,
  project,
} from '../packages/analyzer-core/test/rule-fixture.js';

const mismatch = 'no-incompatible-type-binding';
const missingMapping = 'no-missing-generic-element-type-definition';
const unavailable = 'binding-type-unavailable';

function component(declaration: boolean) {
  function pair(
    name: string,
    access: string,
    type: string,
    setterFirst = false
  ) {
    const read = `get ${name}(): number${declaration ? ';' : ' { return 0; }'}`;
    const write = `${access} set ${name}(value: ${type})${declaration ? ';' : ' {}'}`;
    return (setterFirst ? [write, read] : [read, write]).join('\n');
  }

  return `${declaration ? 'export declare ' : ''}class List<T = string> extends HTMLElement {
  ${pair('price', 'public', 'string | number')}
  ${pair('dependent', 'public', 'T | null')}
  ${pair('nested', 'public', 'Array<T>')}
  ${pair('self', 'public', 'this["price"]')}
  ${pair('hidden', 'private', 'string | number')}
  ${pair('restricted', 'protected', 'string | number')}
  ${pair('hiddenFirst', 'private', 'string | number', true)}
  ${pair('restrictedFirst', 'protected', 'string | number', true)}
}
declare global { interface HTMLElementTagNameMap { 'x-mapped': List } }`;
}

for (const mode of ['lazy', 'eager'] as const) {
  test(`${mode} checks setter visibility on a local mapped class in either order`, async (t) => {
    const source =
      imports +
      `
class Local extends HTMLElement {
  get count(): number { return 0; }
  protected set count(value: number) {}
  private set price(value: number) {}
  get price(): number { return 0; }
  get width(): number { return 0; }
  private set width(value: number) {}
  protected set amount(value: number) {}
  get amount(): number { return 0; }
  get total(): number { return 0; }
  set total(value: number | string) {}
}
customElements.define('x-local', Local);
declare global { interface HTMLElementTagNameMap { 'x-local': Local } }
declare const list: Local;
list.count = 1;
list.price = 1;
list.width = 1;
list.amount = 1;
list.total = "valid";
list.total = false;
` +
      markup(
        '<x-local .count=${1} .price=${1} .width=${1} .amount=${1} .total=${"valid"}></x-local>'
      ) +
      markup(
        '<x-local .count=${false} .price=${false} .width=${false} .amount=${false} .total=${false}></x-local>'
      );
    const {analyze, registry} = await project(t, source, mode);
    const result = await analyze();
    const view = registry.current()!;
    const owner = view.byTagName('x-local')!.declarationEvidence.id;
    const restricted = ['count', 'price', 'width', 'amount'];
    assert.deepEqual(result.names, ['total']);
    assert.deepEqual(
      result.issues.map(({code, range}) => [
        code,
        range && source.slice(range.start, range.end),
      ]),
      [...restricted, ...restricted].map((name) => [unavailable, name])
    );
    for (const name of restricted) {
      assert.equal((await registry.memberType(owner, name))?.text, 'number');
      assert.equal(await registry.memberWriteType(owner, name), undefined);
    }
    await contextFor(registry).read(view, async ({program}) => {
      const diagnostics = await program.getSemanticDiagnostics(fileName);
      assert.deepEqual(
        diagnostics.map(({code}) => code),
        [2445, 2341, 2341, 2445, 2322]
      );
    });
  });

  for (const file of ['map.ts', 'map.d.ts']) {
    test(`${mode} checks independent setters from a map-only interface in ${file}`, async (t) => {
      const types = `
interface Base extends HTMLElement {
  payload: unknown;
  get basePrice(): number;
  set basePrice(value: string | number);
  set inherited(value: this["payload"]);
}
export interface List<T=string> extends Base {
  payload: T;
  get price(): number;
  set price(value: string | number);
  set dependent(value: T | null);
}
declare global { interface HTMLElementTagNameMap { 'x-list': List } }
`;
      const source =
        imports +
        `
import type {List} from './map.js';
declare const list: List;
list.price = "yes";
list.price = false;
list.basePrice = "yes";
list.basePrice = false;
list.inherited = "yes";
list.inherited = false;
` +
        markup(
          '<x-list .price=${"yes"} .basePrice=${"yes"} .dependent=${null} .inherited=${"yes"}></x-list>'
        ) +
        markup(
          '<x-list .price=${false} .basePrice=${false} .dependent=${false} .inherited=${false}></x-list>'
        );
      const {registry, analyze} = await project(t, source, mode, {
        [file]: types,
      });
      const result = await analyze();

      await contextFor(registry).read(
        registry.current()!,
        async ({program}) => {
          const diagnostics = await program.getSemanticDiagnostics(fileName);
          assert.deepEqual(
            diagnostics.map(({code, pos}) => [code, pos]),
            ['price', 'basePrice', 'inherited'].map((name) => [
              2322,
              source.indexOf(`list.${name} = false`),
            ])
          );
        }
      );

      assert.deepEqual(result.names, ['price', 'basePrice']);
      assert.deepEqual(
        result.diagnostics.map((d) => d.targetTypeText),
        ['string | number', 'string | number']
      );
      assert.deepEqual(
        result.issues.map((i) => [
          i.code,
          i.range && source.slice(i.range.start, i.range.end),
        ]),
        ['dependent', 'inherited', 'dependent', 'inherited'].map((name) => [
          unavailable,
          name,
        ])
      );
    });
  }

  test(`${mode} requires one mapped owner before checking a fallback setter`, async (t) => {
    const owners = `
export interface List<T=string> extends HTMLElement { set price(value:string|number); }
export interface Other<T=boolean> extends HTMLElement { set price(value:boolean); }
declare global {
  interface HTMLElementTagNameMap { 'x-first': List; 'x-second': Other; }
}
`;
    const conflict =
      owners +
      `
declare global { interface HTMLElementTagNameMap { 'x-first': Other; 'x-second': List; } }
`;
    const source =
      imports +
      markup(
        '<x-first .price=${false}></x-first><x-second .price=${"ok"}></x-second>'
      );
    const {registry} = await project(t, source, mode, {
      'owners.d.ts': conflict,
    });
    const session = createTemplateAnalysisSession(registry);

    for (const [index, text] of [conflict, owners, conflict].entries()) {
      if (index) {
        await registry.update([
          {fileName: join(currentDirectory, 'src/owners.d.ts'), text},
        ]);
      }
      const result = await session.analyzeFile(fileName);
      const fresh = await project(t, source, mode, {'owners.d.ts': text});
      const control = await fresh.analyze();
      assert.deepEqual(result.diagnostics, control.diagnostics);
      assert.deepEqual(result.issues, control.issues);
      assert.deepEqual(
        control.diagnostics.map((d) => d.targetTypeText),
        text === owners ? ['string | number', 'boolean'] : []
      );
      assert.deepEqual(
        control.codes,
        text === owners ? [] : [unavailable, unavailable]
      );
    }
  });

  for (const ext of ['ts', 'd.ts']) {
    test(`${mode} records an erroneous setter without losing the getter in .${ext}`, async (t) => {
      const component =
        ext === 'ts'
          ? 'export class Reading extends HTMLElement { get count(): number { return 0; } set count(input: Missing) {} }'
          : 'export declare class Reading extends HTMLElement { get count(): number; set count(input: Missing); }';
      const source =
        imports +
        "import {Reading} from './reading.js';\ncustomElements.define('x-reading', Reading);\n" +
        markup('<x-reading .count=${false}></x-reading>');
      const {registry, analyze} = await project(t, source, mode, {
        ['reading.' + ext]: component,
      });
      await analyze();
      const record = registry.current()!.byTagName('x-reading')!;
      const owner = record.declarationEvidence.id;
      assert.ok(
        record.analysis.issues.some(
          (issue) =>
            issue.code === 'semantic-error-type' &&
            issue.message.includes('count')
        )
      );
      assert.equal((await registry.memberType(owner, 'count'))?.text, 'number');
      assert.equal(await registry.memberWriteType(owner, 'count'), undefined);
    });
  }

  test(`${mode} detects open parameters on the checker types of fields and setters`, async (t) => {
    const source =
      imports +
      `
type Box<A> = { value: A };
export class List<T = {count:number}> extends HTMLElement {
  set patch(value:Partial<T>) {}
  set fixed(value:Partial<{count:number}>) {}
  set model(value:Box<Box<T>>) {}
  set guard(value: (input: unknown) => input is T) {}
  fields!:Partial<T>;
}
customElements.define('x-open-list', List);
declare global { interface HTMLElementTagNameMap { 'x-mapped-list': List } }
declare const good: {count:number}, bad:{count:string};
declare const isString: (input:unknown) => input is string;
` +
      [
        markup(
          '<x-mapped-list .patch=${good} .fixed=${bad} .fields=${bad} .model=${false} .guard=${isString}></x-mapped-list>'
        ),
        markup(
          '<x-open-list .patch=${good} .fixed=${bad} .fields=${bad} .model=${false} .guard=${isString}></x-open-list>'
        ),
      ].join('\n');
    const {analyze} = await project(t, source, mode);
    const result = await analyze();
    assert.deepEqual(result.names, ["'x-open-list'", 'fixed', 'fields']);
    assert.deepEqual(result.ids, [missingMapping, mismatch, mismatch]);
    assert.deepEqual(
      result.issues.map(({code, range}) => [
        code,
        range && source.slice(range.start, range.end),
      ]),
      [
        'patch',
        'model',
        'guard',
        'patch',
        'fixed',
        'fields',
        'model',
        'guard',
      ].map((name) => [unavailable, name])
    );
  });

  test(`${mode} checks bound parameters only on setter declarations`, async (t) => {
    const source =
      imports +
      `
class List<T = string> extends HTMLElement {
  set callback(fn: <U>(value: U) => U extends Array<infer V> ? V : U) {}
  set mapped(value: { [K in 'a' | 'b']: K extends 'a' ? K : K }) {}
  set fromTrue(fn: <U>(value: U) => U extends string ? T : U) {}
  set fromFalse(fn: <U>(value: U) => U extends string ? U : T) {}
  set constrained(fn: <U>(value: U) => U extends Array<infer V extends T> ? V : U) {}
  set broken(value: Missing[]) {}
}
customElements.define('x-list', List);
declare global { interface HTMLElementTagNameMap { 'x-list': List } }
declare const list: List;
list.callback = list.callback;
list.mapped = list.mapped;
` +
      [
        markup(
          '<x-list .callback=${list.callback} .mapped=${list.mapped}></x-list>'
        ),
        markup('<x-list .callback=${false} .mapped=${false}></x-list>'),
        markup('<x-list .fromTrue=${false} .fromFalse=${false}></x-list>'),
        markup('<x-list .constrained=${false} .broken=${[1]}></x-list>'),
      ].join('\n');

    const {analyze} = await project(t, source, mode);
    const result = await analyze();
    assert.deepEqual(result.ids, [mismatch, mismatch]);
    assert.deepEqual(result.names, ['callback', 'mapped']);
    assert.deepEqual(
      result.issues.map(({code, range}) => [
        code,
        range && source.slice(range.start, range.end),
      ]),
      ['fromTrue', 'fromFalse', 'constrained', 'broken'].map((name) => [
        unavailable,
        name,
      ])
    );
  });

  test(`${mode} uses the field type for auto-accessors with a verified receiver`, async (t) => {
    const source =
      imports +
      `
class List<T = string> extends HTMLElement {
  accessor items: T[] = [];
  accessor count = 0;
}
customElements.define('x-open', List);
declare global { interface HTMLElementTagNameMap {
  'x-list': List;
  'x-broken': List<Missing>;
} }
declare const list: HTMLElementTagNameMap['x-list'];
list.items = ['valid'];
list.items = [1];
` +
      [
        markup('<x-list .items=${["valid"]}></x-list>'),
        markup('<x-list .items=${[1]}></x-list>'),
        markup('<x-open .items=${[1]} .count=${false}></x-open>'),
        markup('<x-broken .items=${["x"]} .count=${false}></x-broken>'),
      ].join('\n');

    const {analyze, registry} = await project(t, source, mode);
    const result = await analyze();
    await contextFor(registry).read(registry.current()!, async ({program}) => {
      const diagnostics = await program.getSemanticDiagnostics(fileName);
      assert.deepEqual(
        diagnostics.map(({code, pos}) => [code, pos]),
        [
          [2304, source.indexOf('Missing')],
          [2322, source.indexOf('[1]') + 1],
        ]
      );
    });

    assert.deepEqual(result.names, ["'x-open'", 'items', 'count']);
    assert.deepEqual(result.ids, [missingMapping, mismatch, mismatch]);
    assert.deepEqual(
      result.diagnostics.map(({targetTypeText}) => targetTypeText),
      [undefined, 'string[]', 'number']
    );
    assert.deepEqual(result.codes, [unavailable, unavailable, unavailable]);
  });

  test(`${mode} uses the same TS7 verdict for fields and auto-accessors after reduction`, async (t) => {
    const source =
      imports +
      `
class List<T> extends HTMLElement {
  field: T[] = [];
  accessor items: T[] = [];
  accessor count = 0;
}
customElements.define('x-open', List);
declare global { interface HTMLElementTagNameMap {
  'x-reduced': List<keyof Missing>;
  'x-error': List<Missing>;
} }
declare const list: HTMLElementTagNameMap['x-reduced'];
declare const rows: string[], flags: boolean[];
list.field = rows;
list.items = rows;
list.field = flags;
list.items = flags;
` +
      [
        markup('<x-reduced .field=${rows} .items=${rows}></x-reduced>'),
        markup(
          '<x-reduced .field=${flags} .items=${flags} .count=${false}></x-reduced>'
        ),
        markup(
          '<x-open .field=${flags} .items=${flags} .count=${false}></x-open>'
        ),
        markup(
          '<x-error .field=${rows} .items=${rows} .count=${false}></x-error>'
        ),
      ].join('\n');
    const {analyze, registry} = await project(t, source, mode);
    const result = await analyze();

    await contextFor(registry).read(registry.current()!, async ({program}) => {
      const diagnostics = await program.getSemanticDiagnostics(fileName);
      assert.deepEqual(
        diagnostics.map(({code, pos}) => [code, pos]),
        [
          [2304, source.indexOf('Missing')],
          [2304, source.lastIndexOf('Missing')],
          [2322, source.indexOf('list.field = flags')],
          [2322, source.indexOf('list.items = flags')],
        ]
      );
    });

    const reduced = '(string | number | symbol)[]';
    assert.deepEqual(result.names, [
      "'x-open'",
      'field',
      'items',
      'count',
      'count',
    ]);
    assert.deepEqual(result.ids, [missingMapping, ...Array(4).fill(mismatch)]);
    assert.deepEqual(
      result.diagnostics.map(({targetTypeText}) => targetTypeText),
      [undefined, reduced, reduced, 'number', 'number']
    );
    assert.deepEqual(
      result.issues.map(({code, range}) => [
        code,
        range && source.slice(range.start, range.end),
      ]),
      ['field', 'items', 'count', 'field', 'items'].map((name) => [
        unavailable,
        name,
      ])
    );
  });

  for (const ext of ['ts', 'd.ts']) {
    test(`${mode} preserves independent public setter types and public reads in .${ext}`, async (t) => {
      const list = component(ext === 'd.ts');
      const restricted = [
        'hidden',
        'restricted',
        'hiddenFirst',
        'restrictedFirst',
      ];
      const unavailableWrites = ['dependent', 'nested', 'self', ...restricted];
      const tags = ['x-open', 'x-mapped'];
      const source =
        imports +
        (ext === 'ts' ? list : "import {List} from './lists.js';") +
        "\ncustomElements.define('x-open', List);\n" +
        tags
          .flatMap((tag) =>
            ['price', ...unavailableWrites].flatMap((name) =>
              ['"free"', 'false'].map((value) =>
                markup(`<${tag} .${name}=\${${value}}></${tag}>`)
              )
            )
          )
          .join('\n');

      const {registry, analyze} = await project(
        t,
        source,
        mode,
        ext === 'ts' ? {} : {'lists.d.ts': list}
      );
      const result = await analyze();
      assert.deepEqual(result.names, ["'x-open'", 'price']);
      assert.deepEqual(result.ids, [missingMapping, mismatch]);
      assert.deepEqual(
        result.diagnostics.map((item) => item.targetTypeText),
        [undefined, 'string | number']
      );
      const incomplete = ['price', ...unavailableWrites, ...unavailableWrites];
      assert.deepEqual(
        result.codes,
        Array(incomplete.length * 2).fill(unavailable)
      );
      assert.deepEqual(
        result.issues.map(
          ({range}) => range && source.slice(range.start, range.end)
        ),
        incomplete.flatMap((name) => [name, name])
      );

      const session = createTemplateAnalysisSession(registry);
      const owner = registry.current()!.byTagName('x-mapped')!
        .declarationEvidence.id;
      const write = await registry.memberWriteType(owner, 'price');
      assert.equal(write?.text, 'string | number');
      assert.deepEqual(await registry.memberWriteType(owner, 'price'), write);
      for (const name of unavailableWrites) {
        assert.equal(
          await registry.memberWriteType(owner, name),
          undefined,
          name
        );
      }

      for (const name of ['price', ...restricted]) {
        assert.equal(
          (await registry.memberType(owner, name))?.text,
          'number',
          name
        );
        const hover = await session.hoverProperty(
          fileName,
          source.indexOf('.' + name + '=') + 2
        );
        assert.equal(hover?.typeText, 'number', name);
      }
    });
  }

  test(`${mode} updates the setter independently of the getter`, async (t) => {
    const file = 'lists.d.ts';
    const original = component(true);
    const dependent = original.replace(
      'price(value: string | number)',
      'price(value: T | null)'
    );
    const source =
      imports +
      "import './lists.js';\n" +
      markup('<x-mapped .price=${false}></x-mapped>');
    const {registry} = await project(t, source, mode, {[file]: original});
    const session = createTemplateAnalysisSession(registry);

    for (const [step, text] of [original, dependent, original].entries()) {
      if (step) {
        await registry.update([
          {fileName: join(currentDirectory, 'src', file), text},
        ]);
      }

      const result = await session.analyzeFile(fileName);
      const id = registry.current()!.byTagName('x-mapped')!.declarationEvidence
        .id;
      assert.equal((await registry.memberType(id, 'price'))?.text, 'number');
      assert.equal(
        (await registry.memberWriteType(id, 'price'))?.text,
        text === dependent ? undefined : 'string | number'
      );
      assert.deepEqual(
        result.diagnostics.map((d) => d.source),
        text === dependent ? [] : [mismatch]
      );
      assert.deepEqual(
        result.issues.map((i) => i.code),
        text === dependent ? [unavailable] : []
      );
    }
  });

  test(`${mode} shares fixed setter evidence with attribute consumers without specializing attributes`, async (t) => {
    const source =
      imports +
      `
export class List<T = 'one' | 'two'> extends LitElement {
  static properties = {size: {type: String}, item: {type: String}};
  get size(): 's' { return 's'; }
  set size(value: 's' | 'm') {}
  item!: T;
}
customElements.define('x-list', List);
declare global { interface HTMLElementTagNameMap { 'x-list': List } }
` +
      markup(
        mode === 'lazy'
          ? '<x-list .size=${"bad"} size="bad" .item=${"bad"} item="bad"></x-list>'
          : '<x-list .size=${"bad"} size="bad" item="bad" .item=${"bad"}></x-list>'
      );

    const {analyze, registry} = await project(t, source, mode);
    const result = await analyze();
    assert.deepEqual(result.ids, [mismatch, mismatch, mismatch]);
    assert.deepEqual(result.names, ['size', 'size', 'item']);
    assert.deepEqual(result.codes, ['attribute-conversion-unavailable']);
    const session = createTemplateAnalysisSession(registry);
    const values = async (prefix: string) => {
      const choices = await session.complete(
        fileName,
        source.indexOf(prefix) + prefix.length
      );
      return choices.map((choice) => choice.label).sort();
    };

    assert.deepEqual(await values(' size="'), ['m', 's']);
    assert.deepEqual(await values(' item="'), []);
  });
}
