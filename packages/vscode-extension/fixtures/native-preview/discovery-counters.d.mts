export type DiscoveryRecord = {
  declarationEvidence: {id: number};
  members: {memberName: string}[];
};
export type DiscoveryView = {
  byTagName(name: string): DiscoveryRecord | undefined;
};
export type DiscoveryCheckpoint = {
  sources: Record<
    string,
    {
      files: number;
      bytes: number;
      distinct: number;
      duplicates: number;
      nodes: number;
    }
  >;
  checkedFiles: string[];
  indexPasses: number;
  frameworkScans: number;
  frameworkFiles: number;
  provenanceFiles: number;
  referenceResolutions: number;
  indexFiles: number;
  client: {sourceFilesFetched: number};
  reusedRecords: number;
  recollections: number;
  records: Record<string, {reused: boolean; enriched: boolean}>;
  resolutionChecks: number;
  reusedProjectEdges: number;
  classCollections: number;
  publications: number;
};
export type DiscoveryConnection = {discoveryCheckpoint(): DiscoveryCheckpoint};
type CounterHooks = {
  ServerAnalysis: {
    prototype: {
      host: {connection: DiscoveryConnection};
      publish(run: object, view: DiscoveryView, accepted: string): string;
    };
  };
  SnapshotFactory: {
    prototype: {
      build(
        edge: object
      ): Promise<{graph: {modules: {dependencies: object[]}[]}}>;
    };
  };
  RegistrationIndex: {
    prototype: {refresh(context: {sourceFiles: object[]}): void};
  };
  ComponentCollector: {
    prototype: {collectClass(target: DiscoveryRecord): void};
  };
  Program: {
    prototype: {
      getResolvedModule(): void;
      getResolvedModuleFromModuleSpecifier(): void;
    };
  };
  API: {prototype: {getCurrentLanguageServerSnapshot(): void}};
  TimingCollector: {
    prototype: {
      record(): void;
      getInfo(): {
        totals: {
          requestCount: number;
          bytesSent: number;
          bytesReceived: number;
          sourceFilesFetched: number;
          nodesMaterialized: number;
        };
      };
    };
  };
  TemplateAnalysisSessionImpl: {
    prototype: {checkFile(source: {fileName: string}): void};
  };
};
export function observeDiscovery(
  hooks: CounterHooks
): (name: string, bytes?: number) => void;
