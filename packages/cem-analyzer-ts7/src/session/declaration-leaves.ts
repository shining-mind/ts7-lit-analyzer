import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs';
import {SyntaxKind as Kind} from 'typescript/ast';
import {createScanner} from 'typescript/ast/scanner';

/**
 * Only accept a single ambient namespace with a local export assignment.
 * The scanner skips ordinary comments and strings. Stop before any syntax
 * requiring parser-directed rescanning or another source for interpretation.
 */
export function isDeclarationLeaf(text: string): boolean {
  if (
    !text.includes('declare namespace ') ||
    /\\u|@(?:tag|custom|element|attr|prop|fires|event|slot|css)|HTMLElementTagNameMap|observedAttributes|customElements|\bHTMLElement\b/i.test(
      text
    )
  )
    return false;
  const scanner = createScanner(true, undefined, text);
  if (
    scanner.scan() !== Kind.DeclareKeyword ||
    scanner.scan() !== Kind.NamespaceKeyword ||
    scanner.scan() !== Kind.Identifier
  )
    return false;
  const name = scanner.getTokenValue();
  if (scanner.scan() !== Kind.OpenBraceToken) return false;
  let braces = 1;
  const classes = new Map<number, Set<string>>();
  let previous: Kind = Kind.OpenBraceToken;
  while (braces) {
    const before: Kind = previous;
    const token = scanner.scan();
    previous = token;
    if (
      scanner.isUnterminated() ||
      scanner.hasUnicodeEscape() ||
      scanner.hasExtendedUnicodeEscape()
    )
      return false;
    switch (token) {
      case Kind.Unknown:
      case Kind.EndOfFile:
      case Kind.ImportKeyword:
      case Kind.ExportKeyword:
      case Kind.AtToken:
      case Kind.SlashToken:
      case Kind.SlashEqualsToken:
      case Kind.NoSubstitutionTemplateLiteral:
      case Kind.TemplateHead:
      case Kind.GlobalKeyword:
        return false;
      case Kind.Identifier:
        if (scanner.getTokenValue() === 'define') return false;
        break;
      case Kind.RequireKeyword:
        if (scanner.scan() !== Kind.QuestionToken) return false;
        break;
      case Kind.OpenBraceToken:
        braces++;
        break;
      case Kind.CloseBraceToken:
        classes.delete(braces);
        braces--;
        break;
      case Kind.ClassKeyword: {
        const next = scanner.scan();
        if (next === Kind.ColonToken) break;
        if (
          next !== Kind.Identifier ||
          (before !== Kind.OpenBraceToken &&
            before !== Kind.CloseBraceToken &&
            before !== Kind.SemicolonToken &&
            before !== Kind.AbstractKeyword)
        )
          return false;
        const id = scanner.getTokenValue();
        let clause = scanner.lookAhead(() => scanner.scan());
        if (clause === Kind.LessThanToken) {
          scanner.scan();
          if (scanner.scan() !== Kind.Identifier) return false;
          let next = scanner.scan();
          if (next === Kind.EqualsToken) {
            if (scanner.scan() !== Kind.StringKeyword) return false;
            next = scanner.scan();
          }
          if (next !== Kind.GreaterThanToken) return false;
          clause = scanner.lookAhead(() => scanner.scan());
        }
        if (clause === Kind.ExtendsKeyword) {
          scanner.scan();
          if (
            scanner.scan() !== Kind.Identifier ||
            !classes.get(braces)?.has(scanner.getTokenValue()) ||
            scanner.lookAhead(() => scanner.scan()) !== Kind.OpenBraceToken
          )
            return false;
        } else if (
          clause !== Kind.OpenBraceToken &&
          clause !== Kind.ImplementsKeyword
        )
          return false;
        const names = classes.get(braces) ?? new Set<string>();
        names.add(id);
        classes.set(braces, names);
        break;
      }
    }
  }
  return (
    scanner.scan() === Kind.ExportKeyword &&
    scanner.scan() === Kind.EqualsToken &&
    scanner.scan() === Kind.Identifier &&
    scanner.getTokenValue() === name &&
    scanner.scan() === Kind.SemicolonToken &&
    scanner.scan() === Kind.EndOfFile &&
    !scanner.isUnterminated()
  );
}

/** Candidates come from the configured project. Only TS7 input text is screened. */
export function declarationLeaves(names: readonly string[]) {
  const leaves = new Map<string, string>();
  let remaining = 4 * 1024 * 1024;
  for (const name of names.slice(0, 2048)) {
    if (remaining < 128 * 1024) break;
    try {
      const stat = statSync(name);
      if (
        !stat.isFile() ||
        stat.size < 128 * 1024 ||
        stat.size > remaining ||
        realpathSync.native(name) !== name
      )
        continue;
      const fd = openSync(
        name,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
      );
      const bytes = Buffer.alloc(stat.size);
      try {
        const opened = fstatSync(fd);
        if (
          !opened.isFile() ||
          opened.ino !== stat.ino ||
          opened.dev !== stat.dev ||
          opened.size !== stat.size
        )
          continue;
        remaining -= stat.size;
        if (
          readSync(fd, bytes) !== stat.size ||
          !bytes.includes('declare namespace ')
        )
          continue;
      } finally {
        closeSync(fd);
      }
      const text = new TextDecoder('utf-8', {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes);
      if (isDeclarationLeaf(text)) leaves.set(name, text);
    } catch {
      // The ordinary TS7 filesystem handles missing or unsupported inputs.
    }
  }
  return leaves;
}
