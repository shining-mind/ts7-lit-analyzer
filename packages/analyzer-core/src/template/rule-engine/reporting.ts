import type {AnalyzerDiagnostic, SourceRange} from '../../contracts.js';
import type {LitTemplateDocument} from '../lit-document.js';

export interface Finding extends Omit<
  AnalyzerDiagnostic,
  'fileName' | 'severity' | 'source'
> {
  document?: LitTemplateDocument;
}

export type Report = (finding: Finding) => void;

export class Reporter {
  private readonly fileName: string;
  private readonly diagnostics: AnalyzerDiagnostic[] = [];

  constructor(fileName: string) {
    this.fileName = fileName;
  }

  forRule(id: string, severity: AnalyzerDiagnostic['severity']): Report {
    return ({document, ...finding}) => {
      if (document && isSuppressed(document, finding.range)) return;
      this.diagnostics.push({
        ...finding,
        fileName: this.fileName,
        severity,
        source: id,
      });
    };
  }

  finish() {
    const {diagnostics} = this;
    diagnostics.sort(
      (a, b) =>
        a.range.start - b.range.start ||
        a.range.end - b.range.end ||
        a.source.localeCompare(b.source) ||
        a.message.localeCompare(b.message)
    );

    return diagnostics.filter((item, index) => {
      const previous = diagnostics[index - 1];
      return (
        !previous ||
        previous.range.start !== item.range.start ||
        previous.range.end !== item.range.end ||
        previous.source !== item.source
      );
    });
  }
}

// Nested markers cannot widen an already suppressed subtree. Index only outer
// intervals so repeated findings in a large template avoid a full element scan.
const suppressions = new WeakMap<LitTemplateDocument, SourceRange[]>();

function isSuppressed(document: LitTemplateDocument, range: SourceRange) {
  let intervals = suppressions.get(document);
  if (!intervals) {
    intervals = [];
    const ranges = document.elements
      .flatMap((element) =>
        element.suppressedRange ? [element.suppressedRange] : []
      )
      .sort((a, b) => a.start - b.start);

    for (const item of ranges) {
      if (item.end > (intervals.at(-1)?.end ?? -1)) intervals.push(item);
    }

    suppressions.set(document, intervals);
  }

  let low = 0;
  let high = intervals.length;

  while (low < high) {
    const middle = (low + high) >>> 1;
    if (intervals[middle].start <= range.start) low = middle + 1;
    else high = middle;
  }

  return low > 0 && intervals[low - 1].end >= range.end;
}
