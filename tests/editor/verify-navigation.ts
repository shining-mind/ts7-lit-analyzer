import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import * as vscode from 'vscode';
import {
  completionLabel,
  change,
  findings,
  until,
} from '../../packages/vscode-extension/e2e/providers.js';

import type {TestHost} from '../../packages/vscode-extension/test/helpers/host-api.js';
import type {ProjectRuntime} from '../../packages/vscode-extension/src/host/project-runtime.js';

interface Responses {
  Hover: vscode.Hover[];
  CompletionItem: vscode.CompletionList;
  Definition: vscode.DefinitionLink[];
}

export async function verifyNavigation(
  host: TestHost,
  runtime: ProjectRuntime,
  doc: vscode.TextDocument,
  root: string
) {
  const {MAP_REPO, MAP_NODE} = process.env;
  assert.ok(MAP_REPO && MAP_NODE);
  const pkg = join(root, 'library');
  const source = join(pkg, 'src/base.ts');
  const declaration = join(pkg, 'dist/base.d.ts');
  const original = await readFile(source, 'utf8');
  const emitted = await readFile(declaration, 'utf8');
  const markup = doc.getText();
  const execute = <K extends keyof Responses>(name: K, offset: number) =>
    vscode.commands.executeCommand<Responses[K]>(
      'vscode.execute' + name + 'Provider',
      doc.uri,
      doc.positionAt(offset)
    );
  const project = () => {
    assert.ok(runtime.serverProject);
    return runtime.serverProject;
  };
  const cli = () => {
    const result = spawnSync(
      MAP_NODE,
      [
        join(MAP_REPO, 'packages/analyzer-cli/dist/bin.js'),
        '--format',
        'list',
        '--no-color',
        'view.ts',
      ],
      {cwd: dirname(doc.fileName), encoding: 'utf8'}
    );
    assert.equal(result.status, 1, result.stderr);
    for (const d of findings(doc).filter(
      (item) => doc.getText(item.range) === 'variant'
    )) {
      const {start, end} = d.range;
      assert.ok(
        result.stdout.includes(
          `view.ts:${start.line + 1}:${start.character + 1}–${end.line + 1}:${end.character + 1}`
        ),
        result.stdout
      );
    }
    assert.ok(!result.stdout.includes('src/base.ts'));
    return result.stdout;
  };

  async function check(
    offset: number,
    origin: string,
    file?: string,
    name?: string,
    full?: RegExp
  ) {
    const links = await execute('Definition', offset);
    assert.equal(links.length, file ? 1 : 0, origin);
    if (!file) return;
    const [link] = links;
    assert.ok(link.targetSelectionRange && link.originSelectionRange && full);
    assert.equal(link.targetUri.fsPath, file, origin);
    assert.equal(doc.getText(link.originSelectionRange), origin);
    const lines = (await readFile(file, 'utf8')).split(/\r?\n/);
    const read = ({start, end}: vscode.Range) =>
      lines
        .slice(start.line, end.line + 1)
        .map((text, index) =>
          text.slice(
            index ? 0 : start.character,
            start.line + index === end.line ? end.character : undefined
          )
        )
        .join('\n');
    assert.equal(read(link.targetSelectionRange), name);
    assert.ok(link.targetRange.contains(link.targetSelectionRange));
    assert.match(read(link.targetRange), full);
  }

  const alias = markup.indexOf('appearance=');
  const next = markup.indexOf('variant-name=');
  const field = markup.indexOf('newField');
  const property = markup.indexOf('variant=');
  async function bindings(active?: string) {
    const offered = await execute(
      'CompletionItem',
      markup.lastIndexOf(' ></x-direct>') + 1
    );
    assert.deepEqual(
      offered.items
        .filter(
          (item) =>
            typeof item.label === 'string' &&
            ['appearance', 'variant-name', 'newField'].includes(item.label)
        )
        .map((item) => item.label),
      active ? [active] : []
    );
    for (const [name, offset] of [
      ['appearance', alias],
      ['variant-name', next],
    ] as const) {
      const hovers = await execute('Hover', offset);
      const html = hovers
        .flatMap((item) =>
          item.contents.map((content) =>
            typeof content === 'string' ? content : content.value
          )
        )
        .filter((value) => value?.includes('(attribute)'));
      if (active === name) {
        assert.match(html[0], /compact.*wide/);
        const values = await execute(
          'CompletionItem',
          offset + name.length + 2
        );
        for (const value of ['compact', 'wide'])
          assert.ok(
            values.items.some((item) => item.label === value),
            value
          );
        await check(
          offset,
          name,
          source,
          'variant',
          /^@property.*variant:.*wide.*;$/
        );
      } else {
        assert.deepEqual(html, []);
        await check(offset, name);
      }
    }
    await check(field, 'newField');
    assert.equal(
      findings(doc).filter((item) => doc.getText(item.range) === 'variant')
        .length,
      4
    );
    assert.ok(!project().inputs()?.sources.includes(source));
  }

  async function bundled(available: boolean) {
    for (const [prefix, span, expected, excluded] of [
      ['x-direct tr>', 'tr', ['trigger'], []],
      ['x-direct arr>', 'arr', ['arrow'], []],
      ['x-direct trigger=', 'trigger', ['trigger'], ['modeless', 'arrow']],
      ['manual" arrow ', 'arrow', ['arrow'], ['trigger', 'modeless']],
      ['x-direct ?>', '', ['arrow', 'modeless'], ['trigger']],
      ['?arrow=${true} ?m>', 'm', ['modeless'], ['arrow']],
      ['arrow ?>', '', ['modeless'], ['arrow']],
    ] as const) {
      const match = markup.indexOf(prefix);
      assert.ok(match >= 0);
      const offset = match + prefix.length - 1;
      const list = await execute('CompletionItem', offset);
      for (const name of expected) {
        const items = list.items.filter(
          (item) => completionLabel(item) === name
        );
        assert.equal(items.length, available ? 1 : 0, prefix + ' ' + name);
        if (available) {
          const range = items[0].range;
          assert.ok(range);
          assert.equal(
            doc.getText(
              range instanceof vscode.Range ? range : range.replacing
            ),
            span
          );
        }
      }
      for (const name of excluded) {
        assert.ok(
          !list.items.some((item) => completionLabel(item) === name),
          prefix + ' ' + name
        );
      }
    }

    const names = (
      await execute(
        'CompletionItem',
        markup.indexOf('x-direct @>') + 'x-direct @'.length
      )
    ).items;
    const rank = (name: string) => {
      const key = names.find(
        (item) => completionLabel(item) === name
      )?.sortText;
      assert.ok(key);
      return key;
    };
    for (const name of ['reset', 'show', 'position-updated']) {
      assert.ok(rank(name) < rank('abort'), name);
    }
    const slots = await execute(
      'CompletionItem',
      markup.indexOf('slot="he') + 'slot="he'.length
    );
    assert.ok(slots.items.some((item) => item.label === 'heading'));
    await check(
      markup.indexOf('reset='),
      'reset',
      source,
      'reset',
      /^@fires \{CustomEvent<void>\} reset - Reset event\.\n \* $/
    );
    const arrow = markup.indexOf('?arrow=') + 1;
    if (available) {
      await check(arrow, 'arrow', source, 'arrow', /^@property.*arrow/);
    } else {
      await check(arrow, 'arrow');
    }
  }

  await bundled(true);
  const helper = join(pkg, 'helpers/decorate.js');
  const implementation = await readFile(helper, 'utf8');
  for (const restored of [false, true]) {
    const prior = project().current();
    await writeFile(
      helper,
      restored
        ? implementation
        : implementation.replace('return c > 3', 'return c > 4')
    );
    await until('helper availability ' + restored, async () => {
      await host.orchestration.idle();
      const current = project()?.current();
      return (
        current &&
        current !== prior &&
        current
          .byTagName('x-direct')
          ?.declaration.attributes?.some((a) => a.name === 'arrow') === restored
      );
    });
    await bundled(restored);
    await check(property, 'variant', source, 'variant', /^@property/);
  }

  const before = cli();
  const view = project().current();
  for (const [tag, name, path] of [
    ['x-direct', 'Direct', 'cards'],
    ['x-reexport', 'Reexported', 'extra'],
    ['x-mixed', 'Mixed', 'cards'],
  ]) {
    const start = markup.indexOf('<' + tag + ' ');
    const target = join(pkg, 'src/' + path + '.ts');
    for (const offset of [
      start + 1,
      markup.indexOf('</' + tag + '>', start) + 2,
    ] as const) {
      await check(offset, tag, target, name, /^export class /);
    }

    for (const binding of ['variant', 'appearance']) {
      const offset = markup.indexOf(binding + '=', start);
      const canonical = await project().templates.definition(
        doc.fileName,
        offset
      );
      assert.ok(canonical);
      assert.equal(canonical.target.fileName, declaration);
      await check(
        offset,
        binding,
        source,
        'variant',
        /^@property.*variant:.*wide.*;$/
      );
    }
  }

  await check(
    markup.indexOf('is-disabled'),
    'is-disabled',
    source,
    'disabled',
    /^@property.*disabled = false;$/
  );
  await check(
    markup.indexOf('refresh='),
    'refresh',
    source,
    'refresh',
    /^async refresh\(\){return 1;}$/
  );
  await check(
    markup.indexOf('count='),
    'count',
    source,
    'count',
    /^get count\(\){return 1;}$/
  );
  await bindings('appearance');

  // Change only source. Keep the emitted identifier's line and column.
  const renamed = original.replace(
    "type: String, attribute: 'appearance'",
    "type:String, attribute:'variant-name'"
  );
  await writeFile(
    source,
    renamed.replace("plain = '';", "plain = ''; newField = 1;")
  );
  await bindings('appearance');
  assert.equal(cli(), before);
  await writeFile(source, '\n' + renamed);
  await check(alias, 'appearance', declaration, 'variant', /^variant:/);
  assert.equal(project().current(), view);

  await writeFile(source, renamed);
  const rebuild = spawnSync(
    MAP_NODE,
    [join(MAP_REPO, 'node_modules/typescript/bin/tsc'), '-p', pkg],
    {encoding: 'utf8'}
  );
  assert.equal(rebuild.status, 0, rebuild.stdout);
  assert.equal(await readFile(declaration, 'utf8'), emitted);
  async function synchronized(alias: boolean) {
    await until('installed alias ' + alias, async () => {
      await host.orchestration.idle();
      const names = project()
        ?.current()
        ?.byTagName('x-direct')
        ?.declaration.attributes?.map((a) => a.name);
      return (
        names &&
        names.includes('appearance') === false &&
        names.includes('variant-name') === alias
      );
    });
  }
  await synchronized(true);
  await bindings('variant-name');
  cli();
  await rm(join(pkg, 'dist/base.js'));
  await synchronized(false);
  await bindings();
  await check(property, 'variant', source, 'variant', /^@property/);
  cli();

  // Hold a real syntax result until the original request has gone stale.
  for (const restart of [false, true]) {
    const resident = project();
    const verify = resident.verifyLocations.bind(resident);
    const gate = Promise.withResolvers<void>();
    let entered = false;
    resident.verifyLocations = async (...args) => {
      const result = await verify(...args);
      entered = true;
      await gate.promise;
      return result;
    };
    try {
      await writeFile(source, renamed + '\n// ' + restart);
      const pending = execute('Definition', property);
      await until('paused definition', () => entered);
      if (restart) {
        await vscode.commands.executeCommand(
          'typescript.native-preview.restart'
        );
      } else {
        await change(doc, 'newField', 'unknownField');
      }
      gate.resolve();
      assert.deepEqual(await pending, []);
    } finally {
      gate.resolve();
      resident.verifyLocations = verify;
    }
    await until('recovered definitions', async () => {
      await host.orchestration.idle();
      return (
        findings(doc).filter((item) => doc.getText(item.range) === 'variant')
          .length === 4 &&
        (await execute('Definition', property))[0]?.targetUri?.fsPath === source
      );
    });
  }
  console.log(
    'Verified mapped links, CLI parity, artifact changes, stale origins and restart'
  );
}
