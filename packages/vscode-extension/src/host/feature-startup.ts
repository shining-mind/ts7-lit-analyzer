import {SyntaxKind as Kind} from 'typescript/ast';
import {createScanner} from 'typescript/ast/scanner';
import {
  EventEmitter,
  TabInputText,
  window,
  workspace,
  type CancellationToken,
  type TextDocument,
} from 'vscode';
import type {EditorAnalysisCoordinator} from './coordinator.js';
import type {ProjectRuntime} from './project-runtime.js';
import type {
  StartupMarkup,
  StartupMarkupQuery,
} from '@ts7-lit-analyzer/analyzer-core/server';

type Owner = EditorAnalysisCoordinator | undefined;
interface Admission {
  owner: EditorAnalysisCoordinator;
  markup?: StartupMarkup;
}

/** A document's first accepted publication can span multiple attempts if
 * another restored tab joins the same project during its first acquisition. */
export class FirstPublication {
  private readonly pending = new Set<string>();
  private readonly changes = new EventEmitter<void>();
  readonly changed = this.changes.event;

  has(uri: string) {
    return this.pending.has(uri);
  }

  open(uri: string) {
    this.pending.add(uri);
    this.changes.fire();
  }

  scheduled(runtime: ProjectRuntime) {
    if (
      this.pending.size &&
      runtime.openFiles.values().some((uri) => this.pending.has(uri))
    )
      this.changes.fire();
  }

  associated(uri: string) {
    if (this.pending.has(uri)) this.changes.fire();
  }

  close(uri: string) {
    if (this.pending.delete(uri)) this.changes.fire();
  }

  settled(runtime: ProjectRuntime, revision: number) {
    if (!this.pending.size || runtime.revision !== revision) return;
    let changed = false;
    for (const uri of runtime.openFiles) {
      if (this.pending.delete(uri)) changed = true;
    }
    if (changed) this.changes.fire();
  }

  dispose() {
    this.pending.clear();
    this.changes.fire();
    this.changes.dispose();
  }
}

// Only on the first request before a verified template range exists. The
// standalone scanner distinguishes text from substitutions, including nested
// templates. It cannot establish that a tag is Lit or authorize a result.
function possibleMarkup(document: TextDocument, offset: number) {
  const text = document.getText();
  if (
    text.lastIndexOf('`', offset - 1) < 0 ||
    text.lastIndexOf('<', offset - 1) < 0
  )
    return false;
  const scanner = createScanner(true, undefined, text);
  const stack: {braces: number; markup: boolean}[] = [];
  while (scanner.getTokenEnd() < offset) {
    let token = scanner.scan();
    if (token === Kind.EndOfFile || scanner.getTokenStart() >= offset)
      return false;
    const frame = stack.at(-1);
    let markup = false;
    if (frame && token === Kind.OpenBraceToken) frame.braces++;
    else if (frame && token === Kind.CloseBraceToken) {
      if (frame.braces) {
        frame.braces--;
        continue;
      }
      stack.pop();
      markup = frame.markup;
      token = scanner.reScanTemplateToken(true);
    }
    const head = token === Kind.TemplateHead || token === Kind.TemplateMiddle;
    if (
      !head &&
      token !== Kind.NoSubstitutionTemplateLiteral &&
      token !== Kind.TemplateTail
    )
      continue;
    const end =
      scanner.getTokenEnd() - (scanner.isUnterminated() ? 0 : head ? 2 : 1);
    markup ||= text
      .slice(scanner.getTokenStart() + 1, Math.min(end, offset))
      .includes('<');
    if (offset <= end) return markup;
    if (head) stack.push({braces: 0, markup});
  }
  return false;
}

/** Observe connection, tracking and first publication. A request cannot
 * open a document, initiate a connection or authorize a provider result.
 * It can promote an eligible pending edit, as on the warm path. */
export class FeatureStartup {
  private pending = false;
  private generation = Symbol();

  get session() {
    return this.generation;
  }

  private readonly connections = new EventEmitter<'ready' | 'reset'>();
  private readonly current: () => Owner;

  constructor(current: () => Owner) {
    this.current = current;
  }

  connecting() {
    this.reset();
    this.pending = true;
  }

  ready() {
    this.pending = false;
    this.connections.fire('ready');
  }

  reset() {
    this.generation = Symbol();
    this.pending = false;
    this.connections.fire('reset');
  }

  dispose() {
    this.reset();
    this.connections.dispose();
  }

  owner(document: TextDocument, offset: number, token: CancellationToken) {
    const admission = this.admit(document, offset, token);
    return admission instanceof Promise
      ? admission.then((value) => value?.owner)
      : admission?.owner;
  }

  admit(
    document: TextDocument,
    offset: number,
    token: CancellationToken,
    kind?: StartupMarkup['kind']
  ): Admission | Promise<Admission | undefined> | undefined {
    const owner = this.current();
    if (!this.pending && !owner?.starting(document)) return owner && {owner};
    if (
      token.isCancellationRequested ||
      document.isClosed ||
      offset <= 0 ||
      !possibleMarkup(document, offset)
    )
      return;
    return this.wait(document, offset, token, kind);
  }

  private wait(
    document: TextDocument,
    offset: number,
    token: CancellationToken,
    kind: StartupMarkup['kind'] | undefined
  ): Promise<Admission | undefined> {
    const version = document.version;
    const result = Promise.withResolvers<Admission | undefined>();
    const controller = new AbortController();
    const cancel = () => result.resolve(undefined);
    const key = document.uri.toString(true);
    let joined: EditorAnalysisCoordinator | undefined;
    let project: ProjectRuntime | undefined;
    let attempted: StartupMarkupQuery | undefined;
    const check = () => {
      const owner = this.current();
      if (
        !owner ||
        (joined && joined !== owner) ||
        document.isClosed ||
        document.version !== version ||
        token.isCancellationRequested
      ) {
        cancel();
        return;
      }
      if (!joined) {
        joined = owner;
        subscriptions.push(owner.firstPublication.changed(check));
      }
      const current = owner.initialOwner(document.uri);
      if (project && current !== project) {
        cancel();
        return;
      }
      project = current;
      if (!owner.starting(document)) {
        result.resolve({owner});
        return;
      }
      if (project?.pending && !project.pending.due)
        owner.promoteInitial(document, project);
      const initial = project?.startupMarkup;
      if (!kind || !initial || attempted === initial || project?.deferred)
        return;
      attempted = initial;
      void initial(document.fileName, offset, kind, controller.signal).then(
        (markup) => {
          if (
            markup?.current() &&
            project?.startupMarkup === initial &&
            this.current() === owner &&
            !document.isClosed &&
            version === document.version &&
            !token.isCancellationRequested
          ) {
            result.resolve({owner, markup});
          }
        },
        () => {
          // A failed provisional query leaves the ordinary startup wait active.
        }
      );
    };
    // A native extension may never announce a usable SDK. Do not hold
    // VS Code's other language providers indefinitely in that case.
    const timeout = setTimeout(cancel, 5000);
    const subscriptions = [
      token.onCancellationRequested(cancel),
      this.connections.event((state) =>
        state === 'ready' ? check() : cancel()
      ),
      workspace.onDidCloseTextDocument((doc) => {
        if (doc === document) cancel();
      }),
      workspace.onDidChangeTextDocument((event) => {
        if (event.document === document && document.version !== version)
          cancel();
      }),
      window.tabGroups.onDidChangeTabs(({closed}) => {
        const matches = (tab: (typeof closed)[number]) =>
          tab.input instanceof TabInputText &&
          tab.input.uri.toString(true) === key;
        if (
          closed.some(matches) &&
          !window.tabGroups.all.some((group) => group.tabs.some(matches))
        )
          cancel();
      }),
    ];
    if (!this.pending) check();
    return result.promise
      .then((answer) => {
        if (!answer?.markup) controller.abort();
        return answer;
      })
      .finally(() => {
        clearTimeout(timeout);
        for (const subscription of subscriptions) subscription.dispose();
      });
  }
}
