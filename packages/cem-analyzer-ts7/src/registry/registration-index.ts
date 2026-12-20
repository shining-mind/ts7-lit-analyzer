import {isDeepStrictEqual} from 'node:util';

import type {Program} from 'typescript/async';
import {isClassDeclaration, isClassExpression} from 'typescript/ast';

import {mapInBatches} from '../batches.js';
import type {ModuleGraph} from '../graph/module-graph.js';
import type {TemplateEdit} from '../templates/method-edit.js';
import type {
  SourceRange,
  DeclarationEvidence,
  RegistrationEvidence,
} from '../contracts.js';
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

/**
 * Project-wide syntactic registration facts without member types. Enrichment
 * and the full metadata merge remain the correctness authority for semantics.
 */
export class RegistrationIndex {
  private readonly entries = new Map<string, RegistrationIndexEntry>();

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
      const old = await before.program.getSourceFile(file);
      const current = await after.program.getSourceFile(file);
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

  /** Move neutral UTF-16 evidence without modifying the preceding view. */
  relocate(
    edits: ReadonlyMap<string, TemplateEdit>
  ): RegistrationIndex | undefined {
    if (!edits.size) return this;
    let valid = true;
    function move(file: string, range: SourceRange) {
      const edit = edits.get(file);
      if (!edit || range.end <= edit.start) return range;
      if (range.start >= edit.end)
        return {start: range.start + edit.delta, end: range.end + edit.delta};
      if (range.start < edit.start && range.end > edit.end)
        return {start: range.start, end: range.end + edit.delta};
      valid = false;
      return range;
    }
    function shifted<T extends {fileName: string; range: SourceRange}>(
      item: T
    ) {
      return edits.has(item.fileName)
        ? {...item, range: move(item.fileName, item.range)}
        : item;
    }
    const next = new RegistrationIndex();
    for (const [id, entry] of this.entries) {
      if (
        !edits.has(entry.declaration.fileName) &&
        !entry.registrations.some((item) => edits.has(item.fileName)) &&
        !entry.evidence.some((item) => edits.has(item.fileName))
      ) {
        next.entries.set(id, entry);
        continue;
      }

      const declaration = shifted(entry.declaration);
      if (declaration !== entry.declaration && declaration.identifierRange) {
        declaration.identifierRange = move(
          declaration.fileName,
          declaration.identifierRange
        );
      }
      next.entries.set(id, {
        ...entry,
        declaration,
        registrations: entry.registrations.map(shifted),
        evidence: entry.evidence.map(shifted),
      });
    }
    return valid ? next : undefined;
  }

  async refresh(context: FrameworkStrategyContext): Promise<void> {
    const fragments = await collectFrameworkMetadata(
      context,
      undefined,
      'index'
    );
    this.entries.clear();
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
        this.entries.set(fragment.declaration.id, {
          declaration: fragment.declaration,
          frameworks: [...fragment.frameworks],
          registrations: [...fragment.registrations],
          evidence: [...fragment.evidence],
          ...(tagName ? {tagName} : {}),
          ...(documentation?.summary ? {summary: documentation.summary} : {}),
          ...(documentation?.description
            ? {description: documentation.description}
            : {}),
        });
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
