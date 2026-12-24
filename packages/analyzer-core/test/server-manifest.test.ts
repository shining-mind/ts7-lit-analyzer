import assert from 'node:assert/strict';
import {API, Program} from 'typescript/async';
import {test, vi} from 'vitest';
import {
  connectToServer,
  type ServerProject,
} from '@ts7-lit-analyzer/analyzer-core/server';
import {createTestProject} from '../../../tests/project-builder.js';

for (const change of ['import', 'conditions', 'package exports', 'manifest']) {
  test(
    'refreshes manifest completion and hover after changing ' + change,
    async (t) => {
      const {root, write} = createTestProject(t.onTestFinished);
      const library = 'node_modules/doc-kit/';
      const config = {
        compilerOptions: {
          module: 'esnext',
          moduleResolution: 'bundler',
          plugins: [{name: 'ts7-lit-analyzer', htmlTemplateTags: ['html']}],
          customConditions: [] as string[],
          types: [],
        },
        // Both targets stay in the program even when the import switches.
        files: ['app.ts', library + 'first.d.ts', library + 'next.d.ts'],
      };
      const pkg = {
        name: 'doc-kit',
        version: '1.0.0',
        customElements: './custom-elements.json',
        exports: {
          '.': {alternate: './next.js', default: './first.js'},
          './next': './next.js',
        },
      };
      const manifest = {
        schemaVersion: '1.0.0',
        modules: ['first', 'next'].map((name) => ({
          kind: 'javascript-module',
          path: name + '.js',
          declarations: [
            {
              kind: 'class',
              name: 'Card',
              tagName: 'x-' + name,
              events: [{name: 'opened', description: name}],
            },
          ],
        })),
      };
      for (const name of ['first', 'next']) {
        write(
          library + name + '.d.ts',
          `export declare class Card extends HTMLElement {}
        declare global { interface HTMLElementTagNameMap { 'x-${name}': Card } }`
        );
      }

      const configFile = write('tsconfig.json', JSON.stringify(config));
      const packageFile = write(library + 'package.json', JSON.stringify(pkg));
      const manifestFile = write(
        library + 'custom-elements.json',
        JSON.stringify(manifest)
      );
      const initial =
        "import 'doc-kit'; export const value = false; html`<x-first @opened></x-first><x-next @opened></x-next>`;";
      const file = write('app.ts', initial);
      const api = new API<true>({cwd: root, runExternalCode: false});
      vi.spyOn(api, 'getCurrentLanguageServerSnapshot').mockImplementation(() =>
        api.createSnapshot({
          openProjects: [configFile],
          openFiles: [file],
          ensurePrograms: true,
        })
      );
      vi.spyOn(API, 'fromLSPConnection').mockResolvedValue(api);
      const connection = await connectToServer('test-pipe');
      t.onTestFinished(() => connection.dispose());
      const owner = await connection.defaultProject(file);
      assert.ok(owner);

      let observed = Promise.withResolvers<void>();
      const preloadManifests = {
        files: new Map([[file, root]]),
        observe() {
          observed.resolve();
          return true;
        },
        ready() {},
      };
      const open = () =>
        connection.openProject(owner, [file], undefined, {preloadManifests});
      async function read(project: ServerProject, text: string) {
        await observed.promise;
        const results = [];
        for (const match of text.matchAll(/@opened/g)) {
          const offset = match.index + 2;
          const items = await project.templates.complete(file, offset);
          const hover = await project.templates.hover(file, offset);
          results.push({
            events: items
              .filter(({label}) => label === 'opened')
              .map(({documentation}) => documentation),
            hover: hover?.documentation,
          });
        }
        return results;
      }

      const resolutions = vi.spyOn(Program.prototype, 'getResolvedModule');
      const project = await open();
      const missing = {events: [], hover: undefined};
      const original = [{events: ['first'], hover: 'first'}, missing];
      assert.deepEqual(await read(project, initial), original);
      assert.ok(resolutions.mock.calls.some(([, name]) => name === 'doc-kit'));

      async function refresh(
        previousText: string,
        text: string,
        changed?: string
      ) {
        if (previousText !== text) write('app.ts', text);
        observed = Promise.withResolvers<void>();
        resolutions.mockClear();
        await connection.refreshProject(project, [file], undefined, {
          preloadManifests,
          expected: new Map([[file, text]]),
          documentEdit: {
            fileName: file,
            previousText,
            baseSnapshotId: project.current()!.snapshotId,
          },
          isCurrent: () => true,
          ...(changed && {resolutionChanges: new Set([changed])}),
        });
        return read(project, text);
      }

      const warm = initial.replace('false', '1');
      assert.deepEqual(await refresh(initial, warm), original);
      assert.equal(project.inputs()?.observedTransition?.impact, 'shared');
      assert.deepEqual(resolutions.mock.calls, []);

      let text = warm;
      let changed: string | undefined;
      if (change === 'import') {
        text = warm.replace('doc-kit', 'doc-kit/next');
      } else if (change === 'conditions') {
        config.compilerOptions.customConditions.push('alternate');
        write('tsconfig.json', JSON.stringify(config));
      } else if (change === 'package exports') {
        pkg.exports['.'].default = './next.js';
        write(library + 'package.json', JSON.stringify(pkg));
        changed = packageFile;
      } else if (change === 'manifest') {
        manifest.modules[0].declarations[0].events[0].description = 'next';
        write(library + 'custom-elements.json', JSON.stringify(manifest));
        changed = manifestFile;
      }

      const updated = await refresh(warm, text, changed);
      const next = {events: ['next'], hover: 'next'};
      assert.deepEqual(
        updated,
        change === 'manifest' ? [next, missing] : [missing, next]
      );
      observed = Promise.withResolvers<void>();
      const fresh = await open();
      assert.deepEqual(updated, await read(fresh, text));
    }
  );
}
