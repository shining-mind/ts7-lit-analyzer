import {countWork} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import type {TaggedTemplateRecord} from '@ts7-lit-analyzer/cem-analyzer-ts7';
import type {BindingContext} from './binding-context.js';
import {cssTemplate, type CssTemplateDocument} from './css-document.js';
import {
  TemplateLanguages,
  type TemplateLanguage,
  type TemplateTagOptions,
} from './language.js';
import {
  createExpressionMarkers,
  parseHtml,
  type LitTemplateDocument,
} from './lit-document.js';
import {literalNames, staticSubstitutions} from './static-names.js';

import type {HtmlScope} from './semantics/html-data.js';
import type {BuiltinRuleId} from './rules/builtins.js';
import type {RuleOptions} from './rule-engine/policy.js';

export interface TemplateAnalysisOptions
  extends TemplateTagOptions, RuleOptions<BuiltinRuleId> {
  htmlData?: readonly HtmlScope[];
  retentionBound?: number;
}

interface TemplateDocuments {
  document?: LitTemplateDocument;
  styles: readonly CssTemplateDocument[];
}

export interface PreparedTemplates {
  documents: LitTemplateDocument[];
  cssDocuments: CssTemplateDocument[];
  pendingDocuments: Map<string, TemplateDocuments>;
}

interface DocumentHistoryEntry {
  snapshotId: string;
  document: TemplateDocuments;
}

/** Prepare against one captured checker. Only the session's final publication commits reuse. */
export class TemplateDocumentsCache {
  private readonly languages: TemplateLanguages;
  private readonly retentionBound: number;
  private readonly documentHistory = new Map<string, DocumentHistoryEntry>();
  private retainedSnapshotIds: string[] = [];

  constructor(options: TemplateAnalysisOptions) {
    const retentionBound = options.retentionBound ?? 1;
    if (!Number.isInteger(retentionBound) || retentionBound < 0) {
      throw new Error('retentionBound must be a non-negative integer.');
    }

    this.languages = new TemplateLanguages(options);
    this.retentionBound = retentionBound;
  }

  async prepare(
    records: readonly TaggedTemplateRecord[],
    checks: BindingContext,
    languages = this.languages
  ): Promise<PreparedTemplates> {
    const documents: LitTemplateDocument[] = [];
    const cssDocuments: CssTemplateDocument[] = [];
    const pendingDocuments = new Map<string, TemplateDocuments>();

    let literals: ReadonlyMap<number, string> | undefined;

    for (const record of records) {
      const kind = languages.select(record.tag);
      if (!kind) continue;
      const substitutions =
        kind === 'static-html' || kind === 'static-svg'
          ? await staticSubstitutions(
              record,
              (literals ??= literalNames(records)),
              checks
            )
          : undefined;
      const parsed = this.documentFor(
        record,
        kind,
        substitutions,
        pendingDocuments
      );

      if (parsed.document) documents.push(parsed.document);
      cssDocuments.push(...parsed.styles);
    }

    cssDocuments.sort((a, b) => a.sourceRange.start - b.sourceRange.start);

    return {documents, cssDocuments, pendingDocuments};
  }

  private documentFor(
    record: TaggedTemplateRecord,
    language: TemplateLanguage,
    substitutions: Awaited<ReturnType<typeof staticSubstitutions>> | undefined,
    pendingDocuments: Map<string, TemplateDocuments>
  ): TemplateDocuments {
    const fingerprint = JSON.stringify(
      {
        record,
        language,
        names: substitutions && [...substitutions.names],
        uncertainExpressionIndexes: substitutions?.uncertainExpressionIndexes,
      },
      (key, value) =>
        key === 'projectId' || key === 'snapshotId' ? undefined : value
    );

    const key = `${record.fileName}:${fingerprint}`;
    const cached =
      this.documentHistory.get(key)?.document ?? pendingDocuments.get(key);
    if (cached) {
      pendingDocuments.set(key, cached);
      return cached;
    }

    countWork('templateParses');
    const document =
      language === 'css' || language === 'scss'
        ? {
            styles: [
              cssTemplate(record, createExpressionMarkers(record), language),
            ],
          }
        : parseHtml(
            record,
            {
              ...substitutions,
              svgFragment: language === 'svg' || language === 'static-svg',
            },
            substitutions?.names
          );
    pendingDocuments.set(key, document);
    return document;
  }

  publish(snapshotId: string, batches: readonly PreparedTemplates[]): void {
    this.retainedSnapshotIds = [
      snapshotId,
      ...this.retainedSnapshotIds.filter((id) => id !== snapshotId),
    ].slice(0, this.retentionBound + 1);

    for (const {pendingDocuments} of batches) {
      for (const [key, document] of pendingDocuments) {
        this.documentHistory.set(key, {snapshotId, document});
      }
    }

    for (const [key, entry] of this.documentHistory) {
      if (!this.retainedSnapshotIds.includes(entry.snapshotId)) {
        this.documentHistory.delete(key);
      }
    }
  }
}
