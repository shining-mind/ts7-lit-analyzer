import assert from 'node:assert/strict';
import {setup, names, modes, type CheckContext} from './metadata-project.js';
import {
  installBundledMixin,
  thumbnailExample,
} from './fixtures/bundled-mixin.mjs';
import {test} from 'vitest';
import {readFile, rm, writeFile, cp} from 'node:fs/promises';
import {join} from 'node:path';
import {
  bundleBase,
  sampleManifest,
  separateBase,
  baseSpecifier,
} from './fixtures/declaration-metadata.mjs';
import {AnalysisCapability} from '../packages/analyzer-core/dist/index.js';

for (const mode of modes) {
  test(
    mode +
      ' selects the imported base package independently of manifest superclass and direct imports',
    async (t) => {
      const {
        app,
        pkg,
        manifest: cards,
        check,
        file,
        cli,
      } = await setup(t.onTestFinished, {manifest: true, installed: true});
      const {manifest, js, declaration, target} = await separateBase(
        pkg,
        join(app, '../node_modules')
      );
      const runtime = await readFile(js, 'utf8');
      const original = await readFile(declaration, 'utf8');
      const source = [
        "import {html} from 'lit';",
        "import {Direct} from 'metadata-kit/cards';",
        'export const element = Direct;',
        'html`<x-direct appearance="bad"></x-direct><x-direct renamed="wide"></x-direct><x-direct ></x-direct>`;',
      ].join('\n');
      const explicit = "import '" + baseSpecifier + "';\n";
      const opaque = runtime.replaceAll('__decorate', 'foreignHelper');
      const rename = runtime.replace("'appearance'", "'renamed'");
      const disabled = runtime.replace(
        "attribute: 'appearance'",
        'attribute: false'
      );
      const states: [string | undefined, string | undefined, string][] = [
        [runtime, 'appearance', 'implementation'],
        [undefined, 'appearance', 'manifest'],
        [opaque, 'appearance', 'manifest'],
        [rename, 'renamed', 'implementation'],
        [disabled, undefined, 'implementation'],
      ];
      async function inspect(
        {record, session, result}: CheckContext,
        text: string,
        alias: string | undefined,
        origin: string,
        reverse: boolean
      ) {
        assert.deepEqual(names(record), alias ? [alias] : []);
        const evidence = record.bindingEvidence!.find(
          (b) => b.memberName === 'variant'
        );
        assert.equal(evidence!.source, origin);
        assert.equal(evidence!.owner, declaration + '#Base');
        assert.equal(evidence!.fileName, origin === 'manifest' ? manifest : js);
        const positions = ['appearance', 'renamed'];
        if (reverse) positions.reverse();
        for (const name of positions) {
          const offset = text.indexOf(name + '=') + 1;
          const def = await session.definition(file, offset);
          const hover = await session.hover(file, offset);
          if (alias === name) {
            assert.equal(def!.target.fileName, declaration);
            const range = def!.target.identifierRange!;
            assert.equal(original.slice(range.start, range.end), 'variant');
            assert.ok(hover);
          } else {
            assert.equal(def, undefined);
            assert.equal(hover, undefined);
          }
        }
        return {
          evidence,
          coverage: record.analysis.incomplete,
          issues: result.issues.map((i) => i.code),
        };
      }
      const derived = JSON.parse(await readFile(cards, 'utf8'));
      for (const [body, alias, origin] of states) {
        if (body === undefined) await rm(js);
        else await writeFile(js, body);
        const direct = derived.modules[0].declarations[0];
        if (body === opaque) direct.superclass.package = 'wrong/subpath';
        if (body === rename) delete direct.superclass;
        await writeFile(cards, JSON.stringify(derived));
        let expected;
        for (const text of [source, explicit + source]) {
          await writeFile(file, text);
          for (const reverse of [false, true]) {
            const facts = await check(mode, (ctx) =>
              inspect(ctx, text, alias, origin, reverse)
            );
            expected ??= facts;
            assert.deepEqual(facts, expected);
          }
          if (
            text === source &&
            [runtime, opaque].some((value) => value === body)
          ) {
            const report = cli('view.ts');
            assert.equal(
              report.status,
              body === runtime ? 1 : 0,
              report.stderr + report.stdout
            );
            if (body === opaque)
              assert.match(report.stdout, /Incomplete coverage/);
          }
        }
      }
      derived.modules[0].declarations[0].attributes = [
        {
          name: 'foreign-claim',
          fieldName: 'variant',
          inheritedFrom: {
            name: 'Base',
            module: 'node_modules/@demo/base-kit/dist/base.js',
          },
        },
      ];
      await writeFile(cards, JSON.stringify(derived));
      const nested = join(pkg, 'node_modules/@demo/base-kit');
      await cp(target, nested, {recursive: true});
      await writeFile(js, runtime.replace("'appearance'", "'different-copy'"));
      const pkgFile = join(target, 'package.json');
      await writeFile(
        pkgFile,
        JSON.stringify({
          ...JSON.parse(await readFile(pkgFile, 'utf8')),
          version: '2.0.0',
        })
      );
      const selected = join(nested, 'dist/base.js');
      const cem = join(nested, 'custom-elements.json');
      await writeFile(selected, opaque);
      const facts = ({record}: Pick<CheckContext, 'record'>) => ({
        names: names(record),
        bindings: record.bindingEvidence!,
        coverage: record.analysis.incomplete,
      });
      await check(mode, async (ctx) => {
        assert.deepEqual(names(ctx.record), ['appearance']);
        for (const [path, body, alias] of [
          [selected, rename, 'renamed'],
          [selected, disabled],
          [selected, opaque, 'appearance'],
          [cem, JSON.stringify(sampleManifest('nested')), 'nested'],
          [cem, undefined],
        ] as [string, string | undefined, string?][]) {
          if (body === undefined) await rm(path);
          else await writeFile(path, body);
          await ctx.registry.update([]);
          const next = facts(await ctx.analyze());
          assert.deepEqual(next.names, alias ? [alias] : []);
          assert.deepEqual(next, await check(mode, facts));
          if (alias)
            assert.ok(
              next.bindings.some(
                (b) => b.name === alias && b.fileName.startsWith(nested + '/')
              )
            );
        }
      });
    }
  );
}

test('mixed manifest keeps only applicable owner facts and respects nearer writes', async (t) => {
  const manifest = sampleManifest('stale-base');
  const baseModule = manifest.modules[0];
  baseModule.path = 'src/base.ts';
  const inheritedFrom = {name: 'Base', module: 'dist/base.js'};
  const direct = {
    kind: 'class',
    name: 'Direct',
    attributes: [
      {name: 'appearance', fieldName: 'variant', inheritedFrom},
      {
        name: 'bad-source',
        fieldName: 'variant',
        inheritedFrom: {...inheritedFrom, module: 'src/base.ts'},
      },
      {name: 'old', fieldName: 'titleText'},
      {name: 'disabled', fieldName: 'silent'},
      {name: 'local', fieldName: 'localValue'},
    ],
  };
  manifest.modules.push({
    kind: 'javascript-module',
    path: 'dist/cards.js',
    declarations: [direct],
  });
  const {check, js, dist} = await setup(t.onTestFinished, {manifest});
  await writeFile(
    js,
    (await readFile(js, 'utf8')).replaceAll('__decorate', 'foreignHelper')
  );
  const dts = join(dist, 'cards.d.ts');
  const runtime = join(dist, 'cards.js');
  const declarations = await readFile(dts, 'utf8');
  await writeFile(
    dts,
    declarations.replace(
      'Direct extends Base {',
      'Direct extends Base { titleText:string;silent:string;localValue:string;'
    )
  );
  const source = await readFile(runtime, 'utf8');
  for (const override of ['', 'variant: options,', '...unknownProperties,']) {
    await writeFile(
      runtime,
      source.replace(
        'Direct extends Base {',
        'Direct extends Base { static properties={' +
          override +
          "titleText:{attribute:'renamed'},silent:{attribute:false}};"
      )
    );
    for (const mode of modes)
      await check(mode, async ({record}) => {
        const expected = ['renamed'];
        if (!override) expected.push('appearance');
        expected.push('local');
        assert.deepEqual(names(record).sort(), expected.sort());
        assert.ok(record.members.some((m) => m.memberName === 'variant'));
        assert.ok(record.analysis.incomplete & AnalysisCapability.attributes);
        assert.ok(
          record.bindingEvidence!.some(
            (b) => b.memberName === 'silent' && b.status === 'disabled'
          )
        );
      });
  }
});

test('one inaccessible entry cannot hide a verified base reached by another import', async (t) => {
  const {check, file, dist, js} = await setup(t.onTestFinished, {
    manifest: true,
  });
  const cards = join(dist, 'cards.js');
  const source = await readFile(file, 'utf8');
  await writeFile(
    js,
    (await readFile(js, 'utf8')).replace("'appearance'", "'verified'")
  );
  for (const denied of [true, false]) {
    if (!denied) await rm(cards);
    for (const text of [source, "import 'metadata-kit';\n" + source]) {
      await writeFile(file, text);
      for (const mode of modes)
        await check(
          mode,
          async ({view}) => {
            for (const tag of ['x-direct', 'x-reexport'])
              assert.deepEqual(names(view.byTagName(tag)), ['verified']);
          },
          {allowRead: (path) => !denied || path !== cards}
        );
    }
  }
});

test('export conditions follow the actual declaration import usage', async (t) => {
  const {check, pkg, dist, app} = await setup(t.onTestFinished, {
    manifest: true,
    installed: true,
  });
  const {target, js} = await separateBase(pkg, join(app, '../node_modules'));
  const config = join(target, 'package.json');
  const data = JSON.parse(await readFile(config, 'utf8'));
  data.exports['./components/base.js'] = {
    types: './dist/base.d.ts',
    import: './dist/base.js',
    require: './dist/require.cjs',
  };
  await writeFile(config, JSON.stringify(data));
  await writeFile(
    join(target, 'dist/require.cjs'),
    (await readFile(js, 'utf8')).replace("'appearance'", "'required'")
  );
  const file = join(app, 'view.ts');
  await writeFile(
    file,
    "import {html} from 'lit';import {Direct} from 'metadata-kit/cards';export {Direct};html`<x-direct .variant=${'wide'}></x-direct>`;"
  );
  const meta = join(pkg, 'package.json');
  const entry = JSON.parse(await readFile(meta, 'utf8'));
  const decl = await readFile(join(dist, 'cards.d.ts'), 'utf8');
  const other = "import Other = require('" + baseSpecifier + "');\n";
  for (const [suffix, expected] of [
    ['.d.cts', 'required'],
    ['.d.mts', 'appearance'],
  ]) {
    entry.exports['./cards'].types = './dist/cards' + suffix;
    await writeFile(meta, JSON.stringify(entry));
    for (const text of [other + decl, decl + other]) {
      await writeFile(join(dist, 'cards' + suffix), text);
      await check('lazy', async ({record}) =>
        assert.deepEqual(names(record), [expected])
      );
    }
  }
});

for (const mode of modes) {
  test(
    mode +
      ' direct inheritance keeps readonly attributes through an elided barrel',
    async (t) => {
      const {app, js, file, check, cli} = await setup(t.onTestFinished, {
        installed: true,
      });
      const kit = await installBundledMixin(
        join(app, '../node_modules'),
        await bundleBase(js)
      );
      await writeFile(file, thumbnailExample);
      const barrel = await readFile(kit.barrel, 'utf8');
      const observed = [];
      const attributes = ({view}: Pick<CheckContext, 'view'>) => {
        const record = view.byTagName('x-thumbnail');
        return record ? names(record).sort() : [];
      };
      const expected = [
        'appearance',
        'height',
        'loading',
        'rounding',
        'src',
        'width',
      ];

      await check(
        mode,
        async (c) => {
          assert.deepEqual(attributes(c), expected);
          const width = thumbnailExample.indexOf('width="400"');
          const labelsAt = async (position: number) =>
            (await c.session.complete(file, position)).map(
              (item) => item.label
            );
          const attrs = await labelsAt(
            thumbnailExample.indexOf(' ></x-thumbnail>') + 1
          );
          for (const name of expected) {
            assert.equal(
              attrs.filter((label) => label === name).length,
              1,
              name
            );
          }
          assert.ok(!attrs.includes('internal'));
          const props = await labelsAt(
            thumbnailExample.indexOf('.></x-thumbnail>') + 1
          );
          assert.ok(props.includes('src'));
          assert.ok(!props.includes('width'));
          assert.match(
            (await c.session.hover(file, width + 1))!.signature,
            /width: number/
          );
          assert.equal(
            (await c.session.definition(file, width + 1))!.target.fileName,
            kit.thumbnailDeclaration
          );

          const start = observed.length;
          const text = thumbnailExample.replace('width="400"', 'wi');
          await c.registry.update([{fileName: file, text}]);
          assert.deepEqual(attributes(await c.analyze()), expected);
          assert.ok((await labelsAt(width + 2)).includes('width'));
          assert.equal(
            observed.length,
            start,
            'local typing reuses the installed artifacts'
          );

          await writeFile(
            kit.barrel,
            barrel.replace('./base.js', './other.js')
          );
          await c.registry.update([]);
          assert.ok(!attributes(await c.analyze()).includes('width'));
          await writeFile(kit.barrel, barrel);
          await c.registry.update([]);
          assert.deepEqual(attributes(await c.analyze()), expected);
        },
        {observe: (event) => observed.push(event)}
      );
      if (mode === 'eager') {
        await writeFile(
          file,
          thumbnailExample.replace('loading="lazy"', 'appearance="invalid"')
        );
        const output = cli('view.ts');
        assert.equal(output.status, 1, output.stdout + output.stderr);
        assert.match(output.stdout, /no-incompatible-type-binding/);
        assert.match(
          output.stdout,
          /'width'.*attribute-conversion-unavailable/
        );
      }
    }
  );
}
