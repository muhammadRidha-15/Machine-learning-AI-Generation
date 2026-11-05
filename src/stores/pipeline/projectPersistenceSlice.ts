import type { StateCreator } from "zustand";
import type {
  ActivePathRevalidation,
  ActiveProjectInput,
  ActivePathTrust,
  ArtifactDescriptor,
  ExportReconciliation,
  ExportSnapshot,
  PersistedProjectPayload,
} from "./projectPersistence.types";
import type { PipelineStore, ProjectPersistenceSlice } from "./types";

const EMPTY_PAYLOAD: PersistedProjectPayload = {
  projectMetadata: { projectId: "", displayName: null },
  datasets: [],
  pipelines: [],
  scripts: [],
  executionResults: [],
  artifacts: [],
  jupyter: { replayManifest: null, checkpoints: [] },
};

const calculateDirty = (
  revision: number,
  exportedRevision: number | null,
  requiresResave: boolean,
) => {
  // A project that has never been exported is only dirty once something has
  // actually been persisted; an untouched empty workspace must stay clean.
  if (exportedRevision === null) return revision > 0 || requiresResave;
  return exportedRevision !== revision || requiresResave;
};

const cloneArtifact = (artifact: ArtifactDescriptor): ArtifactDescriptor => ({
  ...artifact,
});

const clonePayload = (
  payload: PersistedProjectPayload,
): PersistedProjectPayload => ({
  projectMetadata: { ...payload.projectMetadata },
  datasets: payload.datasets.map((dataset) => ({ ...dataset })),
  pipelines: payload.pipelines.map((pipeline) => ({
    ...pipeline,
    stepIds: [...pipeline.stepIds],
  })),
  scripts: payload.scripts.map((script) => ({ ...script })),
  executionResults: payload.executionResults.map((result) => ({ ...result })),
  artifacts: payload.artifacts.map(cloneArtifact),
  jupyter: {
    replayManifest: payload.jupyter.replayManifest
      ? {
          ...payload.jupyter.replayManifest,
          replayOrder: [...payload.jupyter.replayManifest.replayOrder],
        }
      : null,
    checkpoints: payload.jupyter.checkpoints.map(cloneArtifact),
  },
});

const freezeSnapshotPayload = (
  payload: PersistedProjectPayload,
): PersistedProjectPayload => {
  const snapshot = clonePayload(payload);
  snapshot.datasets.forEach(Object.freeze);
  snapshot.pipelines.forEach((pipeline) => {
    Object.freeze(pipeline.stepIds);
    Object.freeze(pipeline);
  });
  snapshot.scripts.forEach(Object.freeze);
  snapshot.executionResults.forEach(Object.freeze);
  snapshot.artifacts.forEach(Object.freeze);
  snapshot.jupyter.checkpoints.forEach(Object.freeze);
  if (snapshot.jupyter.replayManifest) {
    Object.freeze(snapshot.jupyter.replayManifest.replayOrder);
    Object.freeze(snapshot.jupyter.replayManifest);
  }
  Object.freeze(snapshot.projectMetadata);
  Object.freeze(snapshot.jupyter.checkpoints);
  Object.freeze(snapshot.jupyter);
  Object.freeze(snapshot.datasets);
  Object.freeze(snapshot.pipelines);
  Object.freeze(snapshot.scripts);
  Object.freeze(snapshot.executionResults);
  Object.freeze(snapshot.artifacts);
  return Object.freeze(snapshot);
};

const createInitialProjectState = () => ({
  projectGeneration: 0,
  revision: 0,
  exportedRevision: null,
  requiresResave: false,
  dirty: false,
  activePath: null,
  activeFingerprint: null,
  activePathTrust: "none" as ActivePathTrust,
  schemaVersion: "",
  persistedPayload: clonePayload(EMPTY_PAYLOAD),
  artifactSnapshotLease: null,
});

export const createProjectPersistenceSlice: StateCreator<
  PipelineStore,
  [],
  [],
  ProjectPersistenceSlice
> = (set, get) => ({
  ...createInitialProjectState(),

  replaceActiveProject: (project: ActiveProjectInput) => {
    const projectGeneration = get().projectGeneration + 1;
    const requiresResave = project.requiresResave ?? false;
    set({
      projectGeneration,
      revision: project.revision,
      exportedRevision: project.exportedRevision,
      requiresResave,
      dirty: calculateDirty(
        project.revision,
        project.exportedRevision,
        requiresResave,
      ),
      activePath: project.activePath,
      activeFingerprint: project.activeFingerprint
        ? { ...project.activeFingerprint }
        : null,
      activePathTrust: project.activePathTrust,
      schemaVersion: project.schemaVersion,
      persistedPayload: clonePayload(project.payload),
      artifactSnapshotLease: null,
    });
  },

  beginNewProject: () => {
    const state = createInitialProjectState();
    set({ ...state, projectGeneration: get().projectGeneration + 1 });
  },

  recordPersistedMutation: () => {
    const revision = get().revision + 1;
    set((state) => ({
      revision,
      dirty: calculateDirty(
        revision,
        state.exportedRevision,
        state.requiresResave,
      ),
    }));
  },

  setProjectPayload: (payload) => {
    const revision = get().revision + 1;
    set((state) => ({
      persistedPayload: clonePayload(payload),
      revision,
      dirty: calculateDirty(
        revision,
        state.exportedRevision,
        state.requiresResave,
      ),
    }));
  },

  setArtifactSnapshotLease: (artifactSnapshotLease) =>
    set({
      artifactSnapshotLease: artifactSnapshotLease
        ? {
            ...artifactSnapshotLease,
            artifactIds: [...artifactSnapshotLease.artifactIds],
          }
        : null,
    }),

  setRequiresResave: (requiresResave) => {
    set((state) => ({
      requiresResave,
      dirty: calculateDirty(
        state.revision,
        state.exportedRevision,
        requiresResave,
      ),
    }));
  },

  createExportSnapshot: (): ExportSnapshot => {
    const state = get();
    const snapshot: ExportSnapshot = {
      projectGeneration: state.projectGeneration,
      revision: state.revision,
      schemaVersion: state.schemaVersion,
      payload: freezeSnapshotPayload(state.persistedPayload),
      artifactLease: state.artifactSnapshotLease
        ? Object.freeze({
            ...state.artifactSnapshotLease,
            artifactIds: Object.freeze([
              ...state.artifactSnapshotLease.artifactIds,
            ]),
          })
        : null,
    };
    return Object.freeze(snapshot);
  },

  reconcileExportResult: (
    snapshot: ExportSnapshot,
    result: ExportReconciliation,
  ) => {
    const state = get();
    if (snapshot.projectGeneration !== state.projectGeneration) return false;

    if (result.status === "published-unverified") {
      const activePathTrust: ActivePathTrust = state.activePath
        ? "untrusted"
        : "none";
      set({ activePathTrust, activeFingerprint: null });
      return true;
    }

    const requiresResave =
      snapshot.revision !== state.revision ? state.requiresResave : false;
    set({
      exportedRevision: snapshot.revision,
      requiresResave,
      dirty: calculateDirty(state.revision, snapshot.revision, requiresResave),
      activePath: result.activePath,
      activeFingerprint: result.exportedFingerprint
        ? { ...result.exportedFingerprint }
        : null,
      activePathTrust:
        result.activePath && result.exportedFingerprint ? "trusted" : "none",
      schemaVersion: result.schemaVersion ?? state.schemaVersion,
    });
    return true;
  },

  applyActivePathRevalidation: ({
    trust,
    fingerprint,
  }: ActivePathRevalidation) => {
    set({
      activePathTrust: trust,
      activeFingerprint:
        trust === "trusted" && fingerprint ? { ...fingerprint } : null,
    });
  },
});
