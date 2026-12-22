import {readProgramSource} from '../work.js';
import type {Checker, Program, Symbol, Type} from 'typescript/async';
import {
  isClassDeclaration,
  isClassExpression,
  type Declaration,
  type Node,
} from 'typescript/ast';

import type {DeclarationEvidence} from '../contracts.js';
import {findEvidenceNode} from '../discovery/metadata.js';
import {createDeclarationEvidence, selectDeclaration} from './collection.js';

export interface ClassTarget {
  classSymbol: Symbol;
  className: string;
  classDeclaration: Declaration;
  instanceType: Type;
  declarationEvidence: DeclarationEvidence;
}

/**
 * Enrichment and later member queries start from the same class evidence.
 * Keep one pending or resolved target per declaration in this snapshot.
 * Export aliases still carry their own names for consumer provenance.
 */
export class ClassTargets {
  private readonly program: Program;
  private readonly checker: Checker;
  private readonly targets = new Map<
    string,
    Promise<ClassTarget | undefined>
  >();

  constructor(context: {program: Program; checker: Checker}) {
    this.program = context.program;
    this.checker = context.checker;
  }

  fromEvidence(
    evidence: DeclarationEvidence
  ): Promise<ClassTarget | undefined> {
    const cached = this.targets.get(evidence.id);
    if (cached) return cached;
    const pending = this.resolve(evidence);
    this.targets.set(evidence.id, pending);
    pending.catch(() => this.targets.delete(evidence.id));
    return pending;
  }

  private async resolve(
    evidence: DeclarationEvidence
  ): Promise<ClassTarget | undefined> {
    const node = await findClassNode(this.program, evidence);
    if (!node) return undefined;
    const symbol = await this.checker.getSymbolOfDeclaration(node);
    return this.fromSymbol(symbol, symbol);
  }

  async exportEvidence(exportSymbol: Symbol, classSymbol: Symbol) {
    const classDeclaration = await selectDeclaration(classSymbol);
    if (!classDeclaration) {
      return undefined;
    }

    const className =
      (classDeclaration as Declaration & {name?: {text: string}}).name?.text ??
      classSymbol.name;

    const declarationEvidence = createDeclarationEvidence(
      classDeclaration,
      className,
      exportSymbol.name
    );
    return {className, classDeclaration, declarationEvidence};
  }

  async fromSymbol(
    exportSymbol: Symbol,
    classSymbol: Symbol,
    candidates?: ReadonlySet<string>
  ): Promise<ClassTarget | undefined> {
    const exported = await this.exportEvidence(exportSymbol, classSymbol);
    if (!exported) return;
    const {className, classDeclaration, declarationEvidence} = exported;
    if (candidates && !candidates.has(declarationEvidence.id)) {
      return undefined;
    }

    const classType = await this.checker.getTypeOfSymbol(classSymbol);
    const [constructSignature] = await classType.getConstructSignatures();
    if (!constructSignature) return undefined;
    const instanceType =
      await this.checker.getReturnTypeOfSignature(constructSignature);
    return {
      classSymbol,
      className,
      classDeclaration,
      instanceType,
      declarationEvidence,
    };
  }
}

async function findClassNode(
  program: Program,
  evidence: DeclarationEvidence
): Promise<Declaration | undefined> {
  const node = await findEvidenceNode(program, evidence);
  if (node && (isClassDeclaration(node) || isClassExpression(node))) {
    return node;
  }
  // Evidence ranges shift after overlays; fall back to the class name so
  // successor queries keep resolving from the current snapshot.
  const sourceFile = await readProgramSource(program, evidence.fileName);
  if (!sourceFile) {
    return undefined;
  }
  const className = evidence.id.split('#').at(-1);
  let found: Declaration | undefined;
  function visit(current: Node): void {
    if (found) {
      return;
    }
    if (
      (isClassDeclaration(current) || isClassExpression(current)) &&
      current.name?.text === className
    ) {
      found = current;
      return;
    }
    current.forEachChild(visit);
  }
  visit(sourceFile);
  return found;
}
