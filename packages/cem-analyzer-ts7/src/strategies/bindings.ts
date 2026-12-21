import type {Symbol} from 'typescript/async';

/** Witnesses of imported framework symbols. Persist only declaration keys,
 * never checker symbol ids or syntax objects belonging to a retired lease. */
export class FrameworkBindings {
  private readonly byImporter = new Map<string, Set<string>>();
  private readonly providers = new Map<string, number>();
  private readonly targets = new Map<string, string>();

  excluding(files: ReadonlySet<string>) {
    const next = new FrameworkBindings();
    for (const [key, count] of this.providers) {
      next.providers.set(key, count);
      next.targets.set(key, this.targets.get(key)!);
    }
    for (const [file, keys] of this.byImporter) {
      if (!files.has(file)) {
        next.byImporter.set(file, keys);
        continue;
      }
      for (const key of keys) {
        const remaining = next.providers.get(key)! - 1;
        if (remaining) next.providers.set(key, remaining);
        else {
          next.providers.delete(key);
          next.targets.delete(key);
        }
      }
    }
    return next;
  }

  provide(file: string, kind: string, symbol: Symbol) {
    const declaration = symbol.declarations[0];
    if (!declaration) return;
    const key = identity(symbol, kind);
    const keys = this.byImporter.get(file) ?? new Set<string>();
    if (keys.has(key)) return;
    keys.add(key);
    this.byImporter.set(file, keys);
    this.targets.set(key, declaration.path);
    this.providers.set(key, (this.providers.get(key) ?? 0) + 1);
  }

  matches(kind: string, symbol: Symbol) {
    return (
      symbol.declarations.length > 0 &&
      this.providers.has(identity(symbol, kind))
    );
  }

  changed(previous: FrameworkBindings) {
    const files = new Set<string>();
    for (const [key, file] of previous.targets) {
      if (!this.targets.has(key)) files.add(file);
    }
    for (const [key, file] of this.targets) {
      if (!previous.targets.has(key)) files.add(file);
    }
    return files;
  }
}

function identity(symbol: Symbol, kind: string) {
  return JSON.stringify([
    kind,
    symbol.name,
    symbol.declarations.map((handle) => [
      handle.path,
      handle.kind,
      handle.index,
    ]),
  ]);
}
