import {basename, dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {decode, encode} from '@jridgewell/sourcemap-codec';

function local(directory: string, path: string): string {
  const url = path.startsWith('file:') ? new URL(path) : undefined;
  if (url?.host) throw new Error('Remote map path');
  const file = url ? fileURLToPath(url) : decodeURIComponent(path);
  const absoluteDrive =
    process.platform === 'win32' && /^[a-z]:[/\\]/i.test(file);
  if (
    !file ||
    (!absoluteDrive && /^[a-z][\w+.-]*:/i.test(file)) ||
    /^[/\\]{2}/.test(file) ||
    /[\0\r\n]/.test(file) ||
    /[?#]/.test(path) ||
    (!absoluteDrive && file.includes('\\')) ||
    /%2f|%5c/i.test(path)
  ) {
    throw new Error('Unsupported map path');
  }
  return resolve(directory, file);
}

export function mapPath(declaration: string, text: string) {
  if (!/\.d\.[cm]?ts$/i.test(declaration)) return;
  const directives = text.matchAll(
    /^[ \t]*\/\/[#@][ \t]*sourceMappingURL=(\S+)[ \t]*\r?$/gm
  );
  const first = directives.next().value;
  if (
    !first ||
    !directives.next().done ||
    text.slice(first.index + first[0].length).trim()
  )
    return;
  return local(dirname(declaration), first[1]!);
}

function strings(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}

export function decodeMap(text: string) {
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || 'sections' in parsed) return;
  const {
    version,
    file,
    sourceRoot = '',
    sources,
    mappings,
    names = [],
  } = parsed as Record<string, unknown>;
  if (
    version !== 3 ||
    (file !== undefined && typeof file !== 'string') ||
    typeof sourceRoot !== 'string' ||
    !strings(sources) ||
    !strings(names) ||
    typeof mappings !== 'string' ||
    /[^a-zA-Z0-9+/,;]/.test(mappings) ||
    // At most five signed 32-bit VLQ fields of seven digits each.
    /[^,;]{36}/.test(mappings) ||
    /(?:^|[,;]),|,(?:$|;)/.test(mappings)
  )
    return;

  // Bound allocation before decoding, including empty generated lines.
  let parts = 1;
  for (const char of mappings) {
    if ((char === ',' || char === ';') && ++parts > 100_000) return;
  }
  const lines = decode(mappings);
  // Reject truncated VLQ fields, overflow and reordered segments.
  if (encode(lines) !== mappings) return;
  for (const line of lines) {
    let previous = -1;
    for (const segment of line) {
      if (
        segment[0] <= previous ||
        segment.some((n) => n < 0) ||
        (segment.length > 1 && segment[1]! >= sources.length) ||
        (segment.length === 5 && segment[4] >= names.length)
      )
        return;
      previous = segment[0];
    }
  }

  const locate = (
    map: string,
    declaration: string,
    line: number,
    column: number,
    name: string
  ) => {
    const directory = dirname(map);
    if (
      file !== undefined &&
      file !== basename(declaration) &&
      local(directory, file) !== declaration
    )
      return;
    const segment = lines[line]?.find((s) => s[0] === column);
    if (
      !segment ||
      segment.length === 1 ||
      (segment.length === 5 && names[segment[4]] !== name)
    )
      return;
    const root = sourceRoot ? local(directory, sourceRoot) : directory;
    const source = local(root, sources[segment[1]]!);
    if (!/\.[cm]?[jt]sx?$/i.test(source) || /\.d\.[cm]?ts$/i.test(source))
      return;
    return {source, line: segment[2], column: segment[3]};
  };
  return Object.assign(locate, {
    hasSegment: (line: number, column: number) =>
      lines[line]?.some((segment) => segment[0] === column) ?? false,
  });
}

export function sourceOffset(
  text: string,
  line: number,
  column: number,
  exclusiveEnd = false
) {
  let start = 0;
  let current = 0;
  for (const match of text.matchAll(/\r\n|[\n\r]/g)) {
    if (current === line)
      return start + column < match.index + Number(exclusiveEnd)
        ? start + column
        : undefined;
    start = match.index + match[0].length;
    current++;
  }
  return current === line && start + column < text.length + Number(exclusiveEnd)
    ? start + column
    : undefined;
}
