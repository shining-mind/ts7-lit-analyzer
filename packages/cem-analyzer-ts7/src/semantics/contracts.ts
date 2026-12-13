export interface SourceRange {
  start: number;
  end: number;
}

export interface ProjectIdentity {
  id: string;
  currentDirectory: string;
  configFileName?: string;
}

export interface SemanticReference {
  id: string;
  projectId: string;
  snapshotId: string;
}
