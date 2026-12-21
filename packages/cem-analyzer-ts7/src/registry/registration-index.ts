import {SourceOwners} from './source-owners.js';
import {readProgramSource, countWork} from '../work.js';
import {Relocation} from './relocation.js';
import {isDeepStrictEqual} from 'node:util';

import type {Program} from 'typescript/async';
import {isClassDeclaration, isClassExpression} from 'typescript/ast';

import {mapInBatches} from '../batches.js';
import type {ModuleGraph} from '../graph/module-graph.js';
import type {TemplateEdit} from '../templates/method-edit.js';
import type {DeclarationEvidence, RegistrationEvidence} from '../contracts.js';
import {collectClassDocumentation} from '../discovery/jsdoc.js';
import {findEvidenceNode} from '../discovery/metadata.js';
import {
  collectFrameworkMetadata,
  registrationRenames,
  type RegistrationRenames,
  type FrameworkEvidence,
  type FrameworkName,
  type FrameworkStrategyContext,
} from '../strategies/index.js';

export interface RegistrationIndexEntry {
  declaration: DeclarationEvidence;
  frameworks: FrameworkName[];
  registrations: RegistrationEvidence[];
  evidence: FrameworkEvidence[];
  tagName?: string;
  summary?: string;
  description?: string;
}

function* evidenceFiles(entry: RegistrationIndexEntry) {
  yield entry.declaration.fileName;
  for (const item of entry.registrations) yield item.fileName;
  for (const item of entry.evidence) yield item.fileName;
}

/**
 * Project-wide syntactic registration facts without member types. Enrichment
 * and the full metadata merge remain the correctness authority for semantics.
 */
export class RegistrationIndex {
  private sources = new SourceOwners();
  private entries = new Map<string, RegistrationIndexEntry>();

  get size(): number {
    return this.entries.size;
  }

  get(id: string): RegistrationIndexEntry | undefined {
    return this.entries.get(id);
  }

  values(): IterableIterator<RegistrationIndexEntry> {
    return this.entries.values();
  }

  ids(): ReadonlySet<string> {
    return new Set(this.entries.keys());
  }

  /** Reuse only neutral index data. Any unproven edit needs the complete scan. */
  async refreshRenames(
    previous: RegistrationIndex,
    before: {program: Program; graph: ModuleGraph},
    after: {program: Program; graph: ModuleGraph},
    changedFiles: readonly string[]
  ): Promise<boolean> {
    if (
      !changedFiles.length ||
      !isDeepStrictEqual(before.graph.rootFiles, after.graph.rootFiles) ||
      before.graph.modules.length !== after.graph.modules.length ||
      before.graph.modules.some((module, i) => {
        const next = after.graph.modules[i];
        return (
          module.fileName !== next.fileName ||
          !isDeepStrictEqual(module.dependencies, next.dependencies)
        );
      })
    )
      return false;

    const indexed = new Set(
      after.graph.modules.map((module) => module.fileName)
    );
    if (changedFiles.some((file) => !indexed.has(file))) return false;

    const updates = await mapInBatches(changedFiles, 32, async (file) => {
      const old = await readProgramSource(before.program, file);
      const current = await readProgramSource(after.program, file);
      if (old?.fileName !== file || current?.fileName !== file)
        return undefined;
      const edits = registrationRenames(old, current);
      return edits && {file, edits};
    });
    const files = new Map<string, RegistrationRenames>();
    for (const update of updates) {
      if (!update) return false;
      files.set(update.file, update.edits);
    }

    this.entries.clear();
    this.sources = previous.sources.fork();
    for (const entry of previous.values()) {
      const {declaration} = entry;
      if (!entry.registrations.some((item) => files.has(item.fileName))) {
        this.entries.set(declaration.id, entry);
        continue;
      }

      const registrations = entry.registrations.map((item) => {
        const edit = files.get(item.fileName)?.get(item.range.start);
        return edit ? {...item, ...edit} : item;
      });
      const evidence = entry.evidence.map((item) => {
        const edit = files.get(item.fileName)?.get(item.range.start);
        return edit ? {...item, range: edit.range} : item;
      });

      const documentation = await classDocumentation(
        after.program,
        declaration
      );
      const tagName = documentation?.tagName ?? registrations[0]?.tagName;
      const updated = {...entry, registrations, evidence};
      if (tagName) updated.tagName = tagName;
      else delete updated.tagName;
      this.entries.set(declaration.id, updated);
    }
    return true;
  }

  replace(
    selected: ReadonlySet<string>,
    patch: RegistrationIndex,
    order: ReadonlyMap<string, number>
  ) {
    const next = new RegistrationIndex();
    const priority = (entry: RegistrationIndexEntry) =>
      entry.frameworks.includes('vanilla') ? 0 : 1;
    const compare = (a: RegistrationIndexEntry, b: RegistrationIndexEntry) =>
      priority(a) - priority(b) ||
      (order.get(a.declaration.fileName) ?? Infinity) -
        (order.get(b.declaration.fileName) ?? Infinity) ||
      a.declaration.range.start - b.declaration.range.start;
    const replacements = [...patch.values()];
    next.sources = this.sources.fork();
    for (const id of this.sources.affected(selected)) {
      const entry = this.entries.get(id)!;
      if (selected.has(entry.declaration.fileName))
        next.sources.remove(id, evidenceFiles(entry));
    }
    for (const entry of replacements)
      next.sources.add(entry.declaration.id, evidenceFiles(entry));
    // An import can move an earlier registration behind another one. The
    // declaration and its evidence remain reusable in their new order.
    const retained = [...this.entries].filter(
      ([, entry]) => !selected.has(entry.declaration.fileName)
    );
    if (
      retained.some(
        ([, entry], i) => i > 0 && compare(retained[i - 1][1], entry) > 0
      )
    )
      retained.sort((a, b) => compare(a[1], b[1]));
    let i = 0;
    for (const [id, entry] of retained) {
      while (i < replacements.length && compare(replacements[i], entry) < 0) {
        const value = replacements[i++];
        next.entries.set(value.declaration.id, value);
      }
      next.entries.set(id, entry);
    }
    for (; i < replacements.length; i++) {
      const value = replacements[i];
      next.entries.set(value.declaration.id, value);
    }
    return next;
  }

  /** Move neutral UTF-16 evidence without modifying the preceding view. */
  relocate(
    edits: ReadonlyMap<string, TemplateEdit>
  ): RegistrationIndex | undefined {
    if (!edits.size) return this;
    const affected = this.sources.affected(edits.keys());
    if (!affected.size) return this;
    const relocation = new Relocation(edits);
    const next = new RegistrationIndex();
    next.sources = this.sources.fork();
    next.entries = new Map(this.entries);
    for (const id of affected) {
      const entry = this.entries.get(id)!;
      next.entries.set(id, {
        ...entry,
        declaration: relocation.shifted(entry.declaration),
        registrations: entry.registrations.map(relocation.shifted),
        evidence: entry.evidence.map(relocation.shifted),
      });
    }
    return relocation.valid ? next : undefined;
  }

  async refresh(context: FrameworkStrategyContext): Promise<void> {
    const fragments = await collectFrameworkMetadata(
      context,
      undefined,
      'index'
    );
    await this.read(context, fragments);
  }

  async read(
    context: FrameworkStrategyContext,
    fragments: readonly import('../strategies/index.js').ComponentFrameworkFragment[]
  ) {
    countWork('indexFiles', context.sourceFiles.length);
    this.entries.clear();
    this.sources = new SourceOwners();
    for (const fragment of fragments) {
      const documentation = await classDocumentation(
        context.program,
        fragment.declaration
      );
      if (
        !documentation?.ignored &&
        (fragment.registrations.length > 0 || documentation?.tagName)
      ) {
        const tagName =
          documentation?.tagName ?? fragment.registrations[0]?.tagName;
        const entry: RegistrationIndexEntry = {
          declaration: fragment.declaration,
          frameworks: [...fragment.frameworks],
          registrations: [...fragment.registrations],
          evidence: [...fragment.evidence],
          ...(tagName ? {tagName} : {}),
          ...(documentation?.summary ? {summary: documentation.summary} : {}),
          ...(documentation?.description
            ? {description: documentation.description}
            : {}),
        };
        this.entries.set(fragment.declaration.id, entry);
        this.sources.add(fragment.declaration.id, evidenceFiles(entry));
      }
    }
  }
}

async function classDocumentation(
  program: Program,
  evidence: DeclarationEvidence
): Promise<ReturnType<typeof collectClassDocumentation> | undefined> {
  const node = await findEvidenceNode(program, evidence);
  if (!node || (!isClassDeclaration(node) && !isClassExpression(node))) {
    return undefined;
  }
  return collectClassDocumentation(node);
}
