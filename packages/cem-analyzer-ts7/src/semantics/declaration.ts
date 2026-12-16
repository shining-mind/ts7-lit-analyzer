import type {NodeHandle, Symbol} from 'typescript/async';
import type {Declaration, PathKey} from 'typescript/ast';

type Resolve = (
  handle: NodeHandle<Declaration>
) => Promise<Declaration | undefined>;

/** One collector in one program. TS7 caches decoded source files but does
 * not share an outstanding source transfer between declaration handles. */
export function createDeclarationSelector() {
  const loading = new Map<PathKey, Promise<Declaration | undefined>>();

  const resolve: Resolve = async (handle) => {
    const pending = loading.get(handle.path);
    if (pending) {
      // Only the source file is shared. Each handle needs its own node.
      await pending;
      return handle.resolve();
    }

    const read = handle.resolve();
    loading.set(handle.path, read);
    try {
      return await read;
    } finally {
      loading.delete(handle.path);
    }
  };

  return (symbol: Symbol) => select(symbol, resolve);
}

/** Prefer declarations over implementations when a package supplies both. */
export function selectDeclaration(
  symbol: Symbol
): Promise<Declaration | undefined> {
  return select(symbol, (handle) => handle.resolve());
}

async function select(
  symbol: Symbol,
  resolve: Resolve
): Promise<Declaration | undefined> {
  let fallback: Declaration | undefined;
  const handles = symbol.valueDeclaration
    ? [symbol.valueDeclaration, ...symbol.declarations]
    : symbol.declarations;
  for (const handle of handles) {
    const declaration = await resolve(handle);
    if (declaration) {
      fallback ??= declaration;
      if (declaration.getSourceFile().isDeclarationFile) {
        return declaration;
      }
    }
  }
  return fallback;
}
