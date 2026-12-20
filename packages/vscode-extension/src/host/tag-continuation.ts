import type {MarkupCompletion} from '@ts7-lit-analyzer/analyzer-core';
import {
  commands,
  window,
  workspace,
  type TextDocument,
  type Disposable,
} from 'vscode';
import type {EditorAnalysisCoordinator} from './coordinator.js';

/** Continue a superseded '<' trigger only while the same opening name grows. */
export class TagContinuation implements Disposable {
  private pending?: Disposable;
  private ready?: (
    document: TextDocument,
    offset: number
  ) => readonly MarkupCompletion[] | undefined;

  take(document: TextDocument, offset: number) {
    const items = this.ready?.(document, offset);
    if (items) this.cancel();
    return items;
  }

  cancel() {
    this.pending?.dispose();
    delete this.pending;
    delete this.ready;
  }

  dispose() {
    this.cancel();
  }

  track(
    document: TextDocument,
    start: number,
    current: () => EditorAnalysisCoordinator | undefined
  ) {
    const editor = window.activeTextEditor;
    const owner = current();
    if (!editor || editor.document !== document || !owner) return;
    const enabled = () =>
      workspace
        .getConfiguration('editor', document)
        .get<boolean>('suggestOnTriggerCharacters', true);
    this.cancel();
    if (!enabled()) return;
    let end = start;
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
      const result = await owner.feature(
        document.uri,
        version,
        controller.signal,
        async (project, signal) => {
          const items = await project.templates.complete(
            document.fileName,
            offset,
            {signal}
          );
          if (
            items.some(
              (item) => item.kind === 'tag' && item.range.start === start
            )
          ) {
            return {items, valid: owner.featureGuard(document.uri)};
          }
          return undefined;
        }
      );
      if (
        result &&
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
        await commands.executeCommand('editor.action.triggerSuggest');
      }
    };
    const changes = workspace.onDidChangeTextDocument((event) => {
      if (event.document !== document || !event.contentChanges.length) return;
      const [edit] = event.contentChanges;
      if (
        event.contentChanges.length !== 1 ||
        !edit ||
        edit.rangeOffset !== end ||
        edit.rangeLength ||
        !/^[a-zA-Z0-9:-]+$/.test(edit.text)
      ) {
        this.cancel();
        return;
      }
      delete this.ready;
      end += edit.text.length;
      clearTimeout(timer);
      query?.abort();
      const position = end;
      timer = setTimeout(() => {
        void check()
          .catch(() => {})
          .finally(() => {
            if (this.pending === pending && position === end && !this.ready)
              this.cancel();
          });
      }, 80);
    });
    const moved = window.onDidChangeTextEditorSelection((event) => {
      if (event.textEditor === editor && !atEnd()) {
        this.cancel();
      }
    });
    const switched = window.onDidChangeActiveTextEditor(() => this.cancel());
    const pending = {
      dispose() {
        clearTimeout(timer);
        changes.dispose();
        moved.dispose();
        switched.dispose();
        query?.abort();
      },
    };
    this.pending = pending;
    // Typing the prefix itself cancels the original request in VS Code.
    return () => {
      if (this.pending === pending && end === start) this.cancel();
    };
  }
}
