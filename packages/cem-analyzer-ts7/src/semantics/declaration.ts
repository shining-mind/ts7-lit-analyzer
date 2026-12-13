import type {Symbol} from 'typescript/async';
import type {Declaration} from 'typescript/ast';

/** Prefer declarations over implementations when a package supplies both. */
export async function selectDeclaration(
  symbol: Symbol
): Promise<Declaration | undefined> {
  let fallback: Declaration | undefined;
  const handles = symbol.valueDeclaration
    ? [symbol.valueDeclaration, ...symbol.declarations]
    : symbol.declarations;
  for (const handle of handles) {
    const declaration = await handle.resolve();
    if (declaration) {
      fallback ??= declaration;
      if (declaration.getSourceFile().isDeclarationFile) {
        return declaration;
      }
    }
  }
  return fallback;
}
