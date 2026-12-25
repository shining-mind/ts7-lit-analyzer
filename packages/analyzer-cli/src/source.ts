import {readFile} from 'node:fs/promises';
import type {SourceRange} from '@ts7-lit-analyzer/analyzer-core';

export interface Location {
  start: string;
  end: string;
  excerpt(mark: (marker: string) => string): string;
}

export async function readSource(file: string) {
  // The TS7 host removes the BOM before computing UTF-16 offsets.
  const text = (await readFile(file, 'utf8')).replace(/^\uFEFF/, '');
  const starts = [0];
  for (const match of text.matchAll(/\r\n|[\n\r\u2028\u2029]/g)) {
    starts.push(match.index + match[0].length);
  }

  function position(offset: number) {
    let low = 0;
    let high = starts.length;
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      if (starts[middle]! <= offset) {
        low = middle;
      } else {
        high = middle;
      }
    }
    return {line: low + 1, column: offset - starts[low]! + 1};
  }

  return (range: SourceRange): Location => {
    if (range.start < 0 || range.end < range.start || range.end > text.length) {
      throw new Error(`Invalid source range in ${file}`);
    }

    const start = position(range.start);
    const end = position(range.end);
    return {
      start: `${start.line}:${start.column}`,
      end: `${end.line}:${end.column}`,
      excerpt(mark) {
        let contentStart = starts[start.line - 1]!;
        while (
          contentStart < range.start &&
          (text[contentStart] === ' ' || text[contentStart] === '\t')
        ) {
          contentStart++;
        }

        const lineEnd = starts[start.line] ?? text.length;
        const left = Math.max(contentStart, range.start - 100);
        const right = Math.min(lineEnd, range.end + 100);
        const line = text
          .slice(left, right)
          .replace(/[\r\n\u2028\u2029]+$/, '');
        const from = range.start - left;
        const to = Math.min(range.end - left, line.length);
        const before = line.slice(0, from);
        const selected = line.slice(from, to);

        // Terminal columns can differ from UTF-16 offsets for wide or combining characters.
        if (
          /[^\t -~]/.test(before + selected) ||
          left !== contentStart ||
          right !== lineEnd
        ) {
          const prefix = left > contentStart ? '…' : '';
          const suffix = right < lineEnd ? '…' : '';
          return `\t${prefix}${before}${mark('⟦')}${selected}${mark('⟧')}${line.slice(to)}${suffix}`;
        }
        const indent = before.replace(/[^\t]/g, ' ');
        const carets = '^'.repeat(Math.max(1, selected.length));
        return `\t${line}\n\t${indent}${mark(carets)}`;
      },
    };
  };
}
