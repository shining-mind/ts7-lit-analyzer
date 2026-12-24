import {suite, test} from 'vitest';
import assert from 'node:assert/strict';
import {
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
  mkdir,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {encode} from '@jridgewell/sourcemap-codec';
import {decodeMap, mapPath, sourceOffset} from '../host/declaration-map.js';
import {NavigationFiles} from '../host/navigation-files.js';

suite('Declaration maps', () => {
  const declaration = '/kit/dist/a.d.mts';
  const map = '/kit/maps/a b.map';
  const mapping = {
    version: 3,
    file: '../dist/a.d.mts',
    sources: ['ignored.ts', 'a%20%23b.mts'],
    mappings: encode([[], [[2, 1, 1, 2], [9]]]),
  };

  test('exact UTF-16 position, external map, multiple sources and escaped local roots', () => {
    for (const suffix of ['ts', 'mts', 'cts']) {
      assert.equal(
        mapPath(
          '/kit/dist/a.d.' + suffix,
          '//# sourceMappingURL=../maps/a%20b.map\r\n'
        ),
        map
      );
    }

    assert.equal(
      mapPath(declaration, '//# sourceMappingURL=' + pathToFileURL(map).href),
      map
    );
    for (const sourceRoot of [
      '../src',
      '/kit/src',
      pathToFileURL('/kit/src').href,
    ]) {
      const locate = decodeMap(JSON.stringify({...mapping, sourceRoot}));
      assert.ok(locate);
      const target = locate(map, declaration, 1, 2, 'variant');
      assert.deepEqual(target, {
        source: '/kit/src/a #b.mts',
        line: 1,
        column: 2,
      });
      const text = 'line\r\n😀variant';
      assert.equal(
        sourceOffset(text, target.line, target.column),
        text.indexOf('variant')
      );
      assert.equal(sourceOffset(text, 0, 5), undefined);
      assert.equal(sourceOffset(text, 2, 0), undefined);
      for (const column of [1, 3, 9])
        assert.equal(locate(map, declaration, 1, column, 'variant'), undefined);
      assert.equal(
        locate(map, '/kit/dist/b.d.mts', 1, 2, 'variant'),
        undefined
      );
    }
  });

  test('never follows unsupported, ambiguous, malformed or excessive mappings', () => {
    const directive = '//# sourceMappingURL=a.map';
    assert.equal(mapPath(declaration, directive + '\n' + directive), undefined);
    assert.equal(mapPath(declaration, directive + '\nexport {}'), undefined);
    assert.equal(mapPath('/kit/a.js', directive), undefined);
    for (const location of [
      'https://remote/x',
      'data:text/plain,x',
      '//host/sh',
      'file://other/x',
      '%2F%2Fhost',
      '%ZZ',
    ]) {
      assert.throws(() =>
        mapPath(declaration, '//# sourceMappingURL=' + location)
      );
      assert.throws(() =>
        decodeMap(JSON.stringify({...mapping, sourceRoot: location}))?.(
          map,
          declaration,
          1,
          2,
          'variant'
        )
      );
    }

    for (const patch of [
      {version: 2},
      {sources: [null]},
      {sections: []},
      {names: [9]},
      ...[
        'AA',
        'A,',
        'A?',
        'g',
        'AAAA,AAAA',
        'AEAA',
        'AAAAA',
        ';'.repeat(100_000),
      ].map((mappings) => ({mappings})),
    ]) {
      assert.equal(
        decodeMap(JSON.stringify({...mapping, ...patch})),
        undefined
      );
    }
  });

  test('read budget rejects escaping links, non-files, excessive file count and bytes', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'map-budget-')));
    try {
      const dir = join(root, 'kit');
      await mkdir(dir);
      await writeFile(join(root, 'outside.ts'), 'throw new Error()');
      await symlink('../outside.ts', join(dir, 'escape.ts'));
      const files = new NavigationFiles();
      const input = (name: string) => files.input(join(dir, name), [dir]);
      for (const name of ['../outside.ts', 'escape.ts', '.'])
        assert.throws(() => input(name));
      const huge = 'a'.repeat(2 * 1024 * 1024);
      await writeFile(join(dir, 'a.map'), huge);
      await assert.rejects(files.read(input('a.map'), true));
      await writeFile(join(dir, 'b.ts'), huge + '!');
      await assert.rejects(files.read(input('b.ts')));
      const many = new NavigationFiles();
      for (let index = 0; index <= 32; index++) {
        const name = String(index);
        await writeFile(join(dir, name), index < 4 ? huge : 'x');
        const read = many.read(input(name));
        if (index < 4) assert.equal(await read, huge);
        else if (index < 32) await assert.rejects(read, /Invalid file/);
        else await assert.rejects(read, /Too many/);
      }
    } finally {
      await rm(root, {recursive: true, force: true});
    }
  });
});
