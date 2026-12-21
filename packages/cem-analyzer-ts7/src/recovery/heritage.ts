import {SymbolFlags} from 'typescript/async';
import {
  isCallExpression,
  isIdentifier,
  isVariableDeclaration,
  SyntaxKind,
} from 'typescript/ast';
import {mapInBatches} from '../batches.js';
import {
  classFromSymbol,
  declarationEvidence,
  strategyNodes,
  type FrameworkStrategyContext,
} from '../strategies/abstract.js';
import {bundledClass} from './bundled-class.js';

interface Parent {
  symbol: number;
  target?: string;
}

/** Resolve each extends expression once in the closed JS program. Only a
 * mixin verified against the installed declarations may forward its input.
 * An unresolved import still has its local symbol for framework matching. */
export async function installedHeritage(context: FrameworkStrategyContext) {
  const {checker, verifiedBases} = context;
  const classes = strategyNodes(context).flatMap(({classes}) => classes);
  const links = new Map<string, Parent>();
  await mapInBatches(classes, 128, async (owner) => {
    const clause = owner.heritageClauses?.find(
      (c) => c.token === SyntaxKind.ExtendsKeyword
    )?.types[0];
    let base = clause && 'expression' in clause ? clause.expression : undefined;
    if (!base) return;
    const id = declarationEvidence(owner, true).id;
    if (isCallExpression(base)) {
      const input = base.arguments[0];
      if (
        !input ||
        !isIdentifier(input) ||
        verifiedBases?.get(id) !== input.text
      )
        return;
      base = input;
    }
    if (!isIdentifier(base)) return;
    const symbol = await checker.getSymbolAtLocation(base);
    if (!symbol) return;
    const target =
      (symbol.flags & SymbolFlags.Alias) !== 0
        ? await checker.getAliasedSymbol(symbol)
        : symbol;
    const value =
      target?.declarations.length === 1
        ? await target.valueDeclaration?.resolve()
        : undefined;
    const parent =
      value && isVariableDeclaration(value)
        ? bundledClass(value)
        : target && (await classFromSymbol(target));
    links.set(id, {
      symbol: symbol.id,
      ...(parent && {target: declarationEvidence(parent, true).id}),
    });
  });

  function* chain(id: string) {
    const seen = new Set<string>();
    while (!seen.has(id)) {
      seen.add(id);
      const parent = links.get(id);
      if (!parent) return;
      yield parent;
      if (!parent.target) return;
      id = parent.target;
    }
  }

  // A base must pass its own configuration checks before a child can
  // rely on it. Do not depend on root-file order or recurse on cycles.
  const ordered = new Set<string>();
  const byId = new Map(
    classes.map((owner) => [declarationEvidence(owner, true).id, owner])
  );
  for (const id of byId.keys()) {
    if (ordered.has(id)) continue;
    const pending = [id];
    for (const {target} of chain(id)) {
      if (!target || ordered.has(target) || !byId.has(target)) break;
      pending.push(target);
    }
    for (const key of pending.reverse()) ordered.add(key);
  }
  return {
    chain,
    baseFirst: [...ordered].map((id) => ({
      id,
      owner: byId.get(id)!,
      parent: links.get(id),
    })),
  };
}

export type InstalledHeritage = Awaited<ReturnType<typeof installedHeritage>>;
