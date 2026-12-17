import {resolve} from 'node:path';
import type {Type} from 'typescript/async';
import type {SnapshotAccess} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {
  DiscoveryOperationOptions,
  SemanticReference,
  SourceRange,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';

/** Do not release a snapshot while work from a rejected group is still pending. */
export async function settleAll<T>(operations: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(operations);
  return results.map((result) => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
}

export type ExpressionTypes = Map<string, Promise<Type | undefined>>;

/** One file in one captured program. Native types never enter document history. */
export class BindingContext {
  private readonly access: SnapshotAccess;
  private readonly fileName: string;
  private readonly options: DiscoveryOperationOptions | undefined;
  private readonly expressions: ExpressionTypes;
  private file?: ReturnType<SnapshotAccess['program']['getSourceFile']>;
  private readonly nodes = new Map<
    string,
    ReturnType<SnapshotAccess['expressionNode']>
  >();

  constructor(
    access: SnapshotAccess,
    directory: string,
    fileName: string,
    options?: DiscoveryOperationOptions,
    expressions?: ExpressionTypes
  ) {
    this.access = access;
    this.fileName = resolve(directory, fileName);
    this.options = options;
    this.expressions = expressions ?? new Map();
  }

  /** Static HTML can resolve values before enrichment. Retain only those
   * lookups for the same file's rule pass under the current lease. */
  preparedExpressions(): ExpressionTypes | undefined {
    return this.expressions.size ? this.expressions : undefined;
  }

  get program() {
    this.assertCurrent();
    return this.access.program;
  }

  source() {
    this.assertCurrent();
    return (this.file ??= this.program.getSourceFile(this.fileName));
  }

  get checker() {
    this.assertCurrent();
    return this.access.checker;
  }

  assertCurrent(): void {
    this.options?.signal?.throwIfAborted();
    this.access.assertCurrent();
  }

  expression(range: SourceRange): Promise<Type | undefined> {
    this.assertCurrent();
    const key = `${range.start}:${range.end}`;
    let pending = this.expressions.get(key);
    if (!pending) {
      pending = this.lookup(range);
      this.expressions.set(key, pending);
    }

    return pending;
  }

  expressionNode(range: SourceRange) {
    this.assertCurrent();
    const key = `${range.start}:${range.end}`;
    let pending = this.nodes.get(key);
    if (!pending) {
      pending = this.access.expressionNode(this.fileName, range);
      this.nodes.set(key, pending);
    }
    return pending;
  }

  private async lookup(range: SourceRange): Promise<Type | undefined> {
    const node = await this.expressionNode(range);
    if (!node) return undefined;
    const type = await this.checker.getTypeAtLocation(node);
    return type && !type.isErrorType() ? type : undefined;
  }

  async dispatchType(
    fileName: string,
    range: SourceRange
  ): Promise<Type | undefined> {
    this.assertCurrent();
    const node = await this.access.expressionNode(fileName, range);
    if (!node) {
      return undefined;
    }

    return this.checker.getTypeAtLocation(node);
  }

  async member(reference: SemanticReference): Promise<Type> {
    this.assertCurrent();
    return this.access.resolveType(reference);
  }

  async describe(source: Type, target: Type): Promise<[string, string]> {
    const checker = this.checker;
    const [from, to] = await settleAll([
      checker.typeToString(source),
      checker.typeToString(target),
    ]);
    return [from, to];
  }
}
