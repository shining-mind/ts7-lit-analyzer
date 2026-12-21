import {SourceOwners} from './source-owners.js';
import {lookup} from '../graph/lookup.js';
import {countWork} from '../work.js';
import type {Relocation} from './relocation.js';
import type {TemplateEdit} from '../templates/method-edit.js';
import type {CustomElementDeclaration} from 'custom-elements-manifest';

import {
  AnalysisCapability,
  type AnalysisIssue,
  type DeclarationEvidence,
  type DiscoveryResult,
  type ProjectIdentity,
  type WebComponentRecord,
} from '../contracts.js';
import {
  contributors,
  getPackageIdentity,
  isUnaffected,
} from '../discovery/discovery.js';
import type {ModuleGraph, ModuleRecord} from '../graph/module-graph.js';
import type {
  RegistrationIndex,
  RegistrationIndexEntry,
} from './registration-index.js';

export interface RegistryAssembly {
  index: RegistrationIndex;
  graph: ModuleGraph;
  snapshotId: string;
  generation: number;
  overlayFiles: readonly string[];
  issues: AnalysisIssue[];
  moduleResolutionFallbackCount?: number;
}

// A hidden member or an issue may need its coordinates relocated without
// making its source an obligatory input for the public record.
function* evidenceFiles(record: WebComponentRecord, raw?: WebComponentRecord) {
  yield* contributors(record);
  for (const issue of record.analysis.issues)
    if (issue.fileName) yield issue.fileName;
  if (raw) {
    for (const member of raw.members) yield member.declaration.fileName;
    for (const issue of raw.analysis.issues)
      if (issue.fileName) yield issue.fileName;
  }
}

/**
 * Owns the lazy registry: the active scope, enriched records, and structural
 * reuse. Indexed entries stay identity-only until enrichment is requested.
 */
export class ComponentRegistry {
  private readonly project: ProjectIdentity;
  // Only for mixed-origin classes whose checker order can change when
  // a declaration in one of the files moves relative to the others.
  private sources = new SourceOwners();
  private collected = new Map<string, WebComponentRecord>();
  private enriched = new Map<string, WebComponentRecord>();
  private indexed = new Map<string, WebComponentRecord>();
  private readonly scope = new Set<string>();

  constructor(project: ProjectIdentity) {
    this.project = project;
  }

  get activeScope(): ReadonlySet<string> {
    return this.scope;
  }

  extendScope(files: readonly string[]): void {
    for (const fileName of files) {
      this.scope.add(fileName);
    }
  }

  retainScope(sourceFiles: ReadonlySet<string>): void {
    for (const fileName of this.scope) {
      if (!sourceFiles.has(fileName)) this.scope.delete(fileName);
    }
  }

  getEnriched(id: string): WebComponentRecord | undefined {
    return this.enriched.get(id);
  }

  requiresSource(fileName: string): boolean {
    for (const id of this.sources.owners(fileName)) {
      const record = this.enriched.get(id) ?? this.indexed.get(id);
      if (record && contributors(record).some((file) => file === fileName))
        return true;
    }
    return false;
  }

  setEnriched(record: WebComponentRecord, raw?: WebComponentRecord): void {
    const id = record.declarationEvidence.id;
    const existing = this.enriched.get(id) ?? this.indexed.get(id);
    if (existing)
      this.sources.remove(id, evidenceFiles(existing, this.collected.get(id)));
    if (raw) this.collected.set(id, raw);
    // Indexed evidence for this id can always be rebuilt from the current
    // registration entry. Keep exactly one public record in the reverse map.
    this.indexed.delete(id);
    this.enriched.set(id, record);
    this.sources.add(id, evidenceFiles(record, this.collected.get(id)));
  }

  discardEnriched(id: string) {
    const record = this.enriched.get(id);
    if (record)
      this.sources.remove(id, evidenceFiles(record, this.collected.get(id)));
    this.enriched.delete(id);
    this.collected.delete(id);
  }

  *shiftedMembers(edits: ReadonlyMap<string, TemplateEdit>) {
    if (!this.collected.size) return;
    const moved = ({fileName, range}: DeclarationEvidence) => {
      const edit = edits.get(fileName);
      return edit?.shiftsOffsets && edit.start < range.end;
    };
    // A final method (even a private one) can move the enclosing class
    // without moving the start of any visible member. Check inherited
    // declarations independently of the component's own source.
    for (const id of this.sources.affected(edits.keys())) {
      const record = this.collected.get(id);
      if (
        record &&
        (moved(record.declarationEvidence) ||
          record.members.some(({declaration}) => moved(declaration)))
      )
        yield record;
    }
  }

  enrichedRecords(): IterableIterator<WebComponentRecord> {
    return this.enriched.values();
  }

  enrichedIds(original?: ComponentRegistry): ReadonlySet<string> {
    if (!original) return new Set(this.enriched.keys());
    const ids = new Set<string>();
    for (const [id, record] of this.enriched) {
      // A new consumer-facing alias can wrap the same eligible origin.
      // Relocated or recollected members never share both evidence objects.
      const prior = original.enriched.get(id);
      if (
        prior?.declarationEvidence === record.declarationEvidence &&
        prior.members === record.members
      )
        ids.add(id);
    }
    return ids;
  }

  relocate(changed: ReadonlySet<string>, relocation: Relocation) {
    const next = new ComponentRegistry(this.project);
    next.extendScope([...this.scope]);
    next.sources = this.sources.fork();
    next.indexed = new Map(this.indexed);
    next.enriched = new Map(this.enriched);
    next.collected = new Map(this.collected);
    for (const id of this.sources.affected(changed)) {
      for (const records of [next.indexed, next.enriched, next.collected]) {
        const record = records.get(id);
        if (record) records.set(id, relocation.record(record));
      }
    }
    return next;
  }

  retainFrom(
    previous: ComponentRegistry,
    eligible: Pick<ReadonlySet<string>, 'has'>,
    affected: ReadonlySet<string>,
    directChanges: ReadonlySet<string>,
    indirect?: ReadonlySet<string>
  ): void {
    this.sources = previous.sources.fork();
    const candidates = previous.sources.affected(affected);
    if (directChanges !== affected)
      for (const id of previous.sources.affected(directChanges))
        candidates.add(id);
    const mapped = indirect && previous.sources.affected(indirect);
    for (const [id, record] of previous.indexed) {
      if (
        eligible.has(id) &&
        (!candidates.has(id) || isUnaffected(record, affected, directChanges))
      ) {
        this.indexed.set(id, record);
      } else this.sources.remove(id, evidenceFiles(record));
    }
    for (const [id, record] of previous.enriched) {
      const raw = previous.collected.get(id);
      if (
        eligible.has(id) &&
        (!candidates.has(id) ||
          isUnaffected(record, affected, directChanges)) &&
        (!indirect ||
          !mapped?.has(id) ||
          isUnaffected(record, indirect, directChanges))
      ) {
        this.enriched.set(id, record);
        if (raw) this.collected.set(id, raw);
      } else this.sources.remove(id, evidenceFiles(record, raw));
    }
  }

  private remove(id: string) {
    const record = this.indexed.get(id);
    if (record) {
      this.sources.remove(id, evidenceFiles(record));
      this.indexed.delete(id);
    } else this.discardEnriched(id);
  }

  invalidateAffected(affectedFiles: ReadonlySet<string>): void {
    for (const id of this.sources.affected(affectedFiles)) {
      const record = this.enriched.get(id) ?? this.indexed.get(id);
      if (record && !isUnaffected(record, affectedFiles)) this.remove(id);
    }
  }

  retainIndexed(ids: ReadonlySet<string>): void {
    for (const records of [this.enriched, this.indexed]) {
      for (const id of records.keys()) if (!ids.has(id)) this.remove(id);
    }
  }

  assemble(assembly: RegistryAssembly): DiscoveryResult {
    let modulesByFile: Map<string, ModuleRecord> | undefined;
    const components: WebComponentRecord[] = [];
    countWork('publicRecords', assembly.index.size);
    for (const entry of assembly.index.values()) {
      const id = entry.declaration.id;
      const enriched = this.enriched.get(id);
      if (enriched) {
        components.push(enriched);
      } else {
        let record = this.indexed.get(id);
        if (!record) {
          modulesByFile ??= lookup(assembly.graph).modules;
          record = this.createIndexedRecord(entry, modulesByFile);
          this.indexed.set(id, record);
          this.sources.add(id, evidenceFiles(record));
        }
        components.push(record);
      }
    }
    return {
      project: this.project,
      snapshotId: assembly.snapshotId,
      generation: assembly.generation,
      components,
      issues: assembly.issues,
      containsOverlays: assembly.overlayFiles.length > 0,
      overlayFiles: [...assembly.overlayFiles].sort(),
      ...(assembly.moduleResolutionFallbackCount !== undefined
        ? {
            moduleResolutionFallbackCount:
              assembly.moduleResolutionFallbackCount,
          }
        : {}),
    };
  }

  private createIndexedRecord(
    entry: RegistrationIndexEntry,
    modulesByFile: ReadonlyMap<string, ModuleRecord>
  ): WebComponentRecord {
    const declaration: CustomElementDeclaration = {
      kind: 'class',
      name:
        entry.declaration.exportName ??
        entry.declaration.id.split('#').at(-1) ??
        'default',
      customElement: true,
      members: [],
      attributes: [],
      events: [],
      slots: [],
      cssParts: [],
      cssProperties: [],
      cssStates: [],
    };
    if (entry.tagName) {
      declaration.tagName = entry.tagName;
    }
    if (entry.summary) {
      declaration.summary = entry.summary;
    }
    if (entry.description) {
      declaration.description = entry.description;
    }
    const declarationEvidence = {...entry.declaration};
    const module = modulesByFile.get(entry.declaration.fileName);
    const packageIdentity = module ? getPackageIdentity(module) : undefined;
    if (packageIdentity) {
      declarationEvidence.package = packageIdentity;
    }
    return {
      declaration,
      declarationEvidence,
      project: this.project,
      registrations: [...entry.registrations],
      members: [],
      analysis: {
        complete: AnalysisCapability.registration,
        incomplete: 0,
        issues: [],
      },
    };
  }
}
