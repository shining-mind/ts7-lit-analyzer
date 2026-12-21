import assert from 'node:assert/strict';
import {basename, join, dirname} from 'node:path';
import {readFile, writeFile, symlink, rm} from 'node:fs/promises';
import * as vscode from 'vscode';
import {
  findings,
  open,
  until,
} from '../../../packages/vscode-extension/fixtures/native-preview/providers.mjs';

export async function run() {
  const matrix = process.env.METADATA_MATRIX === '1';
  const linked = process.env.METADATA_DOC === '1';
  if (matrix && linked) await open('view1.ts');
  const doc = await open('view.ts');
  if (matrix && !linked) await open('view1.ts');
  const host = await vscode.extensions
    .getExtension('ts7-lit-analyzer.ts7-lit-extension')
    .activate();
  const errors = () =>
    findings(doc).filter((d) => doc.getText(d.range) === 'variant');
  await until('property errors', () => errors().length === 4);
  await host.orchestration.idle();
  const coordinator = host.testing.coordinator();
  const runtime = coordinator.runtimes.get(
    coordinator.associations.get(doc.uri.toString(true))
  );
  const view = runtime.serverProject.current();
  for (const error of errors()) {
    const {start, end} = error.range;
    assert.equal(error.severity, vscode.DiagnosticSeverity.Error);
    assert.ok(
      process.env.METADATA_REPORT.includes(
        'view.ts:' +
          (start.line + 1) +
          ':' +
          (start.character + 1) +
          '–' +
          (end.line + 1) +
          ':' +
          (end.character + 1)
      ),
      process.env.METADATA_REPORT
    );
  }
  const inputs = runtime.serverProject
    .inputs()
    .sources.filter((p) => /\/(library|metadata-kit|base-kit)\//.test(p))
    .map((file) => basename(file))
    .sort();
  console.log('Dependency inputs', JSON.stringify(inputs));
  console.log(
    'Supplemental inputs',
    runtime.serverProject.inputs().metadataFiles
  );
  assert.deepEqual(inputs, [
    'base.d.ts',
    'cards.d.ts',
    'extra.d.ts',
    'index.d.ts',
  ]);
  const source = doc.getText();
  const execute = (command, offset) =>
    vscode.commands.executeCommand(
      'vscode.execute' + command + 'Provider',
      doc.uri,
      doc.positionAt(offset)
    );
  async function inspect(offset) {
    const hovers = await execute('Hover', offset);
    const links = await execute('Definition', offset);
    return {
      hover: hovers
        .flatMap((h) => h.contents.map((v) => v.value))
        .filter((v) => v?.includes('(attribute)') || v?.includes('(property)')),
      definitions: links.map((link) =>
        basename((link.targetUri ?? link.uri).fsPath)
      ),
    };
  }
  for (const name of ['x-direct', 'x-mixed', 'x-reexport', 'x-documented']) {
    const record = view.byTagName(name);
    const start = source.indexOf('<' + name + ' ');
    const owner = record.members.find((m) => m.memberName === 'variant');
    const property = await inspect(source.indexOf('.variant', start) + 2);
    const attribute = await inspect(source.indexOf('appearance=', start) + 1);
    const prefix = '<' + name + ' app';
    const target = source.indexOf(prefix + '>');
    assert.ok(target > start);
    const cursor = target + prefix.length;
    const completion = await execute('CompletionItem', cursor);
    const candidates = completion.items.filter(
      (item) =>
        item.label === 'appearance' && typeof item.insertText === 'string'
    ).length;
    const result = {
      candidates,
      name,
      base: basename(owner.declaration.fileName),
      attributes: record.declaration.attributes?.map((a) => a.name) ?? [],
      configurations:
        record.memberConfigurations?.map((c) => c.memberName) ?? [],
      property,
      attribute,
    };
    console.log('Evidence', JSON.stringify(result));
    assert.equal(result.base, 'base.d.ts');
    assert.deepEqual(property.definitions, ['base.d.ts']);
    assert.ok(
      property.hover.some(
        (v) =>
          v.includes('.variant') && v.includes('compact') && v.includes('wide')
      )
    );
    if (process.env.METADATA_BUILT === '1') {
      assert.ok(result.configurations.includes('variant'));
      assert.deepEqual(result.attributes, ['appearance']);
      assert.deepEqual(attribute.definitions, ['base.d.ts']);
      assert.equal(candidates, 1);
      assert.match(attribute.hover[0], /compact/);
      continue;
    }
    assert.deepEqual(result.configurations, []);
    const documented = name === 'x-documented';
    assert.deepEqual(result.attributes, documented ? ['appearance'] : []);
    assert.equal(attribute.hover.length, documented ? 1 : 0);
    assert.equal(candidates, documented ? 1 : 0);
    if (documented) {
      assert.match(attribute.hover[0], /Documented/);
      assert.doesNotMatch(attribute.hover[0], /appearance:/);
    }
    assert.deepEqual(attribute.definitions, documented ? ['cards.d.ts'] : []);
  }

  if (matrix) {
    const baseFile = join(
      dirname(doc.fileName),
      linked
        ? '../library/dist/base.js'
        : '../node_modules/@demo/base-kit/dist/base.js'
    );
    const original = await readFile(baseFile, 'utf8');
    const targets = runtime.serverProject.inputs().metadataFiles;
    assert.ok(targets.some((p) => p.endsWith('/dist/base.js')));
    const old = source.indexOf('appearance=') + 1;
    const fresh = source.indexOf('variant-name=') + 1;
    const selection = source.lastIndexOf(' ></x-direct>') + 1;
    const choices = async () => {
      const values = await execute(
        'CompletionItem',
        source.indexOf('"compact"') + 1
      );
      return values.items
        .filter(
          (item) =>
            item.kind === vscode.CompletionItemKind.EnumMember &&
            typeof item.insertText === 'string'
        )
        .map((item) => item.label)
        .sort();
    };
    assert.deepEqual(await choices(), ['compact', 'wide']);
    const query = async (label, content, expected) => {
      const prior = runtime.serverProject.current();
      if (typeof content === 'function') await content();
      else await writeFile(baseFile, content);
      await until(label, async () => {
        await host.orchestration.idle();
        const current = runtime.serverProject?.current();
        return (
          current &&
          current !== prior &&
          current
            .byTagName('x-direct')
            ?.members.some((m) => m.memberName === 'variant') &&
          current
            .byTagName('x-direct')
            .declaration.attributes.map((a) => a.name)
            .join() === expected
        );
      });
      const completion = await execute('CompletionItem', selection);
      const actual = completion.items
        .filter(
          (i) =>
            ['appearance', 'variant-name'].includes(i.label) &&
            typeof i.insertText === 'string'
        )
        .map((i) => i.label);
      assert.deepEqual(actual, expected ? [expected] : []);
      for (const index of linked ? [fresh, old] : [old, fresh]) {
        const active =
          expected === (index === old ? 'appearance' : 'variant-name');
        const info = await inspect(index);
        assert.equal(info.hover.length, active ? 1 : 0);
        assert.deepEqual(info.definitions, active ? ['base.d.ts'] : []);
        if (active) {
          const [link] = await execute('Definition', index);
          const file = await vscode.workspace.openTextDocument(link.targetUri);
          assert.equal(file.getText(link.targetSelectionRange), 'variant');
          assert.ok(link.targetRange.contains(link.targetSelectionRange));
        }
      }
      assert.equal(errors().length, 4);
      console.log('Verified', label);
    };
    await query(
      'JS-only rename',
      original.replace("'appearance'", "'variant-name'"),
      'variant-name'
    );
    if (linked) {
      await query(
        'shadowed converter in a static block',
        `import {LitElement} from 'lit';
         export class Base extends LitElement {
           static {
             const Number = class {};
             this.properties = {variant: {type: Number, attribute: 'appearance'}};
           }
         }`,
        'appearance'
      );
      assert.deepEqual(
        findings(doc).map((finding) => doc.getText(finding.range)),
        Array(4).fill('variant')
      );
      const variant = runtime.serverProject
        .current()
        .byTagName('x-direct')
        .memberConfigurations.find((config) => config.memberName === 'variant');
      assert.deepEqual(
        variant.options.find((option) => option.name === 'type').value,
        {kind: 'unresolved'}
      );

      await query(
        'source decorators without framework declarations',
        "import {LitElement} from 'lit';import {property as prop,state} from 'lit/decorators.js';export class Base extends LitElement { @prop({attribute:'appearance',type:String}) variant='wide'; @state() pending=false; }",
        'appearance'
      );
      assert.deepEqual(
        runtime.serverProject
          .inputs()
          .sources.filter((p) => p.includes('/library/'))
          .map((p) => basename(p))
          .sort(),
        inputs
      );
      await query(
        'disabled mapping',
        original.replace("attribute: 'appearance'", 'attribute: false'),
        ''
      );
    } else {
      await query('unverified output', 'export class Base {}', 'appearance');
      const [hover] = (await inspect(old)).hover;
      assert.match(hover, /Property .variant/);
      assert.doesNotMatch(hover, /appearance:/);
      assert.deepEqual(await choices(), []);
      await query(
        'disabled mapping',
        original.replace("attribute: 'appearance'", 'attribute: false'),
        ''
      );
      await query('declaration-only CEM', () => rm(baseFile), 'appearance');
      await query(
        'malformed implementation',
        'export class Base {',
        'appearance'
      );
      await query(
        'escaping implementation',
        async () => {
          await rm(baseFile);
          await symlink(doc.fileName, baseFile);
        },
        ''
      );
      await rm(baseFile);
    }
    await query('restored output', original, 'appearance');
    assert.deepEqual(
      view.byTagName('x-direct').declaration.attributes.map((a) => a.name),
      ['appearance']
    );
  }
}
