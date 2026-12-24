import assert from 'node:assert/strict';
import {setup, names, modes} from './metadata-project.js';
import {
  bundledMixinFiles,
  buttonExample,
  installBundledMixin,
  thumbnailExample,
} from './fixtures/bundled-mixin.mjs';
import {
  actionExample,
  actionAttributes,
  installInheritedStatics,
} from './fixtures/inherited-statics.mjs';
import {describe, test, type TestContext} from 'vitest';
import type {CheckContext} from './metadata-project.js';
import {mkdir, readFile, writeFile, cp} from 'node:fs/promises';
import {join} from 'node:path';
import {bundleBase} from './fixtures/declaration-metadata.mjs';

// Enumerate edits without opening a project during test collection.
const {files, paths} = bundledMixinFiles();
const base = files.get(paths.base)!;
const button = files.get(paths.button)!;
const thumbnail = files.get(paths.thumbnail)!;

async function bundled(t: TestContext, example = buttonExample) {
  const {app, js, file, check} = await setup(t.onTestFinished, {
    installed: true,
  });
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );

  await writeFile(file, example);
  return {kit, check, modules: join(app, '../node_modules')};
}

describe('bundled class setup preserves independent fields across static additions', () => {
  const version = base.replace(
    '_Base = Base;',
    '_Base = Base; _Base.version = 2;'
  );
  for (const [label, parent, child] of [
    ['new number on the base temporary', version, thumbnail],
    [
      'static fields sharing names with instance fields',
      base + '\n_Base.appearance = "small";',
      thumbnail.replace(
        '_Thumbnail.styles',
        '_Thumbnail.width = 20, _Thumbnail.internal = "other", _Thumbnail.styles'
      ),
    ],
    [
      'static callback with private state',
      base + '\nlet count = 0; _Base.next = () => ++count;',
      thumbnail,
    ],
    [
      'literal keys and a copy of earlier static data',
      base +
        '\n_Base["version-id"] = 2; _Base.defaults = {enabled: true}; Base.options = {..._Base.defaults};',
      thumbnail.replace(
        '_Thumbnail.styles',
        '_Thumbnail["preview-label"] = "thumbnail", _Thumbnail.styles'
      ),
    ],
    [
      'a default import forwarded by the base',
      base.replace(
        "{createStyleSheet} from './styles.js'",
        "createStyleSheet from './forward.js'"
      ),
      thumbnail,
    ],
    [
      'an unrelated imported function',
      base.replace('= createStyleSheet;', '= consume;'),
      thumbnail,
    ],
    [
      'another helper and arbitrary field names',
      base
        .replace('{createStyleSheet}', '{createStyleSheet as render}')
        .replace('= createStyleSheet;', '= render;')
        .replace('_Base.createStyleSheet', '_Base.renderAsset'),
      thumbnail.replace('Base.createStyleSheet', 'Base.renderAsset'),
    ],
    [
      'an unrelated class field and extra forwarding assignment',
      base.replace(
        'extends LitElement {}',
        'extends LitElement { static extension = 5; }'
      ) + '\n_Base.someExtension = consume;',
      thumbnail,
    ],
    [
      'a computed value independent of the owner',
      base +
        '\n_Base.cache = new Map(); _Base.settings = Object.freeze({name: "custom"});',
      thumbnail,
    ],
    [
      'static data on the exported binding',
      base + '\nBase.options = {revision: 2, choices: [true, false, null]};',
      thumbnail,
    ],
    [
      'static data in a sequence',
      base,
      thumbnail.replace(
        '_Thumbnail.styles',
        '_Thumbnail.label = "preview", _Thumbnail.styles'
      ),
    ],
    [
      'a renamed helper module',
      base.replace('decorate.js', 'runtime-8a2.mjs'),
      thumbnail.replace('decorate.js', 'runtime-8a2.mjs'),
    ],
  ] as const) {
    test(label, async (t) => {
      const {kit, check} = await bundled(t, thumbnailExample);
      const read = ({view}: CheckContext) =>
        names(view.byTagName('x-thumbnail')).sort();
      const expected = [
        'appearance',
        'height',
        'loading',
        'rounding',
        'src',
        'width',
      ];
      const helper = join(kit.thumbnail, '../../decorate.js');
      const chunk = join(helper, '../runtime-8a2.mjs');
      await cp(helper, chunk);
      await writeFile(
        join(kit.base, '../forward.js'),
        "export {createStyleSheet as default} from './styles.js';"
      );
      const unrelated = join(helper, '../unrelated.js');
      await writeFile(unrelated, 'export default value => value;');
      const reads = new Set();
      const allowRead = (path: string) => {
        reads.add(path);
        return true;
      };
      assert.ok(parent !== base || child !== thumbnail, label);
      await writeFile(kit.base, parent);
      await writeFile(
        kit.thumbnail,
        "import other from '../unrelated.js';\nother(1);\n" + child
      );
      assert.deepEqual(await check('lazy', read, {allowRead}), expected);
      assert.ok(!reads.has(unrelated));
    });
  }
});

describe('an elided barrel only corroborates the named class in the installed graph', () => {
  async function project(t: TestContext) {
    const {kit, check, modules} = await bundled(t, thumbnailExample);
    const unused = join(kit.barrel, '../unused.js');
    await writeFile(unused, 'throw new Error("not imported");');
    const hasWidth = (allowRead: (path: string) => boolean = () => true) =>
      check(
        'lazy',
        ({view}) => {
          const record = view.byTagName('x-thumbnail');
          return !!record && names(record).includes('width');
        },
        {allowRead}
      );
    return {kit, modules, hasWidth, unused};
  }
  test('follows verified dependencies and rejects ambiguous aliases', async (t) => {
    const {kit, hasWidth, unused} = await project(t);
    const seen = new Set();
    const barrel = await readFile(kit.barrel, 'utf8');
    await writeFile(kit.barrel, barrel + "\nimport './unused.js';");
    assert.ok(
      await hasWidth((path) => {
        seen.add(path);
        return true;
      })
    );
    assert.ok(seen.has(kit.barrel));
    assert.ok(!seen.has(unused));
    assert.ok(!(await hasWidth((path) => path !== kit.barrel)));
    await writeFile(kit.barrel, barrel);

    const types = await readFile(kit.thumbnailDeclaration, 'utf8');
    const also = "import Other = require('./base/index.js');\n";
    for (const source of [also + types, types + also]) {
      await writeFile(kit.thumbnailDeclaration, source);
      assert.ok(
        await hasWidth(),
        'the extends import selects its own resolution mode'
      );
    }
  });
  const declaration = join(paths.barrel, '../index.d.ts');
  for (const [relative, original, replacement] of [
    [declaration, 'export {Base}', 'export type {Base}'],
    [declaration, 'export {Base}', 'export {type Base}'],
    [declaration, './base.js', './other.js'],
    [paths.barrel, 'export {Base};', 'export {Base}; export {Base};'],
    [paths.thumbnail, './base/base.js', './base/other.js'],
    [paths.base, 'export {Base}', 'export {Base as Other}'],
    [paths.base, '= createStyleSheet;', '= rewrite(Base.prototype);'],
    [paths.base, '= createStyleSheet;', '= (Base.properties = {});'],
    [
      paths.base,
      '= createStyleSheet;',
      '= (Base.prototype.constructor = Other);',
    ],
    [paths.thumbnail, 'import {Base}', 'import type {Base}'],
    [paths.thumbnailDeclaration, './base/index.js', './base/missing.js'],
  ]) {
    test(replacement, async (t) => {
      const {modules, hasWidth} = await project(t);
      const path = join(modules, relative);
      const text = await readFile(path, 'utf8');
      assert.ok(text.includes(original), original);
      await writeFile(path, text.replace(original, replacement));
      assert.equal(await hasWidth(), false, replacement);
    });
  }

  for (const order of ['first', 'last']) {
    test('conflicting re-export ' + order, async (t) => {
      const {kit, hasWidth} = await project(t);
      const direct = await readFile(kit.declaration, 'utf8');
      const conflict = "export {Other as Base} from './other.js';\n";
      const source = order === 'first' ? conflict + direct : direct + conflict;
      await writeFile(kit.declaration, source);
      assert.equal(await hasWidth(), false);
    });
  }
});

describe('bundled mixin verifies named and star exports and the entire constructor shape', () => {
  const barrel = join(paths.mixin, '../index.d.ts');
  const owner = paths.button.replace(/\.js$/, '.d.ts');
  const signature = files.get(paths.mixin)!;
  const star = files.get(barrel)!;
  const button = files.get(owner)!;
  const cases: [string, string, string, boolean][] = [
    [
      'named exports',
      barrel,
      "export {WithForm,FormFeature} from './feature.js';",
      true,
    ],
    [
      'type-only star and explicit exports',
      barrel,
      "export type * from './other.js';\nexport {WithForm,FormFeature} from './feature.js';",
      true,
    ],
    [
      'type-only mixin',
      barrel,
      "export type {WithForm} from './feature.js';\nexport {FormFeature} from './feature.js';",
      false,
    ],
    ['ambiguous stars', barrel, star + "export * from './other.js';", false],
    [
      'two different modules',
      barrel,
      "export {FormFeature} from './feature.js';\nexport {WithForm} from './other.js';",
      false,
    ],
    [
      'wrong mixin return',
      paths.mixin,
      signature.replace('=> T;', '=> Date;'),
      false,
    ],
    ['wrong owner return', owner, button.replace('=> T;', '=> Date;'), false],
    [
      'unrelated return',
      paths.mixin,
      signature.replace('=> T;', '=> {unrelated:T};'),
      false,
    ],
    [
      'invalid constructor bound',
      paths.mixin,
      signature.replace(
        'abstract new (...args:any[])=>{context?:string;proof?:string}',
        'string'
      ),
      false,
    ],
    [
      'wrong intersection',
      paths.mixin,
      signature.replace(' & T;', ' & Date;'),
      false,
    ],
    [
      'overloaded mixin',
      paths.mixin,
      signature
        .replace('WithForm:', 'WithForm:((x:Date)=>Date)&(')
        .replace(' & T;', ' & T);'),
      false,
    ],
  ];
  for (const [label, path, text, available] of cases) {
    test(label, async (t) => {
      const {kit, check, modules} = await bundled(t);
      await writeFile(join(kit.mixin, '../other.d.ts'), signature);
      await writeFile(join(modules, path), text);
      await check('lazy', (c) =>
        assert.equal(!!c.view.byTagName('x-button'), available, text)
      );
    });
  }
});

describe('bundled mixin rejects unverified owner and prototype escapes', () => {
  async function project(t: TestContext) {
    const {kit, check, modules} = await bundled(t);
    await writeFile(
      join(kit.base, '../impostor.js'),
      base.replace('{type: String}', '{attribute:"wrong",type:String}')
    );
    const checkBase = async () =>
      check('lazy', (c) => {
        const record = c.view.byTagName('x-button');
        return record ? names(record) : [];
      });
    return {kit, modules, checkBase};
  }
  const styles = '[Base.styles]';
  const baseStyles = '_Base.styles = [LitElement.styles];';
  test('accepts verified registrations and checks invoked methods', async (t) => {
    const {kit, checkBase} = await project(t);
    const control = await checkBase();
    assert.ok(control.includes('appearance'));
    await writeFile(
      kit.base,
      base.replace(
        'export {Base};',
        'customElements.define("x-base", Base); export {Base};'
      )
    );
    assert.ok(
      (await checkBase()).includes('appearance'),
      'verified registry call'
    );
    await writeFile(kit.base, base);
    const method = base.replace(
      'extends LitElement {}',
      'extends LitElement { static reset() { this.properties = {appearance:{attribute:false}}; } }'
    );
    assert.notEqual(method, base);
    await writeFile(kit.base, method);
    try {
      assert.ok((await checkBase()).includes('appearance'), 'unused method');
      for (const call of ['Base.reset()', 'Base.reset`value`']) {
        const changed = button.replace(styles, '[' + call + ']');
        assert.notEqual(changed, button);
        await writeFile(kit.button, changed);
        assert.ok(!(await checkBase()).includes('appearance'), call);
      }
    } finally {
      await writeFile(kit.base, base);
      await writeFile(kit.button, button);
    }
  });
  for (const [path, needle, replacement] of [
    [paths.button, "import './base/index.js';", ''],
    [
      paths.button,
      "import {Base} from './base/base.js';",
      "import {Base} from './base/impostor.js';",
    ],
    [
      paths.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { Button.properties = {appearance:{attribute:false}}; } }',
    ],
    [
      paths.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { if(yes) this.properties = {appearance:{attribute:false}}; } }',
    ],
    [
      paths.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { const x=this.properties={appearance:{attribute:false}}; } }',
    ],
    [paths.button, styles, '[rewrite(null, Base.prototype)]'],
    [paths.button, styles, '[(Base.properties={},Base.styles)]'],
    [paths.button, styles, '[(_Button.prototype.constructor=Other)]'],
    [paths.button, styles, '[Base.createStyleSheet(Base.prototype)]'],
    [paths.button, styles, '[Base.createStyleSheet(Base)]'],
    [
      paths.button,
      styles,
      '[Base.createProperty("appearance", {attribute:false})]',
    ],
    [paths.button, styles, '[Base.finalize`value`]'],
    [
      paths.button,
      styles,
      '[([Base.createStyleSheet] = [reset]), Base.createStyleSheet()]',
    ],
    [
      paths.button,
      styles,
      '[({compile: Base.createStyleSheet} = other), Base.createStyleSheet()]',
    ],
    [
      paths.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static createProperty() {} }',
    ],
    [
      paths.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { this.createProperty = () => {}; } }',
    ],
    [
      paths.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { this.prototype.constructor = Other; } }',
    ],
    [
      paths.button,
      'WithForm(Base) {}',
      'WithForm(Base) { static { this["elementProperties"].clear(); } }',
    ],
    [
      paths.button,
      styles,
      '[(() => { Base.createStyleSheet = other; })(), Base.createStyleSheet(styles)]',
    ],
    [paths.button, '_Button.formAssociated', '_Button["properties"]'],
    [
      paths.base,
      'apply([property',
      '_Base.createProperty = () => {}; apply([property',
    ],
    [
      paths.base,
      'apply([property',
      '_Base.finalize = () => {}; apply([property',
    ],
    [
      paths.base,
      'apply([property',
      'class Other extends LitElement {} _Base.cache = Object.assign((Base ?? {}).prototype, {constructor: Other}); apply([property',
    ],
    [paths.button, styles, '[Object.assign(Base.properties, {})]'],
    [paths.button, styles, '[(delete Base.properties.appearance)]'],
    [paths.button, '_Button.formAssociated', '_Button[key]'],
    [paths.button, '_Button.formAssociated', '_Button.__proto__'],
    [paths.button, '_Button.formAssociated', '_Button.observedAttributes'],
    [paths.button, '_Button.formAssociated', '_Button.elementProperties'],
    [paths.button, '_Button.formAssociated', '_Button.properties'],
    [paths.base, '[LitElement.styles]', '[rewrite(null,Base.prototype)]'],
    [
      paths.base,
      '[LitElement.styles]',
      '[(() => { Base.properties = {}; })()]',
    ],
    [paths.base, baseStyles, '_Base.properties = {};'],
    [paths.base, baseStyles, '_Base.prototype.constructor = Other;'],
    [
      paths.base,
      'export {Base};',
      'rewrite(null,Base.prototype); export {Base};',
    ],
    [
      paths.base,
      'apply([property',
      'function rewrite(_,C){C.prototype.constructor=class Other extends LitElement{};} rewrite([],Base); apply([property',
    ],
    [
      paths.base,
      'apply([property',
      'const fake={define(_,C){C.prototype.constructor=class Other{};}}; fake.define("x-fake",Base); apply([property',
    ],
    [
      paths.base,
      'apply([property',
      'rewrite([decorator()],Base); apply([property',
    ],
    [
      paths.base,
      'apply([property',
      'const customElements={define(_,C){C.prototype.constructor=class Other{};}}; customElements.define("x-fake",Base); apply([property',
    ],
    [
      paths.base,
      'apply([property',
      'fake.registry.define("x-fake",Base); apply([property',
    ],
    [
      paths.base,
      'apply([property',
      'function borrow(){ return apply([],Base); } apply([property',
    ],
    [
      paths.button,
      'Button = apply([customElement',
      'const props = Button.properties = {appearance:{attribute:false}}; Button = apply([customElement',
    ],
    [
      paths.button,
      'Button = apply([customElement',
      'if(yes) Button.properties = {appearance:{attribute:false}}; Button = apply([customElement',
    ],
    [
      paths.base,
      'apply([property',
      'function rewrite(_, p){p.constructor=class Other{};} rewrite([],Base.prototype); apply([property',
    ],
    [
      paths.base,
      'export {Base};',
      'Base.prototype.constructor = Other; export {Base};',
    ],
  ]) {
    test(replacement || 'missing side-effect import', async (t) => {
      const {modules, checkBase} = await project(t);
      const original = path === paths.base ? base : button;
      const changed = original.replace(needle, replacement);
      assert.notEqual(changed, original);
      await writeFile(join(modules, path), changed);
      const attrs = await checkBase();
      assert.ok(
        !attrs.includes('appearance') && !attrs.includes('wrong'),
        JSON.stringify(attrs)
      );
    });
  }
  test('rejects a redirected barrel', async (t) => {
    const {kit, checkBase} = await project(t);
    const barrel = await readFile(kit.barrel, 'utf8');
    await writeFile(
      join(kit.base, '../redirect.js'),
      "export {Base} from './impostor.js';"
    );
    await writeFile(
      kit.button,
      button
        .replace("import './base/index.js';", '')
        .replace('./base/base.js', './base/redirect.js')
    );
    assert.ok(
      !(await checkBase()).includes('wrong'),
      'a different re-export cannot substitute for a missing barrel'
    );
    await writeFile(kit.barrel, barrel.replace('./base.js', './impostor.js'));
    await writeFile(
      kit.button,
      button.replace('./base/base.js', './base/index.js')
    );
    assert.ok(
      !(await checkBase()).includes('wrong'),
      'matching barrel spellings must also converge'
    );
  });
});

describe('bundled mixin respects static overrides at the actual declaring owner', () => {
  const disabled = '{appearance:{attribute:false}}';
  for (const [source, original, match, write, expected] of [
    [
      paths.button,
      button,
      'WithForm(Base) {}',
      'WithForm(Base) {static properties = ' + disabled + ';}',
      ['disabled', 'rounding'],
    ],
    [
      paths.button,
      button,
      'WithForm(Base) {}',
      'WithForm(Base) {static ["properties"] = ' + disabled + ';}',
      ['disabled', 'rounding'],
    ],
    [
      paths.button,
      button,
      'WithForm(Base) {}',
      'WithForm(Base) {static get "properties"() {return ' + disabled + ';}}',
      ['disabled', 'rounding'],
    ],
    [
      paths.button,
      button,
      'WithForm(Base) {}',
      'WithForm(Base) {static {this.properties=' + disabled + ';}}',
      ['disabled', 'rounding'],
    ],
    [
      paths.button,
      button,
      'export {Button};',
      'Button.properties = ' + disabled + '; export {Button};',
      ['disabled', 'rounding'],
    ],
    [
      paths.button,
      button,
      'export {Button};',
      'Button["properties"] = ' + disabled + '; export {Button};',
      ['disabled', 'rounding'],
    ],
    [
      paths.base,
      base,
      'export {Base};',
      "Base.properties = {plain:{attribute:'plain-name',type:Boolean}}; export {Base};",
      ['appearance', 'disabled', 'plain-name', 'rounding'],
    ],
  ] as const) {
    test(write, async (t) => {
      const {modules, check} = await bundled(t);
      await writeFile(join(modules, source), original.replace(match, write));
      await check('lazy', (c) =>
        assert.deepEqual(names(c.view.byTagName('x-button')).sort(), expected)
      );
    });
  }
});

describe('bundled mixin distinguishes static reads from writes and uses a single installed owner across strategies', () => {
  const example =
    buttonExample +
    '\nexport const baseExample=html`<x-base appearance="outline"></x-base>`;';
  for (const statement of [
    'static { void this.properties; }',
    'static { if (Button.properties) void Button.properties.appearance; }',
    'static cache = this.properties;',
    'static cache = Button.properties = {appearance:{attribute:false}};',
    'static cache = (this.properties.appearance = {attribute:false});',
    'static { delete this.properties.appearance; }',
    'static { Object.assign(this.properties, {appearance:{attribute:false}}); }',
  ]) {
    test(statement, async (t) => {
      const {kit, check} = await bundled(t, example);
      await writeFile(
        kit.button,
        button.replace(
          'WithForm(Base) {}',
          'WithForm(Base) {' + statement + '}'
        )
      );
      await check('lazy', ({view}) => {
        const model = view.byTagName('x-button');
        const safe =
          !statement.includes('attribute:false') &&
          !statement.includes('delete');
        assert.equal(!!model && names(model).includes('appearance'), safe);
      });
    });
  }
  test('a confirmed local variable registers its anonymous class', async (t) => {
    const {kit, check} = await bundled(t, example);
    await writeFile(
      kit.base,
      base.replace(
        'export {Base};',
        'customElements.define("x-base", Base); export {Base};'
      )
    );
    await check('lazy', ({view}) => {
      const record = view.byTagName('x-base');
      assert.ok(record);
      assert.equal(record.registrations[0].fileName, kit.base);
      assert.ok(names(record).includes('appearance'));
    });
  });
  test('verified observedAttributes and decorators share the same anonymous base', async (t) => {
    const {kit, check} = await bundled(t, example);
    await writeFile(
      kit.base,
      base.replace(
        'extends LitElement {}',
        "extends LitElement {static get observedAttributes(){return ['plain']} get plain(){return true}}"
      )
    );
    for (const mode of modes)
      await check(mode, ({view}) => {
        assert.deepEqual(names(view.byTagName('x-button')).sort(), [
          'appearance',
          'disabled',
          'plain',
          'rounding',
        ]);
      });
  });
});

describe('inherited static helpers do not hide configuration changes on a decorated owner', () => {
  const disabled = '{variant:{attribute:false}}';
  for (const [label, body] of [
    ['class field', 'static properties = ' + disabled + ';'],
    [
      'spread from parent',
      'static properties = {...super.properties,variant:{attribute:false}};',
    ],
    [
      'literal parent key',
      'static ["properties"] = {...super["properties"], variant:{attribute:false}};',
    ],
    ['literal key', 'static ["properties"] = ' + disabled + ';'],
    ['getter', 'static get "properties"() { return ' + disabled + '; }'],
    ['assignment in a block', 'static { this.properties = ' + disabled + '; }'],
  ]) {
    test(label, async (t) => {
      const {app, js, file, check} = await setup(t.onTestFinished, {
        installed: true,
      });
      const kit = await installInheritedStatics(
        join(app, '../node_modules'),
        await bundleBase(js)
      );
      await writeFile(file, actionExample);
      const original = await readFile(kit.action, 'utf8');
      const next = original.replace(
        'enhance(ActionBase) {}',
        'enhance(ActionBase) { ' + body + ' }'
      );
      assert.notEqual(next, original);
      await writeFile(kit.action, next);
      await check('lazy', ({view}) => {
        assert.deepEqual(
          names(view.byTagName('x-action')).sort(),
          actionAttributes.filter((key) => key !== 'variant')
        );
        assert.ok(names(view.byTagName('x-simple-action')).includes('variant'));
      });
    });
  }
});

describe('only an invoked method that changes the parent affects a bundled child', () => {
  const mutation = 'properties = {appearance:{attribute:false}};';
  const method = (receiver: string) =>
    base.replace(
      'extends LitElement {}',
      'extends LitElement { static reset() { ' +
        receiver +
        '.' +
        mutation +
        ' } }'
    );
  const assigned = (body: string) =>
    base + '\n_Base.reset = function () { ' + body + ' };';
  for (const [label, source, safe] of [
    ['anonymous class using its outer name', method('Base'), false],
    [
      'static arrow in a class field',
      base.replace(
        'extends LitElement {}',
        'extends LitElement { static reset = () => {this.' + mutation + '}; }'
      ),
      false,
    ],
    [
      'function assigned after declaration',
      assigned('this.' + mutation),
      false,
    ],
    ['assigned function using outer name', assigned('Base.' + mutation), false],
    [
      'arrow using the class alias',
      base + '\n_Base.reset = () => { _Base.' + mutation + ' };',
      false,
    ],
    ['ordinary assigned function', assigned('return this.styles;'), true],
    ['ordinary static callback', base + '\n_Base.reset = () => "local";', true],
  ] as const) {
    test(label, async (t) => {
      const {kit, check} = await bundled(t);
      const hasAppearance = () =>
        check('lazy', ({view}) => {
          const current = view.byTagName('x-button');
          return !!current && names(current).includes('appearance');
        });
      assert.notEqual(source, base);
      await writeFile(kit.base, source);
      await writeFile(kit.button, button);
      assert.equal(await hasAppearance(), true, 'unused');
      for (const path of ['./base/base.js', './base/index.js']) {
        const next = button
          .replace("from './base/base.js'", "from '" + path + "'")
          .replace('[Base.styles]', '[Base.reset()]');
        assert.notEqual(next, button);
        assert.ok(next.includes("from '" + path + "'"));
        await writeFile(kit.button, next);
        assert.equal(await hasAppearance(), safe, path);
      }
    });
  }
});

describe('a missing declaration for a render result leaves readonly attributes usable', () => {
  for (const mode of modes)
    test(mode, async (t) => {
      const {app, js, file, check} = await setup(t.onTestFinished, {
        installed: true,
      });
      // A published return type can name a transitive package that the consumer
      // cannot resolve. Keep that failure outside the complete image fixture.
      const pkg = join(app, '../node_modules/@demo/preview');
      await mkdir(pkg, {recursive: true});
      const declaration = join(pkg, 'index.d.ts');
      await writeFile(
        join(pkg, 'package.json'),
        JSON.stringify({
          name: '@demo/preview',
          type: 'module',
          exports: {'.': {types: './index.d.ts', default: './index.js'}},
        })
      );
      await cp(await bundleBase(js), join(pkg, 'runtime.mjs'));
      await writeFile(
        declaration,
        [
          "import {LitElement} from 'lit';",
          'export declare class Preview extends LitElement {',
          '  readonly width?: number;',
          '  render(): import("@demo/renderer").TemplateResult<1>;',
          '}',
          'declare global { interface HTMLElementTagNameMap {"x-preview": Preview;} }',
        ].join('\n')
      );
      await writeFile(
        join(pkg, 'index.js'),
        [
          "import apply from './runtime.mjs';",
          "import {LitElement, html} from 'lit';",
          "import {property} from 'lit/decorators.js';",
          'export class Preview extends LitElement { render() { return html`<img width=${this.width}>`; } }',
          "apply([property({type: Number})], Preview.prototype, 'width', void 0);",
          "customElements.define('x-preview', Preview);",
        ].join('\n')
      );
      const text = [
        "import {html} from 'lit';",
        "export {Preview} from '@demo/preview';",
        'html`<x-preview width="400"></x-preview><x-preview wi></x-preview>`;',
      ].join('\n');
      await writeFile(file, text);
      const position = text.indexOf(' wi>') + 3;
      const field = text.indexOf('width="400"') + 1;
      await check(mode, async ({view, session}) => {
        const record = view.byTagName('x-preview');
        assert.ok(record);
        assert.ok(
          record.analysis.issues.some(
            (issue) =>
              issue.code === 'semantic-error-type' &&
              issue.message.includes('render')
          ),
          JSON.stringify(record.analysis.issues)
        );
        assert.deepEqual(names(record), ['width']);
        const items = await session.complete(file, position);
        const widths = items.filter((item) => item.label === 'width');
        assert.equal(widths.length, 1);
        assert.deepEqual(widths[0].range, {start: position - 2, end: position});
        assert.match(
          (await session.hover(file, field))!.signature,
          /width: number/
        );
        assert.equal(
          (await session.definition(file, field))!.target.fileName,
          declaration
        );
      });
    });
});
