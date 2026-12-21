import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {ModuleKind, type Program} from 'typescript/async';
import {mapInBatches, settledValue} from '../batches.js';
import type {DiscoveryOperationOptions} from '../contracts.js';
import {lookup} from '../graph/lookup.js';
import {
  getModuleSpecifiers,
  referencePaths,
  resolutionInput,
  recordResolution,
  type ModuleGraph,
  type ModuleDependency,
} from '../graph/module-graph.js';
import {countWork, readProgramMetadata, readProgramSource} from '../work.js';
import {assertNotCancelled} from './operations.js';
import {suppliedSourceNames} from './project-context.js';
import {
  transferReferenceLookups,
  type ModuleUses,
} from './resolution-inputs.js';
import {signatureReads} from './signature-inputs.js';
import {augmentation} from './source-effects.js';

interface ReferenceFile {
  global: boolean;
  readsTags: boolean;
  uses: ModuleDependency[];
  referencePaths?: readonly string[];
}

/** Type packages and reference directives can publish global declarations
 * without participating in component registration or import coverage.
 * Remember only their influence on the indexed graph. No native handles
 * or prior snapshots survive a transition. */
export class ReferenceInputs {
  private readonly files: ReadonlyMap<string, ReferenceFile>;
  readonly writers = new Set<string>();
  private readonly dependencies = new Set<string>();
  private readsTags = false;
  readonly imports = new Map<string, ModuleUses>();

  private constructor(files: ReadonlyMap<string, ReferenceFile>) {
    this.files = files;
    for (const [name, file] of files) {
      if (file.global) this.writers.add(name);
      // Any declaration can introduce a global writer with a side-effect
      // import. Its package route needs verification even when no type
      // flows back through the importer.
      if (file.uses.length || file.referencePaths)
        this.imports.set(name, {
          fileName: name,
          dependencies: file.uses,
          ...(file.referencePaths && {referencePaths: file.referencePaths}),
        });
    }
    const reached = new Set(this.writers);
    for (const name of reached) {
      const file = files.get(name)!;
      if (file.readsTags) this.readsTags = true;
      for (const {resolvedFileName: path, sideEffectOnly} of file.uses) {
        if (!path || sideEffectOnly) continue;
        this.dependencies.add(path);
        if (files.has(path)) reached.add(path);
      }
    }
  }

  static async collect(
    program: Program,
    graph: ModuleGraph,
    options?: DiscoveryOperationOptions
  ) {
    const index = lookup(graph);
    const paths = (await suppliedSourceNames(program)).filter(
      (file) => !index.modules.has(file)
    );
    return new ReferenceInputs(await inspect(program, paths, options));
  }

  async update(
    program: Program,
    indexed: ReadonlySet<string>,
    unindexed: ReadonlySet<string>,
    removed: readonly string[],
    options?: DiscoveryOperationOptions
  ) {
    const lost = [...unindexed].filter((file) => !removed.includes(file));
    if (!lost.length && indexed.isDisjointFrom(this.files)) return this;
    const next = new Map(this.files);
    for (const file of indexed) next.delete(file);
    for (const [name, facts] of await inspect(program, lost, options))
      next.set(name, facts);
    const result = new ReferenceInputs(next);
    transferReferenceLookups(this, result, [...indexed, ...lost]);
    return result;
  }

  /** Reconciliation has already resolved these slots. Compare by use site,
   * even when a manifest redirect leaves both endpoints in the program. */
  *redirectedTo(next: ReferenceInputs) {
    for (const [name, before] of this.files) {
      const after = next.files.get(name);
      if (after && !isDeepStrictEqual(before.uses, after.uses)) yield name;
    }
  }

  affected(files: ReadonlySet<string>) {
    return (
      !this.writers.isDisjointFrom(files) ||
      !this.dependencies.isDisjointFrom(files)
    );
  }

  publishesMappedTypes(exposed: ReadonlySet<string>) {
    return this.readsTags || !this.dependencies.isDisjointFrom(exposed);
  }
}

async function inspect(
  program: Program,
  paths: readonly string[],
  options?: DiscoveryOperationOptions
) {
  const sources = await mapInBatches(paths, 64, async (name) => {
    assertNotCancelled(options);
    if ((await readProgramMetadata(program, name))?.isDefaultLibrary) return;
    const file = await readProgramSource(program, name);
    if (!file) throw new Error('Missing canonical reference input');
    return file;
  });
  const result = new Map<string, ReferenceFile>();
  const edges = sources.flatMap((file) => {
    if (!file) return [];
    countWork('referenceFiles');
    const fact: ReferenceFile = {
      global: !!augmentation(file),
      readsTags: signatureReads(file).reads,
      uses: [],
      ...referencePaths(file),
    };
    result.set(file.fileName, fact);
    return getModuleSpecifiers(file).map(({node, sideEffectOnly}, slot) => ({
      file: file.fileName,
      fact,
      slot,
      node,
      sideEffectOnly,
    }));
  });
  const known = new Map<string, boolean>();
  const exists = (name: string) => {
    const prior = known.get(name);
    if (prior !== undefined) return prior;
    const present = existsSync(name);
    known.set(name, present);
    return present;
  };
  await mapInBatches(
    edges,
    128,
    async ({file, fact, slot, node, sideEffectOnly}) => {
      assertNotCancelled(options);
      countWork('referenceResolutions');
      countWork('modeChecks');
      const [target, usage] = await Promise.allSettled([
        program.getResolvedModuleFromModuleSpecifier(node, file),
        program.getModeForUsageLocation(file, node),
      ]);
      const edge = settledValue(target);
      const mode = settledValue(usage);
      const dependency = resolutionInput(
        file,
        node.text,
        mode === ModuleKind.CommonJS || mode === ModuleKind.ESNext
          ? mode
          : undefined,
        sideEffectOnly
      );
      if (edge) {
        recordResolution(
          dependency,
          resolve(edge.resolvedFileName),
          edge,
          exists
        );
      }
      fact.uses[slot] = dependency;
    }
  );
  return result;
}
