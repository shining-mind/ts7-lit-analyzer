import type {ReferenceInputs} from './reference-inputs.js';
import {
  isExternalModule,
  isIdentifier,
  isInterfaceDeclaration,
  isModuleBlock,
  isModuleDeclaration,
  isNamespaceExportDeclaration,
  type SourceFile,
} from 'typescript/ast';
import {isDeepStrictEqual} from 'node:util';
import type {Project} from 'typescript/async';
import {readProgramSource} from '../work.js';
import {mapInBatches} from '../batches.js';
import {independentCalls} from './implicit-calls.js';
import {lookup} from '../graph/lookup.js';
import type {ModuleGraph} from '../graph/module-graph.js';
import {
  signatureInputs,
  signatureUsers,
  type SignatureUsers,
  type SignatureInputs,
} from './signature-inputs.js';

// A global tag map supplies the types of DOM lookups even to files that
// have no module binding to the declaring component. Other augmentations
// can also change classification (for example by merging a base interface).
export function augmentation(
  source: SourceFile
): 'tags' | 'global' | undefined {
  if (
    !isExternalModule(source) ||
    source.statements.some(isNamespaceExportDeclaration)
  )
    return 'global';
  if (!source.moduleAugmentations.length) return;
  let tags = false;
  for (const statement of source.statements) {
    if (!isModuleDeclaration(statement)) continue;
    if (
      !isIdentifier(statement.name) ||
      statement.name.text !== 'global' ||
      !statement.body ||
      !isModuleBlock(statement.body)
    )
      return 'global';
    for (const member of statement.body.statements) {
      if (
        !isInterfaceDeclaration(member) ||
        member.name.text !== 'HTMLElementTagNameMap' ||
        member.heritageClauses?.length
      )
        return 'global';
      tags = true;
    }
  }
  return tags ? 'tags' : 'global';
}

const facts = new WeakMap<SourceFile, ReturnType<typeof inspect>>();
function inspect(file: SourceFile) {
  return {writes: augmentation(file), signature: signatureInputs(file)};
}

export class SourceEffects {
  private readonly tags: Set<string>;
  private readonly global: Set<string>;
  private readonly signatures: Map<string, SignatureInputs>;
  private readonly replaced = new Map<string, SignatureInputs>();
  private users?: SignatureUsers;
  constructor(previous?: SourceEffects, replace?: ReadonlySet<string>) {
    this.tags = new Set(previous?.tags);
    this.global = new Set(previous?.global);
    this.signatures = new Map(previous?.signatures);
    if (previous?.users) this.users = previous.users;
    if (replace)
      for (const file of replace) {
        this.tags.delete(file);
        this.global.delete(file);
        const old = this.signatures.get(file);
        if (old) this.replaced.set(file, old);
        this.signatures.delete(file);
      }
  }

  record(
    files: readonly SourceFile[],
    before?: ModuleGraph,
    after?: ModuleGraph
  ) {
    for (const file of files) {
      let entry = facts.get(file);
      if (!entry) {
        entry = inspect(file);
        facts.set(file, entry);
      }
      const {fileName} = file;
      if (entry.writes) this[entry.writes].add(fileName);
      this.signatures.set(fileName, entry.signature);
      if (
        this.users &&
        !isDeepStrictEqual(this.replaced.get(fileName), entry.signature)
      )
        delete this.users;
      if (this.users && before && after && before !== after) {
        // Identical local spellings can select another package branch.
        const dependencies = (graph: ModuleGraph) =>
          lookup(graph).modules.get(fileName)?.dependencies;
        if (!isDeepStrictEqual(dependencies(before), dependencies(after)))
          delete this.users;
      }
      this.replaced.delete(fileName);
    }
    if (this.replaced.size) {
      delete this.users;
      this.replaced.clear();
    }
  }

  async refine(project: Project, owners: ReadonlySet<string>) {
    const files = [...owners].filter(
      (owner) => this.signatures.get(owner)?.candidate
    );
    if (!files.length) return;
    const sources = await mapInBatches(files, 64, (file) =>
      readProgramSource(project.program, file)
    );
    const verified = await independentCalls(
      project,
      sources.filter((file): file is SourceFile => !!file)
    );
    for (const file of verified) {
      this.signatures.set(file, {
        ...this.signatures.get(file)!,
        reads: false,
        candidate: false,
      });
    }
    if (verified.size) delete this.users;
  }

  tagUsers(graph: ModuleGraph) {
    return (this.users ??= signatureUsers(graph, this.signatures));
  }

  mappedImpact(graph: ModuleGraph, references: ReferenceInputs | undefined) {
    const users = this.tagUsers(graph);
    if (references?.publishesMappedTypes(users.exposed))
      return 'reference-augmentation';
    if (!this.global.isDisjointFrom(users.publishes))
      return 'global-augmentation';
    return;
  }

  /** Declaration merging and overload precedence can depend on program
   * order even when both package endpoints and their texts are stable. */
  reordered(
    before: readonly string[],
    after: readonly string[],
    retained: ReadonlySet<string>,
    references?: ReadonlySet<string>
  ) {
    const writer = (file: string) =>
      this.global.has(file) || this.tags.has(file) || references?.has(file);
    const previous = before.filter(
      (file) => writer(file) && retained.has(file)
    );
    const current = after.filter(writer);
    return current.filter((file, index) => file !== previous[index]);
  }

  impact(
    affected: ReadonlySet<string>,
    references: ReferenceInputs | undefined
  ) {
    if (references?.affected(affected)) return 'reference-augmentation';
    if (!this.global.isDisjointFrom(affected)) return 'global-augmentation';
    if (!this.tags.isDisjointFrom(affected)) return 'tags';
    return;
  }
}
