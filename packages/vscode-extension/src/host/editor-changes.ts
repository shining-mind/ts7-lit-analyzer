import {setTimeout as delay} from 'node:timers/promises';
import type {DocumentVersions} from './run-acceptance.js';
import type {
  PreparedNames,
  ServerProjectInputs,
} from '@ts7-lit-analyzer/analyzer-core/server';
import type {
  MarkupCompletion,
  RegistryView,
  SourceRange,
  TemplateAnalysisResult,
} from '@ts7-lit-analyzer/analyzer-core';
import type {TrackedDocument} from './documents.js';
import type {ProjectRuntime} from './project-runtime.js';
import {sameInputs} from './project-inputs.js';

export interface PublishedEvidence {
  fileName: string;
  sourceLength: number;
  issues: TemplateAnalysisResult['issues'];
  diagnostics: TemplateAnalysisResult['diagnostics'];
  segments: SourceRange[];
  templates: SourceRange[];
}

export interface NameAnswer {
  items: readonly MarkupCompletion[];
  valid(): boolean;
}

interface NameRequest {
  fileName: string;
  offset: number;
  signal: AbortSignal;
  resolve(value: NameAnswer): void;
}

interface Predecessor {
  accepted: DocumentVersions;
  documents: DocumentVersions;
  view: RegistryView;
  touched: Set<string>;
  required: Set<string> | 'all';
}

export function transition(
  inputs: ServerProjectInputs | undefined,
  edit: DocumentEdit
): ServerProjectInputs['observedTransition'] {
  const change = inputs?.observedTransition;
  return change?.baseSnapshotId === edit.baseSnapshotId ? change : undefined;
}

export class DocumentEdit {
  readonly prior: Predecessor;
  readonly otherSources: readonly {fileName: string; previousText: string}[];
  readonly before: TrackedDocument;
  readonly base: RegistryView;
  /** Retain display while waiting only for an uninterrupted static edit. */
  readonly retainSiblings: boolean;
  /** Skip sibling rules only after a canonical proof of unchanged inputs. */
  readonly canReuseSiblings: boolean;
  private readonly quietAt: number;
  private readonly interactive = new AbortController();
  submitted?: DocumentVersions;
  private readonly waiting = new Set<NameRequest>();
  private offer?: (request: NameRequest) => void;

  constructor(
    document: TrackedDocument,
    previous: Predecessor,
    retainSiblings: boolean,
    canReuseSiblings: boolean,
    debounceMs: number
  ) {
    this.retainSiblings = retainSiblings;
    this.canReuseSiblings = canReuseSiblings;
    this.quietAt = performance.now() + Math.min(debounceMs, 100);
    this.prior = previous;
    this.before = previous.documents.get(document.uri)!;
    this.otherSources = [...previous.touched]
      .filter((uri) => uri !== document.uri)
      .map((uri) => {
        const {fileName, text} = previous.documents.get(uri)!;
        return {fileName, previousText: text};
      });
    this.base = previous.view;
  }

  get baseSnapshotId() {
    return this.base.snapshotId;
  }

  /** A canonical commit can outlive its cancelled diagnostic run. Keep
   * the new text as input, but carry the unpublished semantic work forward. */
  predecessor(
    view: RegistryView,
    inputs: ServerProjectInputs | undefined,
    watched: ServerProjectInputs
  ): Predecessor | undefined {
    const {prior} = this;
    if (view.snapshotId === this.baseSnapshotId) {
      return {
        ...prior,
        view,
        touched: new Set(prior.touched),
        required: view === prior.view ? prior.required : 'all',
      };
    }
    const change = transition(inputs, this);
    if (!this.submitted || !change || !sameInputs(inputs, watched)) return;
    return {
      accepted: prior.accepted,
      view,
      documents: this.submitted,
      touched: new Set(),
      required:
        !change.stableInputs ||
        prior.required === 'all' ||
        change.impact === 'shared' ||
        change.generation !== view.generation
          ? 'all'
          : new Set([...prior.required, ...change.files]),
    };
  }

  /** A maximum-wait run has already acquired the current program. Give the
   * next key a chance to cancel a broken parse before scanning dependencies.
   * Never add a new debounce interval or delay interactive work. */
  async beforeSyntaxRecovery(signal: AbortSignal) {
    const remaining = this.quietAt - performance.now();
    const demand = this.interactive.signal;
    if (remaining <= 0 || demand.aborted) return;
    try {
      await delay(remaining, undefined, {
        signal: AbortSignal.any([signal, demand]),
      });
    } catch (error) {
      if (signal.aborted || !demand.aborted) throw error;
    }
  }

  promote() {
    this.interactive.abort();
  }

  request(request: NameRequest) {
    this.waiting.add(request);
    this.offer?.(request);
    return () => this.waiting.delete(request);
  }

  names(valid: () => boolean): PreparedNames {
    return (accept) => {
      this.offer = ({fileName, offset, signal, resolve}) =>
        accept({
          offset,
          signal,
          fileName,
          deliver: (items, documentationCurrent) => {
            const current = () => valid() && (documentationCurrent?.() ?? true);
            if (!signal.aborted && current()) resolve({items, valid: current});
          },
        });
      for (const request of this.waiting) this.offer(request);
      return () => {
        delete this.offer;
      };
    };
  }
}

/** Retain display evidence only. A template result belongs to one generation. */
export function publishedEvidence(
  result: TemplateAnalysisResult,
  sourceLength: number
): PublishedEvidence {
  return {
    fileName: result.fileName,
    sourceLength,
    issues: result.issues,
    diagnostics: result.diagnostics,
    templates: [
      ...result.documents,
      ...result.cssDocuments.filter((doc) => doc.origin === 'tag'),
    ].map((doc) => doc.templateRange),
    segments: result.documents.flatMap((doc) =>
      doc.mappings
        .filter(
          (mapping) => mapping.kind === 'exact' || mapping.kind === 'boundary'
        )
        .map((mapping) => mapping.sourceRange)
    ),
  };
}

/** A conservative synchronous filter for keeping sibling Problems during debounce.
 * The canonical successor must independently verify the full edit on both ASTs. */
function classifyEdit(
  left: string,
  right: string,
  {segments, templates}: PublishedEvidence
) {
  let start = 0;
  while (start < left.length && left[start] === right[start]) start++;
  if (start === left.length && start === right.length) return 'static';
  let end = left.length;
  const delta = right.length - left.length;
  while (
    end > start &&
    end + delta > start &&
    left[end - 1] === right[end + delta - 1]
  ) {
    end--;
  }
  if (
    segments.some((segment) => segment.start <= start && end <= segment.end) &&
    left[start - 1] !== '$' &&
    !/[\\`$]/.test(left.slice(start, end)) &&
    !/[\\`$]/.test(right.slice(start, end + delta))
  )
    return 'static';
  if (
    templates.some((template) => template.start < start && end < template.end)
  )
    return 'template';
  return;
}

export function observeEdit(
  runtime: ProjectRuntime,
  document: TrackedDocument,
  debounceMs: number
) {
  const {acceptedRun, view, serverProject, pendingEdit, published} = runtime;
  const current = serverProject?.current();
  if (
    !view ||
    !current ||
    !runtime.watches ||
    runtime.reactivating ||
    runtime.structuralChange ||
    runtime.hiddenChange ||
    runtime.restoreFiles.size ||
    runtime.externalSources.size ||
    runtime.resolutionChanges.size ||
    !document.lifetime ||
    published.size !== runtime.openFiles.size
  )
    return;

  const previous: Predecessor | undefined = pendingEdit
    ? pendingEdit.predecessor(
        current,
        serverProject?.inputs(),
        runtime.watches.inputs
      )
    : acceptedRun &&
        !runtime.stale &&
        !acceptedRun.controller.signal.aborted &&
        view.snapshotId === current.snapshotId
      ? {
          accepted: acceptedRun.versions,
          documents: acceptedRun.versions,
          view: current,
          touched: new Set(),
          required: current === view ? new Set() : 'all',
        }
      : undefined;
  const original = previous?.accepted.get(document.uri);
  const base = previous?.documents.get(document.uri);
  if (
    !previous ||
    !original ||
    !base ||
    original.lifetime !== document.lifetime ||
    base.lifetime !== document.lifetime ||
    original.fileName !== document.fileName ||
    original.workspaceFolder !== document.workspaceFolder
  )
    return;

  previous.touched.add(document.uri);
  const prior = published.get(document.fileName);
  const kind = prior && classifyEdit(original.text, document.text, prior);
  const canReuseSiblings =
    previous.required !== 'all' &&
    ![...published.values()].some(
      (other) =>
        other !== prior &&
        other.issues.some(
          (issue) =>
            issue.fileName === document.fileName ||
            (issue.fileName !== undefined &&
              previous.required !== 'all' &&
              previous.required.has(issue.fileName))
        )
    );
  const retainSiblings =
    kind === 'static' &&
    previous.touched.size === 1 &&
    (!pendingEdit ||
      (pendingEdit.retainSiblings &&
        pendingEdit.before.uri === document.uri)) &&
    canReuseSiblings;
  return new DocumentEdit(
    document,
    previous,
    retainSiblings,
    canReuseSiblings,
    debounceMs
  );
}
