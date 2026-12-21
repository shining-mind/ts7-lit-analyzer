import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {decode} from '@jridgewell/sourcemap-codec';

export function documentedBase(base: string) {
  return base
    .replace(
      'export class Base',
      [
        '/**',
        ' * Watches files in `assets/**`.',
        ' * @fires {CustomEvent<void>} reset - Reset event.',
        ' * @fires {CustomEvent<void>} show - Show event.',
        ' * @fires {CustomEvent<void>} position-updated - Position event.',
        ' * @slot heading - Heading content.',
        ' */',
        'export class Base',
      ].join('\n')
    )
    .replace(
      "  plain = '';",
      [
        "  plain = '';",
        "  @property({type: String}) trigger = 'manual';",
        '  @property({type: Boolean}) arrow = false;',
        '  @property({type: Boolean}) modeless = false;',
      ].join('\n')
    );
}

export const bundledBindings = [
  '<x-direct tr></x-direct>',
  '<x-direct arr></x-direct>',
  '<x-direct trigger="manual" arrow ?modeless=${true} @reset=${() => {}}></x-direct>',
  '<x-direct ?></x-direct>',
  '<x-direct ?arrow=${true} ?m></x-direct>',
  '<x-direct arrow ?></x-direct>',
  '<x-direct @><span slot="he"></span></x-direct>',
].join('\n');

/** Verify untouched compiler output so this exercises block verification. */
export async function assertBlockMap(pkg: string) {
  const declaration = join(pkg, 'dist/base.d.ts');
  const data = JSON.parse(await readFile(declaration + '.map', 'utf8'));
  const mappings = decode(data.mappings);
  function comment(text: string) {
    const lines = text.split(/\r?\n/);
    const line = lines.findIndex(
      (value) => value.includes('@fires') && value.includes('reset')
    );
    assert.ok(line > 0);
    const start = lines.findIndex((value) => value.includes('/**'));
    const end = lines.findIndex((value) => value.includes('*/'));
    return {
      line,
      name: lines[line]!.indexOf('reset'),
      start,
      opening: lines[start]!.indexOf('/**'),
      end,
      closing: lines[end]!.indexOf('*/') + 2,
    };
  }
  const generated = comment(await readFile(declaration, 'utf8'));
  const source = comment(await readFile(join(pkg, 'src/base.ts'), 'utf8'));
  const at = (line: number, column: number) =>
    mappings[line]?.find((segment) => segment[0] === column);
  assert.equal(at(generated.line, generated.name), undefined);
  assert.deepEqual(at(generated.start, generated.opening), [
    generated.opening,
    0,
    source.start,
    source.opening,
  ]);
  assert.deepEqual(at(generated.end, generated.closing), [
    generated.closing,
    0,
    source.end,
    source.closing,
  ]);
}
