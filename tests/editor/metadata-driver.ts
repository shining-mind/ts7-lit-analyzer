import type {WebComponentRecord} from '../../packages/analyzer-core/dist/index.js';
import assert from 'node:assert/strict';
import {basename, join, dirname} from 'node:path';
import {readFile, writeFile, symlink, rm} from 'node:fs/promises';
import * as vscode from 'vscode';
import {
  findings,
  until,
} from '../../packages/vscode-extension/e2e/providers.js';

import {
  execute as command,
  type TestHost,
} from '../../packages/vscode-extension/test/helpers/host-api.js';

interface Project {
  app: string;
  documented: boolean;
  report: string;
}
interface Input {
  doc: vscode.TextDocument;
  linked: boolean;
  report: string;
  matrix: boolean;
}

export async function run() {
  assert.ok(process.env.METADATA_PROJECTS);
  const projects: Project[] = JSON.parse(process.env.METADATA_PROJECTS);
  const folders = vscode.workspace.workspaceFolders;
  assert.ok(folders);
  assert.equal(folders.length, projects.length);
  const inputs: Input[] = [];
  for (const [index, {app, documented, report}] of projects.entries()) {
    const folder: vscode.Uri = folders[index].uri;
    assert.equal(folder.fsPath, app);
    const open = async (name: string) => {
      const doc = await vscode.workspace.openTextDocument(
        vscode.Uri.joinPath(folder, name)
      );
      await vscode.window.showTextDocument(doc, {
        preview: false,
        viewColumn: index + 1,
      });
      return doc;
    };
    const matrix = process.env.METADATA_MATRIX === '1';
    if (matrix && documented) await open('view1.ts');
    const doc = await open('view.ts');
    if (matrix && !documented) await open('view1.ts');
    inputs.push({doc, linked: documented, report, matrix});
  }
  for (const input of inputs) {
    await verify(input, inputs.find((other) => other !== input)?.doc);
  }
}

async function verify(
  {doc, linked, report, matrix}: Input,
  control: vscode.TextDocument | undefined
) {
  const host = await vscode.extensions
    .getExtension<TestHost>('ts7-lit-analyzer.ts7-lit-extension')!
    .activate();
  // activate() can finish before Native Preview reports a ready connection.
  // Until then idle() is a no-op and the test coordinator is absent.
  const coordinator = await until('Native Preview coordinator', () =>
    host.testing.coordinator()
  );
  async function publication(label: string) {
    // A follow-up watcher notification can clear Problems while the other
    // project is being queried. Return the same publication that we inspect.
    return until(
      label + ' published diagnostics for ' + doc.fileName,
      async () => {
        await host.orchestration.idle();
        assert.equal(host.testing.coordinator(), coordinator);
        const key = coordinator.associations.get(doc.uri.toString(true));
        const runtime = key && coordinator.runtimes.get(key);
        if (!runtime || runtime.stale) return undefined;
        const diagnostics = findings(doc);
        return diagnostics.length ? {runtime, diagnostics} : undefined;
      }
    );
  }
  const {runtime, diagnostics} = await publication('initial');
  const initialErrors = diagnostics.filter(
    (d) => doc.getText(d.range) === 'variant'
  );
  assert.equal(initialErrors.length, 4);
  assert.ok(runtime.serverProject);
  const view = runtime.serverProject.current();
  assert.ok(view);
  for (const error of initialErrors) {
    const {start, end} = error.range;
    assert.equal(error.severity, vscode.DiagnosticSeverity.Error);
    assert.ok(
      report.includes(
        'view.ts:' +
          (start.line + 1) +
          ':' +
          (start.character + 1) +
          '–' +
          (end.line + 1) +
          ':' +
          (end.character + 1)
      ),
      report
    );
  }
  const dependencies = runtime.serverProject.inputs();
  assert.ok(dependencies);
  const inputs = dependencies.sources
    .filter((p) => /\/(library|metadata-kit|base-kit)\//.test(p))
    .map((file) => basename(file))
    .sort();
  console.log('Dependency inputs', JSON.stringify(inputs));
  console.log('Supplemental inputs', dependencies.metadataFiles);
  assert.deepEqual(inputs, [
    'base.d.ts',
    'cards.d.ts',
    'extra.d.ts',
    'index.d.ts',
  ]);
  const source = doc.getText();
  const position = (offset: number) => doc.positionAt(offset);
  const complete = (offset: number) =>
    command('vscode.executeCompletionItemProvider', doc.uri, position(offset));
  const definitions = (offset: number) =>
    command('vscode.executeDefinitionProvider', doc.uri, position(offset));
  async function inspect(offset: number) {
    const hovers = await command(
      'vscode.executeHoverProvider',
      doc.uri,
      position(offset)
    );
    const links = await command<(vscode.DefinitionLink | vscode.Location)[]>(
      'vscode.executeDefinitionProvider',
      doc.uri,
      position(offset)
    );
    return {
      hover: hovers
        .flatMap((h) =>
          h.contents.map((v) => (typeof v === 'string' ? v : v.value))
        )
        .filter((v) => v?.includes('(attribute)') || v?.includes('(property)')),
      definitions: links.map((link) =>
        basename(('targetUri' in link ? link.targetUri : link.uri).fsPath)
      ),
    };
  }
  for (const name of ['x-direct', 'x-mixed', 'x-reexport', 'x-documented']) {
    const record: WebComponentRecord | undefined = view.byTagName(name);
    assert.ok(record);
    const start = source.indexOf('<' + name + ' ');
    const owner: WebComponentRecord['members'][number] | undefined =
      record.members.find((m) => m.memberName === 'variant');
    assert.ok(owner?.declaration);
    const property = await inspect(source.indexOf('.variant', start) + 2);
    const attribute = await inspect(source.indexOf('appearance=', start) + 1);
    const prefix = '<' + name + ' app';
    const target = source.indexOf(prefix + '>');
    assert.ok(target > start);
    const cursor = target + prefix.length;
    const completion = await complete(cursor);
    const candidates = completion.items.filter(
      (item) =>
        item.label === 'appearance' && typeof item.insertText === 'string'
    ).length;
    const base = basename(owner.declaration.fileName);
    const attributes: string[] =
      record.declaration.attributes?.map((a) => a.name) ?? [];
    const configurations: string[] =
      record.memberConfigurations?.map((c) => c.memberName) ?? [];
    const result = {
      candidates,
      name,
      base,
      attributes,
      configurations,
      property,
      attribute,
    };
    console.log('Evidence', JSON.stringify(result));
    assert.equal(base, 'base.d.ts');
    assert.deepEqual(property.definitions, ['base.d.ts']);
    assert.ok(
      property.hover.some(
        (v) =>
          v.includes('.variant') && v.includes('compact') && v.includes('wide')
      )
    );
    if (process.env.METADATA_BUILT === '1') {
      assert.ok(configurations.includes('variant'));
      assert.deepEqual(attributes, ['appearance']);
      assert.deepEqual(attribute.definitions, ['base.d.ts']);
      assert.equal(candidates, 1);
      assert.match(attribute.hover[0], /compact/);
      continue;
    }
    assert.deepEqual(configurations, []);
    const documented = name === 'x-documented';
    assert.deepEqual(attributes, documented ? ['appearance'] : []);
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
    const targets = dependencies.metadataFiles;
    assert.ok(targets?.some((p) => p.endsWith('/dist/base.js')));
    const old = source.indexOf('appearance=') + 1;
    const fresh = source.indexOf('variant-name=') + 1;
    const selection = source.lastIndexOf(' ></x-direct>') + 1;
    const choices = async () => {
      const values = await complete(source.indexOf('"compact"') + 1);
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
    const query = async (
      label: string,
      content: string | (() => Promise<void>),
      expected: string
    ) => {
      assert.ok(runtime.serverProject);
      const prior = runtime.serverProject.current();
      if (typeof content === 'function') await content();
      else await writeFile(baseFile, content);
      await until(label, async () => {
        await host.orchestration.idle();
        const current = runtime.serverProject?.current();
        return (
          current &&
          !runtime.stale &&
          current !== prior &&
          current
            .byTagName('x-direct')
            ?.members.some((m) => m.memberName === 'variant') &&
          current
            .byTagName('x-direct')
            ?.declaration.attributes?.map((a) => a.name)
            .join() === expected
        );
      });
      const completion = await complete(selection);
      const actual = completion.items
        .filter(
          (i) =>
            typeof i.label === 'string' &&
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
          const [link] = await definitions(index);
          const file = await vscode.workspace.openTextDocument(link.targetUri);
          assert.ok(link.targetSelectionRange);
          assert.equal(file.getText(link.targetSelectionRange), 'variant');
          assert.ok(link.targetRange.contains(link.targetSelectionRange));
        }
      }
      if (control) {
        // Both applications register the same tag. Editing either dependency
        // must leave the other application's completion and definition local.
        const position = control.positionAt(
          control.getText().lastIndexOf(' ></x-direct>') + 1
        );
        const items = await command(
          'vscode.executeCompletionItemProvider',
          control.uri,
          position
        );
        assert.deepEqual(
          items.items
            .filter(
              (item) =>
                typeof item.label === 'string' &&
                ['appearance', 'variant-name'].includes(item.label) &&
                typeof item.insertText === 'string'
            )
            .map((item) => item.label),
          ['appearance']
        );
        const [link] = await command(
          'vscode.executeDefinitionProvider',
          control.uri,
          control.positionAt(control.getText().indexOf('appearance=') + 1)
        );
        assert.equal(
          link.targetUri.fsPath,
          join(
            dirname(control.fileName),
            linked
              ? '../node_modules/@demo/base-kit/dist/base.d.ts'
              : '../library/dist/base.d.ts'
          )
        );
        assert.equal(
          findings(control).filter(
            (d) => control.getText(d.range) === 'variant'
          ).length,
          4
        );
      }
      const {diagnostics: published} = await publication(label);
      assert.equal(
        published.filter((d) => doc.getText(d.range) === 'variant').length,
        4,
        label
      );
      console.log('Verified', label);
      return published;
    };
    await query(
      'JS-only rename',
      original.replace("'appearance'", "'variant-name'"),
      'variant-name'
    );
    if (linked) {
      const shadowed = await query(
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
        shadowed.map((finding) => doc.getText(finding.range)),
        Array(4).fill('variant')
      );
      const variant = runtime.serverProject
        .current()
        ?.byTagName('x-direct')
        ?.memberConfigurations?.find(
          (config) => config.memberName === 'variant'
        );
      assert.deepEqual(
        variant?.options.find((option) => option.name === 'type')?.value,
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
          ?.sources.filter((p) => p.includes('/library/'))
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
      view.byTagName('x-direct')?.declaration.attributes?.map((a) => a.name),
      ['appearance']
    );
  }
}
