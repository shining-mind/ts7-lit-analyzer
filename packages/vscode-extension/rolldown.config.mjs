import {grammars} from './syntaxes/grammars.mjs';
import {readdirSync, readFileSync} from 'node:fs';
import {isBuiltin} from 'node:module';
import {join} from 'node:path';

function notices(modules) {
  const sources = new Map([
    ['rolldown', join(import.meta.dirname, 'node_modules/rolldown')],
  ]);
  for (const id of Object.keys(modules)) {
    const [root, name] =
      id
        .replaceAll('\\', '/')
        .match(/^.*\/node_modules\/((?:@[^/]+\/)?[^/]+)/) ?? [];
    if (!root) continue;
    sources.set(name, root);
    if (name === 'typescript')
      sources.set('vscode-jsonrpc', join(root, 'vendor/vscode-jsonrpc'));
  }

  const data = readFileSync(
    join(import.meta.dirname, '../analyzer-core/dist/template/html-data.js'),
    'utf8'
  );
  const license = data.match(/\/\*! @vscode\/web-custom-data[^]*?\*\//)?.[0];
  if (!license) {
    throw new Error('Missing HTML data license');
  }
  return (
    license +
    '\n\n' +
    [...sources]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, dir]) => {
        const read = (file) => readFileSync(join(dir, file), 'utf8');
        const {version} = JSON.parse(read('package.json'));
        const files = readdirSync(dir);
        const license = files.find((file) =>
          /^license(?:\.(?:md|txt))?$/i.test(file)
        );
        // The published l10n tarball omits its upstream MIT license.
        const fallback =
          name === '@vscode/l10n' && version === '0.0.18'
            ? readFileSync(
                join(
                  import.meta.dirname,
                  'licenses/vscode-l10n-0.0.18.LICENSE'
                ),
                'utf8'
              )
            : undefined;
        if (!license && !fallback)
          throw new Error('Missing license for ' + name);
        const thirdParty = files.filter((file) =>
          /^(?:notice|thirdpartynotices)\.txt$/i.test(file)
        );
        if (name === 'vscode-css-languageservice') {
          const beautifier = read('lib/esm/beautify/beautify-css.js');
          const beautifierLicense = beautifier.match(
            /The MIT License \(MIT\)[^]*?SOFTWARE\./
          )?.[0];
          if (!beautifierLicense)
            throw new Error('Missing CSS beautifier license');
          return [
            name + '@' + version,
            read(license),
            'CSS documentation includes content from MDN Web Docs contributors (https://developer.mozilla.org/docs/Web), licensed under CC BY-SA 2.5 (https://creativecommons.org/licenses/by-sa/2.5/).',
            'Bundled js-beautify',
            beautifierLicense,
          ].join('\n');
        }
        return [
          name + '@' + version,
          license ? read(license) : fallback,
          ...thirdParty.map(read),
        ].join('\n');
      })
      .join('\n\n')
  );
}

export default {
  input: 'src/index.ts',
  platform: 'node',
  // jsonc-parser's UMD entry hides require() behind a factory parameter.
  // Prefer the package's static module graph in our self-contained bundle.
  resolve: {mainFields: ['module', 'main']},
  external: (id) => id === 'vscode' || isBuiltin(id),
  output: {
    dir: 'dist',
    entryFileNames: 'index.js',
    format: 'esm',
    codeSplitting: false,
    sourcemap: true,
    cleanDir: true,
  },
  plugins: [
    {
      name: 'extension-licenses',
      generateBundle(_, bundle) {
        for (const host of ['ts', 'tsx', 'js', 'js.jsx']) {
          for (const grammar of grammars(host)) {
            this.emitFile({
              type: 'asset',
              fileName: grammar.scopeName + '.json',
              source: JSON.stringify(grammar),
            });
          }
        }

        const entry = bundle['index.js'];
        if (!entry || entry.type !== 'chunk')
          this.error('Missing extension entry');
        // Inlined dynamic imports of offline data point back to this same chunk.
        for (const id of [
          ...entry.imports,
          ...entry.dynamicImports.filter((name) => name !== entry.fileName),
        ]) {
          if (id !== 'vscode' && !isBuiltin(id))
            this.error('Unexpected external module: ' + id);
        }
        this.emitFile({
          type: 'asset',
          fileName: 'THIRD_PARTY_NOTICES.txt',
          source: notices(entry.modules),
        });
      },
    },
  ],
};
