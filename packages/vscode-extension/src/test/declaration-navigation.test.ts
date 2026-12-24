import {afterEach, beforeEach, suite, test} from 'vitest';
import assert from 'node:assert/strict';
import {mkdtemp, realpath, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {encode, type SourceMapSegment} from '@jridgewell/sourcemap-codec';
import {Range, Uri, type TextDocument} from 'vscode';
import {definitionLinks} from '../host/declaration-navigation.js';
import {NavigationFiles} from '../host/navigation-files.js';
import {candidate, view} from './server-project.js';

suite('Navigation delivery', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await realpath(
      await mkdtemp(join(tmpdir(), 'declaration-navigation-'))
    );
    await writeFile(join(dir, 'package.json'), '{}');
  });
  afterEach(async () => rm(dir, {recursive: true, force: true}));

  async function fixture() {
    const file = join(dir, 'a.d.ts');
    const source = join(dir, 'a.ts');
    const map = join(dir, 'a.map');
    const name = 'reset';
    const comment = '@fires reset - description';
    const original = '/** ' + comment + ' */\r\nexport class A {}';
    const declaration = original + '\n//# sourceMappingURL=a.map';
    const selection = original.indexOf(name);
    const mapping = JSON.stringify({
      version: 3,
      sources: ['a.ts'],
      mappings: encode([[[selection, 0, 0, selection]], [[0]]]),
    });
    await writeFile(source, original);
    await writeFile(map, mapping);
    await writeFile(file, declaration);
    const texts = new Map([[file, declaration]]);
    const project = candidate(texts);
    const range = {start: 4, end: 4 + comment.length};
    const identifierRange = {start: selection, end: selection + name.length};
    const target = {
      kind: 'jsdoc' as const,
      tagName: 'fires',
      name,
      commentRange: {start: 0, end: original.indexOf('*/') + 2},
      fileName: file,
      range,
      identifierRange,
    };
    const origin = new Range(7, 3, 7, 8);
    const documents: TextDocument[] = [];
    const controller = new AbortController();
    let verified = 0;
    project.verifyLocations = async (_file, text, locations) => {
      verified++;
      return locations.map(({originalOffset}) =>
        text.startsWith(name, originalOffset)
          ? {range, identifierRange}
          : undefined
      );
    };
    const prepare = (
      additionalTargets: (typeof target)[] = [],
      files = new NavigationFiles(() => documents)
    ) =>
      definitionLinks(
        project,
        {target, originRange: {start: 3, end: 8}, additionalTargets},
        origin,
        controller.signal,
        files
      );
    const destination = async () =>
      (await prepare())?.()?.[0]?.targetUri.fsPath;
    return {
      project,
      file,
      source,
      map,
      documents,
      controller,
      texts,
      mapping,
      declaration,
      original,
      target,
      origin,
      prepare,
      destination,
      verified: () => verified,
    };
  }

  test('only an absent name segment can use both exact comment boundaries', async () => {
    const f = await fixture();
    const start = f.target.identifierRange.start;
    const end = f.original.indexOf('*/') + 2;
    const opening: SourceMapSegment = [0, 0, 0, 0];
    const closing: SourceMapSegment = [end, 0, 0, end];
    const seen: number[] = [];
    f.project.verifyLocations = async (_file, _text, locations) =>
      locations.map(({originalOffset, documentation}) => {
        seen.push(originalOffset);
        if (!documentation) return;
        assert.deepEqual(documentation, {
          generated: {start: 0, end},
          originalEnd: end,
        });
        return f.target;
      });

    async function check(segments: SourceMapSegment[], valid = false) {
      await writeFile(
        f.map,
        JSON.stringify({
          version: 3,
          sources: ['a.ts', 'other.ts'],
          names: ['wrong'],
          mappings: encode([segments]),
        })
      );
      assert.equal(await f.destination(), valid ? f.source : f.file);
    }

    await check([opening, closing], true);
    await check([opening]);
    await check([closing]);
    await check([opening, [end]]);
    await check([opening, [end, 0, 0, end + 1]]);
    await check([opening, [end, 1, 0, end]]);
    await check([opening, [start], closing]);
    await check([opening, [start, 0, 0, start, 0], closing]);
    await check([opening, [start, 0, 0, end], closing]);
    await check([opening, [start, 0, 0, start + 1], closing]);
    assert.deepEqual(seen, [0, start + 1]);
  });

  test('preserves ordered partial links, deduplicates final selections and shares syntax work', async () => {
    const f = await fixture();
    const direct = join(dir, 'dispatch.ts');
    const other = join(dir, 'b.d.ts');
    const duplicate = join(dir, 'c.d.ts');
    f.texts.set(direct, f.original);
    f.texts.set(other, f.declaration.replace('a.map', 'absent.map'));
    f.texts.set(duplicate, f.declaration);
    for (const file of [other, duplicate])
      await writeFile(file, f.texts.get(file)!);
    const files = new NavigationFiles();
    let reads = 0;
    const read = files.read.bind(files);
    files.read = (input, map) => {
      reads++;
      return read(input, map);
    };
    const finish = await f.prepare(
      [other, duplicate, direct].map((fileName) => ({...f.target, fileName})),
      files
    );
    const links = finish?.();
    assert.deepEqual(
      links?.map((link) => link.targetUri.fsPath),
      [f.source, other, direct]
    );
    assert.equal(f.verified(), 1);
    assert.equal(reads, 2);
    for (const link of links!) {
      assert.deepEqual(link.originSelectionRange, f.origin);
      assert.deepEqual(
        link.targetRange,
        new Range(0, 4, 0, f.target.range.end)
      );
      assert.deepEqual(link.targetSelectionRange, new Range(0, 11, 0, 16));
    }
  });

  test('warm links validate current files and recover from misses and redirected symlinks', async () => {
    const f = await fixture();
    assert.equal(await f.destination(), f.source);
    assert.equal(await f.destination(), f.source);
    assert.equal(f.verified(), 1);
    await rm(f.map);
    assert.equal(await f.destination(), f.file);
    await writeFile(f.map, 'broken');
    assert.equal(await f.destination(), f.file);
    await writeFile(f.map, f.mapping);
    assert.equal(await f.destination(), f.source);
    await rm(f.source);
    assert.equal(await f.destination(), f.file);
    await writeFile(f.source, '\n' + f.original);
    assert.equal(await f.destination(), f.file);
    await writeFile(f.source, f.original);
    assert.equal(await f.destination(), f.source);
    const redirected = join(dir, 'other.ts');
    await writeFile(redirected, f.original);
    await writeFile(f.map, f.mapping.replace('a.ts', 'other.ts'));
    assert.equal(await f.destination(), redirected);
    await rm(redirected);
    await symlink(f.source, redirected);
    assert.equal(await f.destination(), f.source);
    await rm(redirected);
    await writeFile(redirected, '\n' + f.original);
    assert.equal(await f.destination(), f.file);
  });

  test('prefers live text even after close and reopen at the same version, excluding history', async () => {
    const f = await fixture();
    function buffer(text: string, scheme = 'file', file = f.source) {
      return {
        uri: Uri.file(file).with({scheme}),
        version: 1,
        lineCount: 1,
        lineAt: () => ({range: new Range(0, 0, 0, text.length)}),
        offsetAt: () => text.length,
        getText: () => text,
      } as unknown as TextDocument;
    }
    const pending = await f.prepare();
    f.documents.push(buffer('changed'));
    assert.equal(pending?.()?.[0]?.targetUri.fsPath, f.file);
    f.documents.pop();
    f.documents.push(buffer('moved', 'git'));
    assert.equal(await f.destination(), f.source);
    f.documents.push(buffer('\n' + f.original));
    assert.equal(await f.destination(), f.file);
    f.documents[1] = buffer(f.original);
    assert.equal(await f.destination(), f.source);
    f.documents[1] = buffer('\n' + f.original);
    assert.equal(await f.destination(), f.file);
    f.documents[1] = buffer('{}', 'file', f.map);
    assert.equal(await f.destination(), f.file);
    f.documents.pop();
    assert.equal(await f.destination(), f.source);
  });

  test('late source and map replacements retain only current evidence', async () => {
    const f = await fixture();
    const finish = await f.prepare();
    await writeFile(f.source, '\n' + f.original);
    assert.equal(finish?.()?.[0]?.targetUri.fsPath, f.file);
    await writeFile(f.source, f.original);
    const second = await f.prepare();
    await rm(f.map);
    assert.equal(second?.()?.[0]?.targetUri.fsPath, f.file);
    await writeFile(f.map, f.mapping);
    const third = await f.prepare();
    await writeFile(f.file, 'changed');
    assert.equal(third?.(), undefined);
  });

  test('cancellation while reading and replacement while verifying cannot publish stale links', async () => {
    const f = await fixture();
    const files = new NavigationFiles();
    const read = files.read.bind(files);
    files.read = async (input, map) => {
      const result = await read(input, map);
      f.controller.abort();
      return result;
    };
    await assert.rejects(f.prepare([], files), {name: 'AbortError'});
    assert.equal(f.verified(), 0);
    const fresh = await fixture();
    const original = fresh.project.verifyLocations;
    const replacement = view(2);
    fresh.project.verifyLocations = async (...args) => {
      const spans = await original(...args);
      fresh.project.current = () => replacement;
      return spans;
    };
    assert.equal(await fresh.destination(), undefined);
    fresh.project.verifyLocations = original;
    assert.equal(await fresh.destination(), fresh.source);
    assert.equal(fresh.verified(), 2);
    const late = await fresh.prepare();
    fresh.project.current = () => undefined;
    assert.equal(late?.(), undefined);
    assert.equal(await (await fixture()).destination(), f.source);
  });
});
