export type ActivePathTrust = "none" | "trusted" | "untrusted" | "missing";

export interface FileFingerprint {
  fileSize: number;
  modifiedAtMs: number;
  fileIdentity: string | null;
  contentHash: string;
  objectKind: "regular-file";
}

export interface ArtifactDescriptor {
  artifactId: string;
  archivePath: string;
  contentHash: string;
  byteSize: number;
  kind: string;
}

export interface ArtifactSnapshotLease {
  leaseId: string;
  artifactIds: readonly string[];
  revision: number;
}

export interface ProjectMetadataDescriptor {
  projectId: string;
  displayName: string | null;
}

export interface PersistedDatasetDescriptor {
  datasetId: string;
  archivePath: string;
  contentHash: string;
}

export interface PersistedPipelineDescriptor {
  pipelineId: string;
  stepIds: string[];
}

export interface PersistedScriptDescriptor {
  scriptId: string;
  stepId: string;
  contentHash: string;
}

export interface PersistedExecutionResultDescriptor {
  stepId: string;
  resultArtifactId: string | null;
}

export interface JupyterReplayManifestDescriptor {
  manifestVersion: number;
  contentHash: string;
  replayOrder: string[];
}

export interface JupyterPersistedState {
  replayManifest: JupyterReplayManifestDescriptor | null;
  checkpoints: ArtifactDescriptor[];
}

export interface PersistedProjectPayload {
  projectMetadata: ProjectMetadataDescriptor;
  datasets: PersistedDatasetDescriptor[];
  pipelines: PersistedPipelineDescriptor[];
  scripts: PersistedScriptDescriptor[];
  executionResults: PersistedExecutionResultDescriptor[];
  artifacts: ArtifactDescriptor[];
  jupyter: JupyterPersistedState;
}

export interface ExportSnapshot {
  projectGeneration: number;
  revision: number;
  schemaVersion: string;
  payload: PersistedProjectPayload;
  artifactLease: ArtifactSnapshotLease | null;
}

export interface ActiveProjectInput {
  payload: PersistedProjectPayload;
  schemaVersion: string;
  revision: number;
  exportedRevision: number | null;
  requiresResave?: boolean;
  activePath: string | null;
  activeFingerprint: FileFingerprint | null;
  activePathTrust: ActivePathTrust;
}

export interface ActivePathRevalidation {
  trust: ActivePathTrust;
  fingerprint: FileFingerprint | null;
}

export interface ExportReconciliation {
  status: "exported" | "published-unverified";
  activePath: string | null;
  exportedFingerprint: FileFingerprint | null;
  schemaVersion?: string;
}
