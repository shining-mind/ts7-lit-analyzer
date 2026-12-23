import {setImmediate as nextTurn} from 'node:timers/promises';
import type {Project} from 'typescript/async';
import {
  collectManifestDocumentation,
  extractTaggedTemplates,
  forgetTaggedTemplateExtraction,
  ManifestReadBudget,
  type SuppliedProgram,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {TemplateLanguages} from '../template/language.js';
import {
  createExpressionMarkers,
  parseLitTemplate,
} from '../template/lit-document.js';
import {buildVirtualTemplate} from '../template/source-map.js';
import {markupLocation, markupPosition} from '../template/markup-position.js';
import {
  completeManifestMarkup,
  manifestMarkupHover,
} from '../template/markup-features.js';
import type {StartupMarkup} from './types.js';

type ManifestInput = NonNullable<
  Awaited<ReturnType<typeof collectManifestDocumentation>>
>;

/** Provisional input for the project's component entries, scoped to one lease. */
export class StartupDocumentation {
  private readonly inputs = new Map<string, ManifestInput>();
  private readonly languages: TemplateLanguages;
  private readonly acquired: SuppliedProgram;
  private readonly active: () => boolean;
  private readonly beforeDiscovery: () => boolean;
  private readonly announce: (inputs: {
    metadataFiles: string[];
    resolutionFiles: string[];
  }) => boolean;
  private readonly reads: Promise<void>;
  private readonly reading = new Map<string, Promise<void>>();
  private readonly extractedFiles = new Set<string>();
  private readonly budget = new ManifestReadBudget();
  private readonly pending = new Set<Promise<unknown>>();
  private observations = {
    metadataFiles: [] as string[],
    resolutionFiles: [] as string[],
  };
  private disposed = false;

  constructor(options: {
    acquired: SuppliedProgram;
    languages?: TemplateLanguages;
    previous?: StartupDocumentation;
    reuseRoutes?: boolean;
    files: ReadonlyMap<string, string>;
    active(): boolean;
    beforeDiscovery(): boolean;
    announce(inputs: {
      metadataFiles: string[];
      resolutionFiles: string[];
    }): boolean;
  }) {
    this.acquired = options.acquired;
    this.languages = options.languages ?? new TemplateLanguages({});
    this.active = options.active;
    this.beforeDiscovery = options.beforeDiscovery;
    this.announce = options.announce;
    if (options.reuseRoutes && options.previous) {
      for (const file of options.files.keys()) {
        const input = options.previous.inputs.get(file);
        if (input) this.inputs.set(file, input);
      }
      this.observations = options.previous.observations;
      this.reads = Promise.resolve();
      return;
    }
    let tail = nextTurn();
    for (const [file, workspace] of options.files) {
      tail = tail.then(() =>
        this.load(file, workspace, options.previous?.inputs.get(file))
      );
      this.reading.set(file, tail);
    }
    this.reads = tail.finally(() => this.reading.clear());
  }

  private async load(
    file: string,
    workspace: string,
    previous: ManifestInput | undefined
  ) {
    // Let native analysis proceed independently of file reads and parsing.
    if (!this.isActive()) return;
    try {
      const input = await collectManifestDocumentation(
        this.acquired.project,
        file,
        this.acquired.metadataOverlays ?? new Map(),
        {},
        previous,
        workspace,
        this.budget
      );
      if (!input || !this.isActive()) return;
      this.inputs.set(file, input);
      const observed = {
        metadataFiles: [
          ...new Set(
            [...this.inputs.values()].flatMap((data) => data.metadataFiles)
          ),
        ],
        resolutionFiles: [
          ...new Set(
            [...this.inputs.values()].flatMap((data) => data.resolutionFiles)
          ),
        ],
      };
      if (this.announce(observed) && this.current(input))
        this.observations = observed;
      else this.inputs.delete(file);
    } catch {
      // Optional documentation must not block verified analysis.
    }
  }

  watched(project: Project) {
    return project === this.acquired.project ? this.observations : undefined;
  }

  settled() {
    return this.reads;
  }

  hasNoManifest() {
    return this.reading.size === 0 && this.inputs.size === 0;
  }

  forFile(project: Project, file: string) {
    const input = this.inputs.get(file);
    if (!input?.documentation.length) return;
    const current = () =>
      project === this.acquired.project &&
      this.inputs.get(file) === input &&
      this.isActive() &&
      this.current(input);
    return current() ? {records: input.documentation, current} : undefined;
  }

  query(
    file: string,
    offset: number,
    kind: StartupMarkup['kind'],
    signal: AbortSignal
  ): Promise<StartupMarkup | undefined> {
    const request = this.read(file, offset, kind, signal);
    this.pending.add(request);
    const release = () => this.pending.delete(request);
    void request.then(release, release);
    return request;
  }

  private async read(
    file: string,
    offset: number,
    kind: StartupMarkup['kind'],
    signal: AbortSignal
  ): Promise<StartupMarkup | undefined> {
    await this.reading.get(file);
    const input = this.inputs.get(file);
    const current = () =>
      !signal.aborted &&
      this.isActive() &&
      this.beforeDiscovery() &&
      this.inputs.get(file) === input &&
      !!input &&
      this.current(input);
    if (!input?.documentation.length || !current()) return;
    const {snapshot, project} = this.acquired;
    this.extractedFiles.add(file);
    const templates = await extractTaggedTemplates({
      program: project.program,
      project: {id: project.id, currentDirectory: project.currentDirectory},
      snapshotId: String(snapshot.id),
      fileName: file,
      retainForDiscovery: true,
    });
    if (!current()) return;
    const template = templates
      .filter(({range}) => range.start <= offset && offset < range.end)
      .sort((a, b) => b.range.start - a.range.start)[0];
    if (!template || this.languages.select(template.tag) !== 'html') return;
    const {text, mappings, issues} = buildVirtualTemplate(
      template,
      createExpressionMarkers(template)
    );
    // A component outside the SVG subtree can still receive early names.
    const position = /<svg[\s/>]/i.test(text)
      ? markupPosition({documents: [parseLitTemplate(template)]}, offset, kind)
      : markupLocation({virtualText: text, mappings, issues}, offset, kind);
    if (position && 'namespace' in position && position.namespace === 'svg') {
      return;
    }
    if (!position) return;
    if (kind === 'hover') {
      const hover = manifestMarkupHover(position, input.documentation);
      if (hover) return {kind, hover, current};
    } else {
      const items = completeManifestMarkup(
        position,
        offset,
        input.documentation
      );
      if (items.length) return {kind, items, current};
    }
    return undefined;
  }

  private isActive() {
    if (this.disposed || !this.active()) return false;
    try {
      this.acquired.assertCurrent?.();
      return true;
    } catch {
      return false;
    }
  }

  private current(input: ManifestInput) {
    return input.current(this.acquired.metadataOverlays);
  }

  async dispose() {
    this.disposed = true;
    for (const file of this.extractedFiles)
      forgetTaggedTemplateExtraction(this.acquired.project.program, file);
    this.extractedFiles.clear();
    this.inputs.clear();
    await Promise.allSettled([this.reads, ...this.pending]);
  }
}
