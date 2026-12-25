import assert from 'node:assert/strict';
import {join} from 'node:path';
import {test, vi} from 'vitest';
import {SymbolFlags, type Symbol as TsSymbol} from 'typescript/async';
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
const components = `
class Prices extends HTMLElement {
  get price(): number { return 0; }
  set price(value: string | number) {}
}
class Base<U> extends Prices { items!: U[]; }
export class List<T = string> extends Base<T> {
  getItems!: () => T[];
  selected?: T;
  maybe?: T | undefined;
}
export class Fixed extends List<number> {}`;
const declarations = `
declare class Prices extends HTMLElement {
  get price(): number;
  set price(value: string | number);
}
declare class Base<U> extends Prices { items: U[]; }
export declare class List<T = string> extends Base<T> {
  getItems: () => T[];
  selected?: T;
  maybe?: T | undefined;
}
export declare class Fixed extends List<number> {}`;
const mapping = `
type Ids = List<number>;
declare global {
  interface HTMLElementTagNameMap {
    'x-names': List;
    'x-ids': Ids;
  }
}`;
const header =
  imports +
  `
import {List, Fixed} from './lists.js';
customElements.define('x-names', List);
customElements.define('x-fixed', Fixed);
declare const names: HTMLElementTagNameMap['x-names'];
declare const ids: HTMLElementTagNameMap['x-ids'];
declare const fixed: Fixed;
declare const strings: string[], numbers: number[];
`;

const writes = [
  ['names', 'items', 'strings'],
  ['names', 'getItems', '() => strings'],
  ['names', 'items', 'numbers', 'string[]'],
  ['names', 'getItems', '() => numbers', '() => string[]'],
  ['ids', 'items', 'numbers'],
  ['ids', 'getItems', '() => numbers'],
  ['ids', 'items', 'strings', 'number[]'],
  ['ids', 'getItems', '() => strings', '() => number[]'],
  ['fixed', 'items', 'numbers'],
  ['fixed', 'items', 'strings', 'number[]'],
  ['names', 'price', '"free"'],
  ['names', 'price', 'false', 'string | number'],
  ['names', 'selected', 'undefined', 'string'],
  ['names', 'maybe', 'undefined'],
] as const;

for (const mode of ['lazy', 'eager'] as const) {
  for (const [file, body] of [
    ['lists.ts', components],
    ['lists.d.ts', declarations],
  ] as const) {
    test(`${mode} ${file} checks registered field writes like direct TS7 assignments`, async (t) => {
      const cases = mode === 'lazy' ? writes : writes.toReversed();
      const direct = cases.map(
        ([tag, name, value]) => `${tag}.${name} = ${value};`
      );
      const templates = cases.map(([tag, name, value]) =>
        markup(`<x-${tag} .${name}=\${${value}}></x-${tag}>`)
      );

      const source = [header, ...direct, ...templates].join('\n');
      const {registry, analyze} = await project(
        t,
        source,
        mode,
        {[file]: body + mapping},
        {exactOptionalPropertyTypes: true}
      );

      const result = await analyze();
      const rejected = cases.flatMap(([, name, , type], index) => {
        if (!type) {
          return [];
        }

        const start =
          source.indexOf(templates[index]) +
          templates[index].indexOf('.' + name) +
          1;
        return [
          {
            assignment: direct[index],
            range: {start, end: start + name.length},
            type,
          },
        ];
      });

      await contextFor(registry).read(
        registry.current()!,
        async ({program}) => {
          const diagnostics = await program.getSemanticDiagnostics(fileName);
          assert.deepEqual(
            diagnostics.map(({pos}) =>
              source.slice(
                source.lastIndexOf('\n', pos) + 1,
                source.indexOf('\n', pos)
              )
            ),
            rejected.map(({assignment}) => assignment)
          );
        }
      );

      assert.deepEqual(result.codes, []);
      assert.deepEqual(
        result.ids,
        rejected.map(() => mismatch)
      );
      assert.deepEqual(
        result.diagnostics.map(({range, targetTypeText}) => [
          range,
          targetTypeText,
        ]),
        rejected.map(({range, type}) => [range, type])
      );

      const view = registry.current()!;
      const owner = view.byTagName('x-names')!;
      assert.equal(owner, view.byTagName('x-ids'));
      assert.equal(owner.hasTypeParameters, true);
      assert.equal(view.byTagName('x-fixed')?.hasTypeParameters, undefined);
      const id = owner.declarationEvidence.id;
      const write = await registry.memberWriteType(id, 'items');
      assert.equal(write?.text, 'T[]');
      assert.equal((await registry.memberType(id, 'price'))?.text, 'number');
      assert.equal(
        (await registry.memberWriteType(id, 'price'))?.text,
        'string | number'
      );

      const muted = await analyze({
        rules: {[mismatch]: 'off', 'no-unknown-property': 'error'},
      });
      assert.deepEqual(muted.diagnostics, []);
      assert.deepEqual(await registry.memberWriteType(id, 'items'), write);
    });
  }

  test(`${mode} checks conditional field types only with a verified mapping`, async (t) => {
    const source =
      imports +
      `
class List<T = string> extends HTMLElement {
  callback!: <U>(value: U) => U extends string ? U : U;
  mapped!: { [K in 'a' | 'b']: K extends 'a' ? K : K };
  fromTrue!: <U>(value: U) => U extends string ? T : U;
  fromFalse!: <U>(value: U) => U extends string ? U : T;
}
customElements.define('x-open', List);
declare global { interface HTMLElementTagNameMap { 'x-list': List } }
declare const list: List;
list.callback = list.callback;
list.mapped = list.mapped;
list.callback = false;
` +
      [
        markup(
          '<x-list .callback=${list.callback} .mapped=${list.mapped}></x-list>'
        ),
        markup(
          '<x-list .fromTrue=${list.fromTrue} .fromFalse=${list.fromFalse}></x-list>'
        ),
        markup(
          '<x-open .callback=${list.callback} .mapped=${list.mapped}></x-open>'
        ),
        markup(
          '<x-open .fromTrue=${list.fromTrue} .fromFalse=${list.fromFalse}></x-open>'
        ),
        markup('<x-list .callback=${false}></x-list>'),
      ].join('\n');

    const {analyze, registry} = await project(t, source, mode);
    const result = await analyze();
    await contextFor(registry).read(registry.current()!, async ({program}) => {
      const diagnostics = await program.getSemanticDiagnostics(fileName);
      assert.deepEqual(
        diagnostics.map(({code, pos}) => [code, pos]),
        [[2322, source.indexOf('list.callback = false')]]
      );
    });

    assert.deepEqual(result.ids, [missingMapping, mismatch]);
    assert.deepEqual(result.names, ["'x-open'", 'callback']);
    assert.equal(
      result.diagnostics[1].range.start,
      source.lastIndexOf('.callback') + 1
    );
    assert.deepEqual(
      result.issues.map(({code, range}) => [code, range?.start]),
      ['callback', 'mapped', 'fromTrue', 'fromFalse'].map((name) => [
        'binding-type-unavailable',
        source.indexOf('.' + name + '=', source.indexOf('<x-open')) + 1,
      ])
    );
  });

  test(`${mode} recognizes local infer parameters in conditional writes`, async (t) => {
    const source =
      imports +
      `
class List<T = string> extends HTMLElement {
  callback!: <U>(value: U) => U extends Array<infer V> ? V : U;
  fromTrue!: <U>(value: U) => U extends Array<infer V> ? T : U;
  fromFalse!: <U>(value: U) => U extends Array<infer V> ? V : T;
  constrained!: <U>(value: U) => U extends Array<infer V extends T> ? V : U;
}
customElements.define('x-open', List);
declare global { interface HTMLElementTagNameMap { 'x-list': List } }
declare const list: List;
list.callback = list.callback;
list.callback = false;
` +
      [
        markup('<x-list .callback=${list.callback}></x-list>'),
        markup('<x-open .callback=${list.callback}></x-open>'),
        markup('<x-list .callback=${false}></x-list>'),
        markup('<x-open .callback=${false}></x-open>'),
        markup(
          '<x-list .fromTrue=${list.fromTrue} .fromFalse=${list.fromFalse}></x-list>'
        ),
        markup(
          '<x-open .fromTrue=${list.fromTrue} .fromFalse=${list.fromFalse}></x-open>'
        ),
        markup('<x-open .constrained=${list.constrained}></x-open>'),
        markup('<x-list .constrained=${false}></x-list>'),
      ].join('\n');

    const {analyze, registry} = await project(t, source, mode);
    const result = await analyze();
    await contextFor(registry).read(registry.current()!, async ({program}) => {
      const diagnostics = await program.getSemanticDiagnostics(fileName);
      assert.deepEqual(
        diagnostics.map(({code, pos}) => [code, pos]),
        [[2322, source.indexOf('list.callback = false')]]
      );
    });

    assert.deepEqual(result.ids, [missingMapping, mismatch, mismatch]);
    assert.deepEqual(result.names, ["'x-open'", 'callback', 'constrained']);
    assert.deepEqual(
      result.diagnostics.slice(1).map(({range}) => range.start),
      [
        source.indexOf('.callback=${false}'),
        source.indexOf('.constrained=${false}'),
      ].map((pos) => pos + 1)
    );
    assert.deepEqual(
      result.issues.map(({code, range}) => [code, range?.start]),
      [
        source.indexOf('.callback=', source.indexOf('<x-open')),
        source.lastIndexOf('.callback='),
        source.lastIndexOf('.fromTrue='),
        source.lastIndexOf('.fromFalse='),
        source.indexOf('.constrained='),
      ].map((pos) => ['binding-type-unavailable', pos + 1])
    );
  });

  test(`${mode} leaves only unverified generic writes incomplete`, async (t) => {
    const source =
      imports +
      `
export class List<T = string> extends HTMLElement {
  items!: T[];
  getItems!: () => T[];
  count = 0;
  labels: string[] = [];
  readonly key!: T;
  get only(): T { throw new Error(); }
  get value(): number { return 0; }
  set value(input: T) {}
}
customElements.define('x-local', List);
interface HTMLElementTagNameMap { 'x-local': List<number> }
declare global {
  interface HTMLElementTagNameMap {
    'x-broken': List<Missing>;
    'x-nested': List<Array<Missing>>;
    'x-ambiguous': List<number>;
    'x-any': List<any>;
    'x-valid': List;
  }
  interface HTMLElementTagNameMap { 'x-ambiguous': List<string> }
}
const rows = ['name'];
` +
      [
        markup(
          '<x-local .items=${rows} .getItems=${() => rows} .count=${false} .labels=${[1]}></x-local>'
        ),
        markup('<x-broken .items=${rows}></x-broken>'),
        markup('<x-nested .getItems=${() => rows}></x-nested>'),
        markup('<x-ambiguous .items=${rows}></x-ambiguous>'),
        markup('<x-any .items=${[1]}></x-any>'),
        markup(
          '<x-valid .key=${1} .only=${1} .value=${false} .items=${[1]}></x-valid>'
        ),
      ].join('\n');

    const {analyze} = await project(t, source, mode);
    const result = await analyze({rules: {'no-unknown-property': 'error'}});
    assert.deepEqual(result.names, ["'x-local'", 'items']);
    assert.deepEqual(result.ids, [missingMapping, mismatch]);
    assert.deepEqual(
      result.issues.map(({code, range}) => [
        code,
        range && source.slice(range.start, range.end),
      ]),
      [
        'items',
        'getItems',
        'count',
        'labels',
        'items',
        'getItems',
        'items',
        'key',
        'only',
        'value',
      ].map((name) => ['binding-type-unavailable', name])
    );
  });

  test(`${mode} preserves independent writes when only part of the receiver is known`, async (t) => {
    const source =
      imports +
      `
export class List<T, U> extends HTMLElement {
  items!: T[];
  extra!: U;
  load!: () => T[];
  labels!: () => string[];
  address!: {city: string};
}
customElements.define('x-open', List);
declare global {
  interface HTMLElementTagNameMap {
    'x-partial': List<string, Missing>;
    'x-object': List<{id: Missing}, number>;
  }
}
` +
      [
        markup(
          '<x-open .load=${() => [1]} .labels=${() => [1]} .address=${{city: 1}}></x-open>'
        ),
        markup('<x-partial .items=${[1]} .extra=${1}></x-partial>'),
        markup('<x-object .items=${[{}]} .extra=${"bad"}></x-object>'),
      ].join('\n');

    const {analyze} = await project(t, source, mode);
    const result = await analyze();
    assert.deepEqual(result.names, ["'x-open'", 'items', 'extra']);
    assert.deepEqual(result.ids, [missingMapping, mismatch, mismatch]);
    assert.deepEqual(
      result.diagnostics.map((item) => item.targetTypeText),
      [undefined, 'string[]', 'number']
    );
    assert.deepEqual(
      result.issues.map(({code, range}) => [
        code,
        range && source.slice(range.start, range.end),
      ]),
      [
        ['binding-type-unavailable', 'load'],
        ['binding-type-unavailable', 'labels'],
        ['binding-type-unavailable', 'address'],
        ['binding-type-unavailable', 'extra'],
        ['binding-type-unavailable', 'items'],
      ]
    );
  });

  test(`${mode} separates a different map owner from registration and member checks`, async (t) => {
    const source =
      imports +
      `
class List<T = string> extends HTMLElement {
  items!: T[];
  count = 0;
  private secret!: T;
}
customElements.define('x-list', List);
interface Other<U> extends HTMLElement { items: U[] }
declare global {
  interface HTMLElementTagNameMap {
    'x-list': Other<boolean>;
    'x-valid': List;
  }
}
` +
      markup(
        '<x-list .items=${["x"]} .count=${false}></x-list>' +
          '<x-valid .secret=${1} .missing=${1}></x-valid>'
      );

    const {analyze} = await project(t, source, mode);
    const result = await analyze({
      rules: {
        'no-unknown-property': 'error',
        'no-missing-element-type-definition': 'error',
      },
    });

    assert.deepEqual(result.names, ["'x-list'", 'missing']);
    assert.deepEqual(result.ids, [
      'no-missing-element-type-definition',
      'no-unknown-property',
    ]);
    assert.deepEqual(result.codes, [
      'binding-type-unavailable',
      'binding-type-unavailable',
      'binding-type-unavailable',
      'unknown-template-member',
    ]);
  });

  test(`${mode} restores independent writes when a mapping is added in another file`, async (t) => {
    const source =
      imports +
      `
export class List<T = string> extends HTMLElement { count = 0; items!: T[]; }
customElements.define('x-list', List);
` +
      markup('<x-list .count=${false} .items=${["valid"]}></x-list>');
    const missing = 'export {};';
    const mapped = `import type {List} from './rules.js';
declare global { interface HTMLElementTagNameMap { 'x-list': List } }`;
    const {registry, analyze} = await project(t, source, mode, {
      'map.d.ts': missing,
    });
    const session = createTemplateAnalysisSession(registry);
    const muted = await analyze({rules: {[missingMapping]: 'off'}});
    assert.deepEqual(muted.ids, []);
    assert.deepEqual(muted.codes, [
      'binding-type-unavailable',
      'binding-type-unavailable',
    ]);

    for (const text of [missing, mapped, missing]) {
      await registry.update([
        {fileName: join(currentDirectory, 'src/map.d.ts'), text},
      ]);
      const result = await session.analyzeFile(fileName);
      const fresh = await project(t, source, mode, {'map.d.ts': text});
      const control = await fresh.analyze();
      assert.deepEqual(result.diagnostics, control.diagnostics);
      assert.deepEqual(result.issues, control.issues);
      assert.deepEqual(
        control.ids,
        text === missing ? [missingMapping] : [mismatch]
      );
      assert.deepEqual(
        control.names,
        text === missing ? ["'x-list'"] : ['count']
      );
      assert.deepEqual(control.codes, text === missing ? muted.codes : []);
    }
  });

  test(`${mode} uses the global map and updates a competing registration`, async (t) => {
    const source =
      imports +
      "import './owner.js';\n" +
      markup(
        '<x-list .items=${[1]} .count=${false}></x-list><x-fixed .items=${["x"]}></x-fixed>'
      );
    const owner = `
export class List<T = string> extends HTMLElement { items!: T[]; count = 0; }
class Other extends HTMLElement { items!: boolean[]; }
class Fixed extends List<number> {}
customElements.define('x-list', List);
customElements.define('x-fixed', Fixed);
interface HTMLElementTagNameMap { 'x-list': Other }
declare global { interface HTMLElementTagNameMap { 'x-list': List } }`;
    const conflict = owner + "\ncustomElements.define('x-list', Other);";
    const {registry} = await project(t, source, mode, {'owner.ts': owner});
    const session = createTemplateAnalysisSession(registry);
    const dependency = join(currentDirectory, 'src/owner.ts');

    for (const [step, text] of [owner, conflict, owner].entries()) {
      if (step) {
        await registry.update([{fileName: dependency, text}]);
      }

      const actual = await session.analyzeFile(fileName);
      const fresh = await project(t, source, mode, {'owner.ts': text});
      const expected = await fresh.analyze();
      assert.deepEqual(actual.diagnostics, expected.diagnostics);
      assert.deepEqual(actual.issues, expected.issues);
      assert.deepEqual(
        registry
          .current()!
          .components()
          .map((c) => c.declaration.name)
          .sort(),
        text === owner ? ['Fixed', 'List'] : ['Fixed', 'List', 'Other']
      );
      assert.deepEqual(
        actual.diagnostics.map((item) => item.targetTypeText),
        text === owner ? ['string[]', 'number', 'number[]'] : ['number[]']
      );
      assert.deepEqual(
        actual.issues.map((item) => item.code),
        text === owner
          ? []
          : ['unknown-template-component', 'unknown-template-component']
      );
    }
  });

  test(`${mode} trusts a reduced checker type despite an earlier TypeScript error`, async (t) => {
    const source =
      imports +
      `
class List<T = keyof Missing> extends HTMLElement { items!: T[]; }
customElements.define('x-list', List);
declare global { interface HTMLElementTagNameMap { 'x-list': List } }
declare const list: HTMLElementTagNameMap['x-list'];
declare const rows: string[], flags: boolean[];
list.items = rows;
list.items = flags;
` +
      markup(
        '<x-list .items=${rows}></x-list><x-list .items=${flags}></x-list>'
      );

    const {registry, analyze} = await project(t, source, mode);
    const result = await analyze();
    await contextFor(registry).read(registry.current()!, async ({program}) => {
      const errors = await program.getSemanticDiagnostics(fileName);
      assert.deepEqual(
        errors.map(({code, pos}) => [code, pos]),
        [
          [2304, source.indexOf('Missing')],
          [2322, source.indexOf('list.items = flags')],
        ]
      );
    });

    assert.deepEqual(result.codes, []);
    assert.deepEqual(result.ids, [mismatch]);
    assert.deepEqual(result.names, ['items']);
    assert.equal(
      result.diagnostics[0].range.start,
      source.lastIndexOf('.items') + 1
    );
    assert.equal(
      result.diagnostics[0].targetTypeText,
      '(string | number | symbol)[]'
    );
  });

  test(`${mode} lets the checker apply optional write semantics`, async (t) => {
    const source =
      header +
      markup('<x-names .selected=${undefined} .maybe=${undefined}></x-names>');
    const {analyze} = await project(
      t,
      source,
      mode,
      {'lists.ts': components + mapping},
      {exactOptionalPropertyTypes: false}
    );
    const result = await analyze();
    assert.deepEqual(result.codes, []);
    assert.deepEqual(result.names, []);
  });

  test(`${mode} refuses conflicting arguments in either order and refreshes the receiver`, async (t) => {
    const source =
      imports +
      "import './list.js';\n" +
      markup('<x-list .items=${[false]} .count=${false}></x-list>');
    const owner = `export class List<T> extends HTMLElement { items!: T[]; count = 0; }
customElements.define('x-list', List);`;
    const entry = (type: string) =>
      `declare global { interface HTMLElementTagNameMap { 'x-list': List<${type}> } }`;
    const names = entry('string');
    const ids = entry('number');
    const original = owner + names + ids;
    const {registry} = await project(t, source, mode, {'list.ts': original});
    const session = createTemplateAnalysisSession(registry);

    for (const [step, text] of [
      original,
      owner + ids + names,
      owner + names,
    ].entries()) {
      if (step) {
        await registry.update([
          {fileName: join(currentDirectory, 'src/list.ts'), text},
        ]);
      }
      const result = await session.analyzeFile(fileName);
      const fresh = await project(t, source, mode, {'list.ts': text});
      const expected = await fresh.analyze();
      assert.deepEqual(result.diagnostics, expected.diagnostics);
      assert.deepEqual(result.issues, expected.issues);
      assert.deepEqual(expected.names, step === 2 ? ['items', 'count'] : []);
      assert.deepEqual(
        expected.codes,
        step === 2
          ? []
          : ['binding-type-unavailable', 'binding-type-unavailable']
      );
    }
  });

  test(`${mode} accepts matching declarations of the same global map entry`, async (t) => {
    const source =
      header +
      markup(
        '<x-names .items=${numbers}></x-names><x-ids .items=${strings}></x-ids>'
      );

    const {analyze} = await project(t, source, mode, {
      'lists.ts': components + mapping,
      'extra.d.ts': `
import type {List} from './lists.js';
declare global {
  interface HTMLElementTagNameMap {
    'x-names': List<string>;
    'x-ids': List<number>;
  }
}`,
    });

    const result = await analyze();
    assert.deepEqual(result.codes, []);
    assert.deepEqual(
      result.diagnostics.map((item) => item.targetTypeText),
      ['string[]', 'number[]']
    );
  });

  test(`${mode} checks a local generic class through its global mapping`, async (t) => {
    const source =
      imports +
      `
class Local<T = string> extends HTMLElement {
  items!: T[];
  selected?: T;
  get value(): number { return 0; }
  set value(input: T | null) {}
}
customElements.define('x-list', Local);
declare global {
  interface HTMLElementTagNameMap {
    'x-list': Local;
    'x-missing': Local<Missing>;
  }
}
` +
      markup(
        '<x-list .items=${["ok"]} .selected=${undefined} .value=${false}></x-list>' +
          '<x-list .items=${[1]}></x-list><x-missing .items=${[1]}></x-missing>'
      );

    const {analyze} = await project(
      t,
      source,
      mode,
      {},
      {exactOptionalPropertyTypes: true}
    );
    const result = await analyze();
    assert.deepEqual(result.names, ['selected', 'items']);
    assert.deepEqual(
      result.diagnostics.map((item) => item.targetTypeText),
      ['string', 'string[]']
    );
    assert.deepEqual(result.codes, [
      'binding-type-unavailable',
      'binding-type-unavailable',
    ]);
  });

  test(`${mode} updates generic defaults and tag mappings for an unchanged consumer`, async (t) => {
    const source =
      header +
      markup(
        '<x-names .items=${strings} .getItems=${() => numbers}></x-names>'
      );

    const original = declarations + mapping;
    const {registry} = await project(t, source, mode, {'lists.d.ts': original});
    const session = createTemplateAnalysisSession(registry);
    const dependency = join(currentDirectory, 'src/lists.d.ts');
    const before = await session.analyzeFile(fileName);
    assert.deepEqual(
      before.diagnostics.map((item) => item.targetTypeText),
      ['() => string[]']
    );

    for (const [text, target] of [
      [original.replace('T = string', 'T = number'), 'number[]'],
      [original, '() => string[]'],
      [
        original.replace("'x-names': List;", "'x-names': List<number>;"),
        'number[]',
      ],
      [original, '() => string[]'],
    ] as const) {
      await registry.update([{fileName: dependency, text}]);
      const updated = await session.analyzeFile(fileName);
      const fresh = await project(t, source, mode, {'lists.d.ts': text});
      const expected = await fresh.analyze();
      assert.deepEqual(updated.issues, []);
      assert.deepEqual(updated.diagnostics, expected.diagnostics);
      assert.deepEqual(
        updated.diagnostics.map((item) => item.targetTypeText),
        [target]
      );
    }
  });
}

test('repeated writes resolve one instance per generic tag in a pass', async (t) => {
  const block = markup(
    '<x-names .items=${strings} .getItems=${() => strings}></x-names>' +
      '<x-ids .items=${numbers} .getItems=${() => numbers}></x-ids>' +
      '<x-fixed .items=${numbers}></x-fixed>' +
      '<x-nested .items=${[strings]} .getItems=${() => [strings]}></x-nested>'
  );

  const {registry, analyze} = await project(
    t,
    header + block.repeat(5),
    'eager',
    {
      'lists.ts':
        components +
        mapping +
        `
        declare global { interface HTMLElementTagNameMap { 'x-nested': List<string[]> } }`,
    }
  );

  const view = await registry.collect();
  await contextFor(registry).read(view, async ({checker}) => {
    const global = await checker.resolveName(
      'HTMLElementTagNameMap',
      SymbolFlags.Type
    );
    assert.ok(global);
    const map = await checker.getDeclaredTypeOfSymbol(global);
    const ids: number[] = [];
    for (const tag of ['x-names', 'x-ids', 'x-nested']) {
      const instance = await map.getProperty(tag);
      assert.ok(instance);
      ids.push(instance.id);
    }

    const types = vi.spyOn(checker, 'getTypeOfSymbol');
    const result = await analyze();
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.codes, []);
    const lookups = types.mock.calls.flatMap(
      ([symbol]: [TsSymbol | readonly TsSymbol[]]) =>
        'id' in symbol ? [symbol.id] : []
    );
    assert.deepEqual(
      lookups.filter((id) => ids.includes(id)).sort(),
      ids.sort()
    );
  });
});
