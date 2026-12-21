import type {
  AnalysisIssue,
  MemberConfiguration,
  SourceRange,
  WebComponentRecord,
} from '../contracts.js';
import type {ComponentFrameworkFragment} from '../strategies/index.js';
import type {TemplateEdit} from '../templates/method-edit.js';

interface Located {
  fileName: string;
  range: SourceRange;
  identifierRange?: SourceRange;
  commentRange?: SourceRange;
}

/** Never mutate published objects. An overlapping token invalidates the proof. */
export class Relocation {
  private readonly edits: ReadonlyMap<string, TemplateEdit>;
  valid = true;

  constructor(edits: ReadonlyMap<string, TemplateEdit>) {
    this.edits = edits;
  }

  private move(file: string, range: SourceRange) {
    const edit = this.edits.get(file);
    if (!edit || range.end <= edit.start) return range;
    if (range.start >= edit.end) {
      return {start: range.start + edit.delta, end: range.end + edit.delta};
    }
    if (range.start < edit.start && range.end > edit.end) {
      return {start: range.start, end: range.end + edit.delta};
    }
    this.valid = false;
    return range;
  }

  readonly shifted = <T extends Located>(item: T): T => {
    const {fileName, range, identifierRange, commentRange} = item;
    if (!this.edits.has(fileName)) return item;
    const full = this.move(fileName, range);
    const identifier = identifierRange && this.move(fileName, identifierRange);
    const comment = commentRange && this.move(fileName, commentRange);
    if (
      full === range &&
      identifier === identifierRange &&
      comment === commentRange
    )
      return item;
    return {
      ...item,
      range: full,
      ...(identifier && {identifierRange: identifier}),
      ...(comment && {commentRange: comment}),
    };
  };

  private readonly issue = (item: AnalysisIssue) =>
    item.fileName && item.range && this.edits.has(item.fileName)
      ? {...item, range: this.move(item.fileName, item.range)}
      : item;

  private readonly configuration = (
    item: MemberConfiguration
  ): MemberConfiguration => {
    const {attribute, fileName} = item;
    if (!this.edits.has(fileName)) return item;
    return {
      ...this.shifted(item),
      options: item.options.map((option) => ({
        ...option,
        range: this.move(fileName, option.range),
      })),
      attribute:
        attribute.kind === 'unresolved'
          ? {...attribute, range: this.move(fileName, attribute.range)}
          : attribute,
    };
  };

  record(record: WebComponentRecord): WebComponentRecord {
    const {
      analysis,
      documentationEvidence,
      eventDispatches,
      memberConfigurations,
    } = record;
    const registrations = record.registrations.map(this.shifted);
    const edited = (item: {fileName?: string}) =>
      !!item.fileName && this.edits.has(item.fileName);
    // A registration can move in another file while the owner and every
    // inherited member are unchanged. Keep those neutral origins eligible.
    const retain =
      !edited(record.declarationEvidence) &&
      !record.members.some(({declaration}) => edited(declaration));
    if (
      retain &&
      registrations.every((site, i) => site === record.registrations[i]) &&
      !analysis.issues.some(edited) &&
      !documentationEvidence?.some(edited) &&
      !eventDispatches?.some(edited) &&
      !memberConfigurations?.some(edited)
    )
      return record;
    return {
      ...record,
      declarationEvidence: this.shifted(record.declarationEvidence),
      registrations,
      members: retain
        ? record.members
        : record.members.map(({memberName, declaration}) => ({
            memberName,
            declaration: this.shifted(declaration),
          })),
      analysis: {...analysis, issues: analysis.issues.map(this.issue)},
      ...(documentationEvidence && {
        documentationEvidence: documentationEvidence.map(this.shifted),
      }),
      ...(eventDispatches && {
        eventDispatches: eventDispatches.map(this.shifted),
      }),
      ...(memberConfigurations && {
        memberConfigurations: memberConfigurations.map(this.configuration),
      }),
    };
  }

  fragment(fragment: ComponentFrameworkFragment): ComponentFrameworkFragment {
    const {
      declaration,
      evidence,
      registrations,
      issues,
      independent,
      memberConfigurations,
      configurationWrites,
    } = fragment;
    const edited = (item: {fileName?: string}) =>
      !!item.fileName && this.edits.has(item.fileName);
    if (
      !edited(declaration) &&
      !evidence.some(edited) &&
      !registrations.some(edited) &&
      !issues.some(edited) &&
      !independent?.issues.some(edited) &&
      !memberConfigurations?.some(edited) &&
      !configurationWrites?.some((write) =>
        write.kind === 'member'
          ? edited(write.configuration)
          : write.kind === 'unknown' && edited(write)
      )
    ) {
      return fragment;
    }

    return {
      ...fragment,
      declaration: this.shifted(declaration),
      evidence: evidence.map(this.shifted),
      registrations: registrations.map(this.shifted),
      issues: issues.map(this.issue),
      ...(independent && {
        independent: {
          ...independent,
          issues: independent.issues.map(this.issue),
        },
      }),
      ...(memberConfigurations && {
        memberConfigurations: memberConfigurations.map(this.configuration),
      }),
      ...(configurationWrites && {
        configurationWrites: configurationWrites.map((write) => {
          if (write.kind === 'unknown') return this.shifted(write);
          if (write.kind !== 'member') return write;
          return {
            ...write,
            configuration: this.configuration(write.configuration),
          };
        }),
      }),
    };
  }
}
