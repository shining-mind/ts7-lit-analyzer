import type {RegistryView} from '../registry.js';
import type {RegistrySession} from '../session.js';
import type {TemplateAnalysisResult} from './analysis.js';

interface History {
  view: WeakRef<RegistryView>;
  entries: Map<string, TemplateAnalysisResult>;
  last: TemplateAnalysisResult;
}

// Registry disposal releases even a caller-held session's strong references.
// Different template sessions can have different rule and language policies.
const owners = new WeakMap<RegistrySession, WeakMap<CurrentResults, History>>();

export function releaseResults(registry: RegistrySession) {
  owners.delete(registry);
}

export class CurrentResults {
  private readonly owner: RegistrySession;
  constructor(owner: RegistrySession) {
    this.owner = owner;
  }

  last() {
    return owners.get(this.owner)?.get(this)?.last;
  }

  get(file: string) {
    const history = owners.get(this.owner)?.get(this);
    if (!history || this.owner.current() !== history.view.deref()) {
      return;
    }
    const result = history.entries.get(file);
    if (result) {
      history.entries.delete(file);
      history.entries.set(file, result);
    }
    return result;
  }

  publish(view: RegistryView, results: readonly TemplateAnalysisResult[]) {
    let sessions = owners.get(this.owner);
    if (!sessions) {
      sessions = new WeakMap();
      owners.set(this.owner, sessions);
    }
    const previous = sessions.get(this);
    const entries =
      previous?.view.deref() === view
        ? previous.entries
        : new Map<string, TemplateAnalysisResult>();
    for (const result of results) {
      entries.delete(result.fileName);
      entries.set(result.fileName, result);
      if (entries.size > 16) {
        entries.delete(entries.keys().next().value!);
      }
    }

    sessions.set(this, {
      view: new WeakRef(view),
      entries,
      last: results.at(-1)!,
    });
  }
}
