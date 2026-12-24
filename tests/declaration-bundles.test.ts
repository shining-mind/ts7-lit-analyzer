import assert from 'node:assert/strict';
import {setup, names, modes, type CheckContext} from './metadata-project.js';
import {
  appearances,
  buttonExample,
  installBundledMixin,
  thumbnailExample,
} from './fixtures/bundled-mixin.mjs';
import {
  actionExample,
  actionAttributes,
  actionVariants,
  mapsExample,
  installInheritedStatics,
} from './fixtures/inherited-statics.mjs';
import {test} from 'vitest';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {bundleBase} from './fixtures/declaration-metadata.mjs';

test('type-only use of a declared base retains independently verified runtime imports', async (t) => {
  const {app, js, file, check} = await setup(t.onTestFinished, {
    installed: true,
  });
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  const button = kit.button.replace(/\.js$/, '.d.ts');
  for (const path of [kit.thumbnailDeclaration, button]) {
    const text = await readFile(path, 'utf8');
    await writeFile(path, text.replace('import {Base}', 'import type {Base}'));
  }
  const image = await readFile(kit.thumbnail, 'utf8');
  for (const [source, tag, field] of [
    [thumbnailExample, 'x-thumbnail', 'width'],
    [buttonExample, 'x-button', 'appearance'],
  ]) {
    await writeFile(file, source);
    await check('lazy', ({view}) => {
      assert.ok(names(view.byTagName(tag)).includes(field), tag);
    });
  }
  await writeFile(kit.thumbnail, "import './base/index.js';\n" + image);
  await writeFile(file, thumbnailExample);
  await check('lazy', ({view}) => {
    assert.ok(names(view.byTagName('x-thumbnail')).includes('width'));
  });
});

for (const mode of modes) {
  test(
    mode +
      ' bundled mixin verifies the named input and anonymous base before recovering decorators',
    async (t) => {
      const {app, js, file, check, cli} = await setup(t.onTestFinished, {
        installed: true,
      });
      const modules = join(app, '../node_modules');
      const kit = await installBundledMixin(modules, await bundleBase(js));
      const text = buttonExample.replace('appearance=""', 'appearance="bad"');
      await writeFile(file, text);
      const verify = async ({
        view,
        session,
      }: Pick<CheckContext, 'view' | 'session'>) => {
        const record = view.byTagName('x-button');
        assert.ok(record, 'registration from the subclass decorator');
        assert.deepEqual(names(record).sort(), [
          'appearance',
          'disabled',
          'rounding',
        ]);
        const binding = record.bindingEvidence!.find(
          (b) => b.name === 'appearance'
        );
        assert.equal(binding!.status, 'confirmed');
        assert.equal(binding!.owner, kit.declaration + '#Base');
        const items = async (needle: string, delta = 0) => {
          const i = text.indexOf(needle);
          assert.ok(i >= 0, needle);
          return (await session.complete(file, i + needle.length + delta)).map(
            (item) => item.label
          );
        };
        assert.deepEqual(
          (await items('<x-button >', -1)).filter((n) =>
            ['rounding', 'appearance', 'disabled', 'context', 'plain'].includes(
              n
            )
          ),
          ['disabled', 'appearance', 'rounding']
        );
        assert.deepEqual(
          (await items('<x-button ?')).filter((n) =>
            ['rounding', 'appearance', 'disabled', 'context', 'plain'].includes(
              n
            )
          ),
          ['disabled']
        );
        assert.deepEqual(
          (await items('appearance="')).sort(),
          appearances.toSorted()
        );
        assert.deepEqual((await items('rounding="')).sort(), ['big', 'small']);
        for (const binding of ['.appearance=', 'appearance=']) {
          const loc = text.indexOf(binding) + 2;
          const hover = await session.hover(file, loc);
          assert.match(hover!.signature, /Appearance \| undefined/);
          assert.equal(hover!.detail!.match(/"[^"]+"/g)!.length, 14);
          const link = await session.definition(file, loc);
          assert.equal(link!.target.fileName, kit.declaration);
        }
      };
      await check(mode, async (c) => {
        await verify(c);
        const old = await readFile(kit.barrel, 'utf8');
        await writeFile(kit.barrel, old.replace('./base.js', './other.js'));
        await c.registry.update([]);
        const broken = (await c.analyze()).view.byTagName('x-button');
        assert.ok(!broken || !names(broken).includes('appearance'));
        await writeFile(kit.barrel, old);
        await c.registry.update([]);
        await verify({...c, ...(await c.analyze())});
      });
      const output = cli('view.ts');
      assert.equal(output.status, 1, output.stdout + output.stderr);
      assert.match(output.stdout, /no-incompatible-type-binding/);
    }
  );
}

for (const mode of modes) {
  test(
    mode + ' bundled mixin follows a changed declaration merge in the consumer',
    async (t) => {
      const {app, js, file, check} = await setup(t.onTestFinished, {
        installed: true,
      });
      await installBundledMixin(
        join(app, '../node_modules'),
        await bundleBase(js)
      );
      const input = (type: string) =>
        buttonExample +
        "\ndeclare module '@demo/buttons/base' { interface Base {proof?:" +
        type +
        '} }';
      const attributes = ({view}: Pick<CheckContext, 'view'>) => {
        const record = view.byTagName('x-button');
        return record ? names(record).sort() : [];
      };
      await writeFile(file, input('string'));
      const operations = [];
      await check(
        mode,
        async (c) => {
          const initial = attributes(c);
          const count = operations.length;
          await c.registry.update([
            {
              fileName: file,
              text: input('string').replace(
                'rounding="big"',
                'rounding="small"'
              ),
            },
          ]);
          assert.deepEqual(attributes(await c.analyze()), initial);
          assert.equal(operations.length, count, 'unchanged declaration merge');
          assert.deepEqual(initial, ['appearance', 'disabled', 'rounding']);
          for (const type of ['number', 'string']) {
            const text = input(type);
            await writeFile(file, text);
            const fresh = await check(mode, attributes);
            assert.deepEqual(
              fresh,
              type === 'string' ? initial : [],
              type + ' fresh'
            );
            await c.registry.update([{fileName: file, text}]);
            assert.deepEqual(
              attributes(await c.analyze()),
              fresh,
              type + ' incremental'
            );
            assert.deepEqual(attributes(c), initial, 'previous view');
          }
        },
        {observe: (event) => operations.push(event)}
      );
    }
  );
}

test('bundled mixin star traversal shares the distinct declaration budget', async (t) => {
  const {app, js, file, check} = await setup(t.onTestFinished, {
    installed: true,
  });
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, buttonExample);
  const barrel = join(kit.mixin, '../index.d.ts');
  const star = await readFile(barrel, 'utf8');
  const names = Array.from({length: 513}, (_, index) => 'types' + index);
  for (const name of names)
    await writeFile(
      join(kit.mixin, '../' + name + '.d.ts'),
      'export type ' + name + '=string;'
    );
  const exports = names.map((name) => "export * from './" + name + ".js';");
  const checkButton = () =>
    check('lazy', (c) => !!c.view.byTagName('x-button'));
  await writeFile(barrel, star + exports.join('\n'));
  assert.equal(await checkButton(), false);
  await writeFile(barrel, star + exports.slice(0, 4).join('\n'));
  assert.equal(await checkButton(), true);
});

for (const mode of modes) {
  test(
    mode + ' bundled mixin follows a merge outside the indexed import graph',
    async (t) => {
      const {app, js, file, check} = await setup(t.onTestFinished, {
        installed: true,
      });
      await installBundledMixin(
        join(app, '../node_modules'),
        await bundleBase(js)
      );
      const input = (type: string) =>
        '/// <reference path="./merge.d.ts" />\n' +
        buttonExample +
        '\nexport type Proof = ' +
        type +
        ';';
      await writeFile(
        join(app, 'merge.d.ts'),
        "import type {Proof} from './view.js'; import '@demo/buttons/base'; declare module '@demo/buttons/base' { interface Base {proof?: Proof} }"
      );
      await writeFile(file, input('string'));
      const matches = (c: Pick<CheckContext, 'view'>) =>
        !!c.view.byTagName('x-button');
      await check(mode, async (c) => {
        assert.equal(matches(c), true);
        for (const type of ['number', 'string']) {
          const text = input(type);
          await writeFile(file, text);
          const fresh = await check(mode, matches);
          assert.equal(fresh, type === 'string', 'fresh ' + type);
          await c.registry.update([{fileName: file, text}]);
          assert.equal(matches(await c.analyze()), fresh, 'updated ' + type);
        }
      });
    }
  );
}

for (const mode of modes) {
  test(
    mode +
      ' static helper inherited across packages leaves all bindings available',
    async (t) => {
      const {app, js, file, check, cli} = await setup(t.onTestFinished, {
        installed: true,
      });
      const kit = await installInheritedStatics(
        join(app, '../node_modules'),
        await bundleBase(js)
      );
      await writeFile(file, actionExample);
      const original = await readFile(kit.base, 'utf8');

      function api({view}: Pick<CheckContext, 'view'>) {
        const fields = (tag: string) => {
          const record = view.byTagName(tag);
          assert.ok(record, tag);
          return names(record).sort();
        };
        return {mixed: fields('x-action'), direct: fields('x-simple-action')};
      }
      const expected = {
        mixed: actionAttributes,
        direct: ['label', 'shape', 'size', 'variant', 'width'],
      };
      await check(mode, async (c) => {
        const labels = async (needle: string) => {
          const start = actionExample.indexOf(needle);
          assert.ok(start >= 0);
          const items = await c.session.complete(
            file,
            start + needle.length - 1
          );
          return items.map(({label}) => label);
        };
        const verify = async (current: Pick<CheckContext, 'view'>) => {
          assert.deepEqual(api(current), expected);
          for (const needle of ['<x-action >', '<x-action sha>']) {
            const all = await labels(needle);
            for (const attribute of actionAttributes) {
              assert.equal(
                all.filter((label) => label === attribute).length,
                1,
                attribute
              );
            }
            assert.ok(!all.includes('defaults') && !all.includes('buildtheme'));
          }
          const flags = await labels('<x-action ?>');
          for (const flag of ['busy', 'disabled', 'quiet'])
            assert.ok(flags.includes(flag));
          assert.deepEqual(
            (await labels('variant=""')).sort(),
            actionVariants.toSorted()
          );
          assert.equal((await labels('shape=""')).length, 8);
          assert.equal((await labels('size=""')).length, 5);
          for (const binding of ['variant="outline"', '.variant=']) {
            const offset = actionExample.indexOf(binding) + 2;
            const hover = await c.session.hover(file, offset);
            assert.match(hover!.signature, /Variant/);
            assert.equal(hover!.detail!.match(/"[^"]+"/g)!.length, 14);
            assert.equal(
              (await c.session.definition(file, offset))!.target.fileName,
              kit.declaration
            );
          }
        };
        await verify(c);
        await writeFile(kit.base, original + '\n_ActionBase.revision = 42;');
        await c.registry.update([]);
        await verify(await c.analyze());
        assert.deepEqual(await check(mode, api), expected);
        assert.deepEqual(api(c), expected);
      });
      if (mode === 'eager') {
        await writeFile(
          file,
          actionExample.replace('variant="outline"', 'variant="invalid"')
        );
        const output = cli('view.ts');
        assert.equal(output.status, 1, output.stdout + output.stderr);
        assert.match(
          output.stdout,
          /Incompatible attribute value for 'variant'/
        );
      }
    }
  );
}

for (const mode of modes) {
  test(
    mode +
      ' static maps on direct and mixed children of a decorated base have separate owners',
    async (t) => {
      const {app, js, file, check} = await setup(t.onTestFinished, {
        installed: true,
      });
      await installInheritedStatics(
        join(app, '../node_modules'),
        await bundleBase(js)
      );
      await writeFile(file, mapsExample);
      await check(mode, async ({view, session}) => {
        for (const [tag, expected] of [
          ['x-mapped-simple', ['label', 'shape', 'size', 'width']],
          ['x-mapped-action', ['caption', 'shape', 'size', 'width']],
          ['x-unrelated-action', []],
        ] as [string, string[]][]) {
          const owner = view.byTagName(tag);
          assert.ok(owner, tag);
          assert.deepEqual(names(owner).sort(), expected, tag);
          const position =
            mapsExample.indexOf('<' + tag + ' >') + tag.length + 2;
          const offered = (await session.complete(file, position)).map(
            (item) => item.label
          );
          const relevant = [
            'caption',
            'label',
            'variant',
            'shape',
            'size',
            'width',
          ];
          assert.deepEqual(
            offered.filter((item) => relevant.includes(item)).sort(),
            expected,
            tag
          );
        }
      });
    }
  );
}

test('static maps require an accepted reactive ancestor after a dependency edit', async (t) => {
  const {app, js, file, check} = await setup(t.onTestFinished, {
    installed: true,
  });
  const kit = await installInheritedStatics(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, mapsExample);
  const source = await readFile(kit.base, 'utf8');
  const disabled = source.replace(
    'extends Foundation {}',
    'extends Foundation { static createProperty() {} }'
  );
  assert.notEqual(source, disabled);
  const inspect = ({view}: Pick<CheckContext, 'view'>) =>
    ['x-mapped-simple', 'x-mapped-action', 'x-unrelated-action'].map((tag) => {
      const owner = view.byTagName(tag);
      assert.ok(owner, tag);
      return names(owner).sort();
    });
  const expected = [
    ['label', 'shape', 'size', 'width'],
    ['caption', 'shape', 'size', 'width'],
    [],
  ];
  await check('lazy', async (c) => {
    assert.deepEqual(inspect(c), expected);
    try {
      await writeFile(kit.base, disabled);
      await c.registry.update([]);
      const now = await c.analyze();
      assert.deepEqual(inspect(now), [[], [], []]);
      assert.deepEqual(await check('eager', inspect), [[], [], []]);
      assert.deepEqual(inspect(c), expected);
    } finally {
      await writeFile(kit.base, source);
    }
    await c.registry.update([]);
    assert.deepEqual(inspect(await c.analyze()), expected);
  });
});

test('nested image edits distinguish a readonly attribute from property writes', async (t) => {
  const {app, js, file, check} = await setup(t.onTestFinished, {
    installed: true,
  });
  const kit = await installBundledMixin(
    join(app, '../node_modules'),
    await bundleBase(js)
  );
  await writeFile(file, thumbnailExample);
  const binding = 'width="400"';
  const start = thumbnailExample.indexOf(binding);
  assert.ok(start > 0);
  const observed = [];
  await check(
    'lazy',
    async ({registry, session, analyze}) => {
      const before = observed.length;
      for (const prefix of [
        '',
        'w',
        'wi',
        'wid',
        'widt',
        'width',
        'widt',
        'wid',
        'wi',
        'w',
        '',
        '.',
        '.w',
        '.width',
      ]) {
        const text = thumbnailExample.replace(binding, prefix);
        await registry.update([{fileName: file, text}]);
        await analyze();
        const position = start + prefix.length;
        const items = await session.complete(file, position);
        const widths = items.filter((item) => item.label === 'width');
        if (prefix.startsWith('.')) {
          assert.equal(widths.length, 0, prefix);
        } else {
          assert.equal(widths.length, 1, prefix);
          const [width] = widths;
          assert.equal(width.kind, 'attribute');
          assert.equal(width.insertText, 'width');
          assert.deepEqual(width.range, {start, end: position});
          assert.ok(!items.some((item) => item.label === 'loading'));
          assert.ok(items.some((item) => item.label === 'height'));
        }
        assert.equal(
          observed.length,
          before,
          'consumer input must reuse the installed packages'
        );
      }
      for (const text of [
        thumbnailExample.replace(binding, '.width=${400}'),
        thumbnailExample,
      ]) {
        await registry.update([{fileName: file, text}]);
        await analyze();
        assert.match(
          (await session.hover(file, start + 2))!.signature,
          /width: number/
        );
        assert.equal(
          (await session.definition(file, start + 2))!.target.fileName,
          kit.thumbnailDeclaration
        );
      }
    },
    {observe: (event) => observed.push(event)}
  );
});
