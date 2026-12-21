import {
  isMarkupCompletionName,
  type MarkupCompletion,
} from '@ts7-lit-analyzer/analyzer-core';
import {
  commands,
  window,
  workspace,
  type TextDocument,
  type Disposable,
} from 'vscode';
import type {EditorAnalysisCoordinator} from './coordinator.js';
import {isSupported} from './documents.js';

type Current = () => EditorAnalysisCoordinator | undefined;

function bindingKind(character: string) {
  switch (character) {
    case '.':
      return 'property';
    case '@':
      return 'event';
    case '?':
      return 'toggle';
    default:
      return /\s/.test(character) ? 'attribute' : undefined;
  }
}

function valueStart(text: string, column: number) {
  const prior = text[column - 1];
  if (prior !== '=' && prior !== '"' && prior !== "'") return false;
  const before = text.slice(0, column);
  return /(?:^|\s)[\p{L}_$][\p{L}\d_:.$-]*\s*=(?:\s*["'])?$/u.test(before);
}

function valuePrefix(text: string) {
  return /^[\p{L}\d_:$.-]+$/u.test(text);
}

interface Pending extends Disposable {
  fallbackAt(document: TextDocument, offset: number): boolean;
}

/** Continue a name or value only while the same prefix grows in the active editor. */
export class NameContinuation implements Disposable {
  private readonly binding: Disposable;
  private readonly caret: Disposable;
  private requested?: {
    document: WeakRef<TextDocument>;
    version: number;
    offset: number;
  };
  private offeredValues?: {
    document: WeakRef<TextDocument>;
    version: number;
    offset: number;
    values: string[];
  };
  private readonly current: Current;

  constructor(current: Current) {
    this.current = current;
    // A letter after existing indentation has no delimiter event. Registering
    // every letter as a TS trigger would also intercept ordinary TS typing.
    this.binding = workspace.onDidChangeTextDocument(
      ({document, contentChanges, reason}) => {
        const [edit] = contentChanges;
        const offered = this.offeredValues;
        if (offered?.document.deref() === document && contentChanges.length)
          delete this.offeredValues;
        if (
          reason ||
          contentChanges.length !== 1 ||
          !edit ||
          edit.rangeLength ||
          (edit.text !== '?' &&
            !isMarkupCompletionName(edit.text, 'initial') &&
            !(edit.text.length === 1 && valuePrefix(edit.text))) ||
          !edit.rangeOffset ||
          !isSupported(document)
        )
          return;
        const editor = window.activeTextEditor;
        if (
          editor?.document !== document ||
          editor.selections.length !== 1 ||
          !editor.selection.isEmpty
        )
          return;
        const offset = document.offsetAt(editor.selection.active);
        const start = edit.rangeOffset;
        const end = start + edit.text.length;
        if (offset !== start && offset !== end) return;
        const {character, line} = edit.range.start;
        const text = document.lineAt(line).text;
        // The embedded HTML word pattern includes '?'. VS Code can skip
        // the registered trigger, even when the editor has focus.
        if (edit.text === '?') {
          if (
            (!character || /\s/.test(text[character - 1]!)) &&
            current()?.canStartBinding(document.uri, start)
          )
            this.track(document, end, 'toggle');
          return;
        }

        const kind = valueStart(text, character)
          ? 'value'
          : isMarkupCompletionName(edit.text, 'initial')
            ? bindingKind(character ? text[character - 1]! : '\n')
            : undefined;
        // A dot inside an event name continues the active prefix. It
        // does not begin a separate property binding.
        if (
          kind === 'property' &&
          character > 1 &&
          !/\s/.test(text[character - 2]!)
        )
          return;
        if (!kind || !current()?.canStartBinding(document.uri, start)) return;
        // Accepting a one-character choice (e.g. 1 among 1 and 10)
        // is indistinguishable from typing it with the list already open.
        // The native list owns that prefix. Fall back only if it never arrived.
        if (
          kind === 'value' &&
          offered?.document.deref() === document &&
          offered.version + 1 === document.version &&
          offered.offset === start &&
          offered.values.includes(edit.text)
        )
          return;
        this.track(document, start, kind, end);
      }
    );

    // VS Code need not send a delimiter trigger for paired quotes or
    // when the user simply moves the caret back to an empty assignment.
    this.caret = window.onDidChangeTextEditorSelection(
      ({textEditor: editor, selections}) => {
        const offered = this.offeredValues;
        if (
          offered?.document.deref() === editor.document &&
          (selections.length !== 1 ||
            !selections[0]?.isEmpty ||
            editor.document.offsetAt(selections[0].active) !== offered.offset)
        )
          delete this.offeredValues;
        const last = this.requested;
        delete this.requested;
        const [selection] = selections;
        if (
          editor !== window.activeTextEditor ||
          selections.length !== 1 ||
          !selection?.isEmpty ||
          !isSupported(editor.document)
        )
          return;
        const {document} = editor;
        const {line, character} = selection.active;
        if (!character) return;
        const text = document.lineAt(line).text;
        const prior = text[character - 1];
        if (
          !(prior === '='
            ? /^(?:$|\s|\/?>)/.test(text.slice(character))
            : (prior === '"' || prior === "'") &&
              (text[character] === prior ||
                /^[\t ]*$/.test(text.slice(character)))) ||
          !valueStart(text, character)
        )
          return;
        const offset = document.offsetAt(selection.active);
        if (
          (last?.document.deref() === document &&
            last.version === document.version &&
            last.offset === offset) ||
          this.pending?.fallbackAt(document, offset) ||
          !current()?.canStartBinding(document.uri, offset)
        )
          return;
        this.track(document, offset, 'value');
      }
    );
  }

  private show() {
    return commands.executeCommand('editor.action.triggerSuggest');
  }
  private pending?: Pending;
  private ready?: (
    document: TextDocument,
    offset: number
  ) => readonly MarkupCompletion[] | undefined;

  offered(
    document: TextDocument,
    offset: number,
    items: readonly MarkupCompletion[]
  ) {
    const first = items[0];
    if (
      window.activeTextEditor?.document !== document ||
      (first?.kind !== 'slot' && first?.kind !== 'literal') ||
      first.range.start !== offset ||
      first.range.end !== offset
    )
      return;
    const values = items.flatMap((item) =>
      item.insertText.length === 1 ? [item.insertText] : []
    );
    if (values.length)
      this.offeredValues = {
        document: new WeakRef(document),
        version: document.version,
        offset,
        values,
      };
  }

  take(document: TextDocument, offset: number) {
    const items = this.ready?.(document, offset);
    // A native or explicit request owns this position. It consumes a
    // prepared list or cancels the fallback before it opens a second one.
    if (items || this.pending?.fallbackAt(document, offset)) this.cancel();
    if (window.activeTextEditor?.document === document) {
      this.requested = {
        document: new WeakRef(document),
        version: document.version,
        offset,
      };
    }
    return items;
  }

  cancel() {
    this.pending?.dispose();
    delete this.pending;
    delete this.ready;
  }

  dispose() {
    this.binding.dispose();
    this.caret.dispose();
    delete this.offeredValues;
    delete this.requested;
    this.cancel();
  }

  track(
    document: TextDocument,
    start: number,
    kind: MarkupCompletion['kind'] | 'value' = 'tag',
    initialEnd = start
  ) {
    const current = this.current;
    const editor = window.activeTextEditor;
    const owner = current();
    if (!editor || editor.document !== document || !owner) return;
    const enabled = () =>
      workspace
        .getConfiguration('editor', document)
        .get<boolean>('suggestOnTriggerCharacters', true);
    this.cancel();
    if (!enabled()) return;
    let end = initialEnd;
    const versionAtStart = document.version;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let query: AbortController | undefined;
    const atEnd = () =>
      editor.selections.length === 1 &&
      editor.selection.isEmpty &&
      document.offsetAt(editor.selection.active) === end;

    const active = () =>
      this.pending === pending &&
      editor === window.activeTextEditor &&
      current() === owner &&
      !document.isClosed &&
      atEnd() &&
      enabled();
    const check = async () => {
      if (!active()) return;
      const version = document.version;
      const controller = new AbortController();
      query = controller;
      const offset = end;
      const typed = document
        .lineAt(editor.selection.active)
        .text.slice(
          document.positionAt(start).character,
          document.positionAt(offset).character
        );
      const prefix = typed.toLowerCase();
      const result = await owner.completion(
        document.uri,
        version,
        offset,
        controller.signal
      );
      if (
        result?.items.some(
          (item) =>
            (kind === 'value'
              ? item.kind === 'slot' || item.kind === 'literal'
              : item.kind === kind) &&
            item.range.start === start &&
            item.range.end >= offset &&
            // Accepting a one-character value can look identical to
            // typing its first letter. Do not offer only no-op edits.
            !(
              kind === 'value' &&
              item.range.end === offset &&
              item.insertText === typed
            ) &&
            item.label.toLowerCase().startsWith(prefix)
        ) &&
        document.version === version &&
        active() &&
        result.valid()
      ) {
        this.ready = (doc, position) =>
          document === doc &&
          position === offset &&
          document.version === version &&
          active() &&
          result.valid()
            ? result.items
            : undefined;
        // The command can resolve before the provider runs. Bound the handoff
        // even if the editor declines to ask for completions.
        timer = setTimeout(() => this.cancel(), 1000);
        await this.show();
      }
    };
    const changes = workspace.onDidChangeTextDocument((event) => {
      if (
        event.document !== document ||
        !event.contentChanges.length ||
        event.document.version === versionAtStart
      )
        return;
      const [edit] = event.contentChanges;
      if (
        event.contentChanges.length !== 1 ||
        !edit ||
        edit.rangeOffset !== end ||
        edit.rangeLength ||
        !(kind === 'value'
          ? valuePrefix(edit.text)
          : isMarkupCompletionName(edit.text, 'continuation'))
      ) {
        this.cancel();
        return;
      }
      delete this.ready;
      end += edit.text.length;
      clearTimeout(timer);
      query?.abort();
      schedule();
    });
    let waitingForCaret: (() => void) | undefined;
    const schedule = () => {
      waitingForCaret = undefined;
      const position = end;
      const run = () => {
        clearTimeout(timer);
        waitingForCaret = undefined;
        void check()
          .catch(() => {})
          .finally(() => {
            if (this.pending === pending && position === end && !this.ready)
              this.cancel();
          });
      };
      // Coalesce a short burst. The editor can report the new text before
      // its selection. In that case the selection event starts the request.
      timer = setTimeout(
        () => {
          if (atEnd()) run();
          else {
            waitingForCaret = run;
            timer = setTimeout(() => this.cancel(), 1000);
          }
        },
        end === start ? 32 : 8
      );
    };

    const moved = window.onDidChangeTextEditorSelection((event) => {
      if (event.textEditor !== editor) return;
      if (!atEnd()) this.cancel();
      else waitingForCaret?.();
    });
    const switched = window.onDidChangeActiveTextEditor(() => this.cancel());
    const pending: Pending = {
      fallbackAt(doc, offset) {
        return (
          (kind === 'value' || (kind === 'toggle' && end === start)) &&
          doc === document &&
          offset === end
        );
      },
      dispose() {
        clearTimeout(timer);
        changes.dispose();
        moved.dispose();
        switched.dispose();
        query?.abort();
      },
    };
    this.pending = pending;
    if (initialEnd > start || kind !== 'tag') schedule();
    // Typing the prefix itself cancels the original request in VS Code.
    return () => {
      if (this.pending === pending && end === start) this.cancel();
    };
  }
}
