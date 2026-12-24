import type {
  DatasetProfile,
  Step,
  PlannedStep,
  UserDecision,
  StepResult,
  Session,
  ChatMessage,
  AIProvider,
  MemoryStats,
  PromptPatch,
  ChatContextSnippet,
  LibraryStep,
  AppView,
  GoalMode,
  RegenerateResult,
  PlanMode,
  RecommendedAlgorithm,
  DatasetAlgorithmCandidate,
  CustomStepAnalysisResult,
  ObjectiveSpec,
} from '../../types'
import type {
  ActivePathRevalidation,
  ActiveProjectInput,
  ActivePathTrust,
  ArtifactSnapshotLease,
  ExportReconciliation,
  ExportSnapshot,
  FileFingerprint,
  PersistedProjectPayload,
} from './projectPersistence.types'
import type { AlgorithmChangeContext } from '../../features/objective/algorithmChange.service'
import type { DatasetAccessMode } from '../../features/dataset-access/datasetAccess.types'

export interface AlgorithmChangeSlice {
  isApplyingAlgorithmChange: boolean
  applyAlgorithmDraft: (spec: ObjectiveSpec, context: AlgorithmChangeContext, confirmed: boolean) => Promise<boolean>
}

export type InterviewPhase = 'interview' | 'algorithm_selection' | 'done'

export interface NavigationSlice {
  currentView: AppView
  setView: (view: AppView) => void
}

export interface DatasetSlice {
  pendingDatasetReview: import('../../features/dataset-access/datasetReview').DatasetReview | null
  isNewReviewedImport: boolean
  confirmDatasetReview: (selected: number[]) => Promise<void>
  cancelDatasetReview: () => void
  csvPath: string | null
  datasetProfile: DatasetProfile | null
  datasetAccessMode: DatasetAccessMode | null
  isDatasetAccessModalOpen: boolean
  targetColumn: string | null
  targetColumns: string[]
  objective: string
  objectiveSpec: ObjectiveSpec | null
  isInterviewDone: boolean
  interviewPhase: InterviewPhase
  goalMode: GoalMode | null
  objectiveExplanation: string | null
  isInterpretingObjective: boolean
  isPlanningPreview: boolean
  previewPlan: PlannedStep[]
  previewPlanContext: AlgorithmChangeContext | null
  planningPreviewError: string | null
  setTargetColumn: (col: string) => void
  setObjective: (val: string) => void
  setObjectiveSpec: (spec: ObjectiveSpec | null) => void
  setIsInterviewDone: (done: boolean) => void
  setInterviewPhase: (phase: InterviewPhase) => void
  uploadCSV: (path: string) => Promise<void>
  resetWorkspaceState: () => void
  saveDatasetAccessMode: (mode: DatasetAccessMode) => Promise<void>
  setDatasetAccessModalOpen: (open: boolean) => void
  interpretObjective: (objective: string) => Promise<void>
  buildPreviewPlan: (spec?: ObjectiveSpec) => Promise<void>
  confirmPreviewPlan: () => Promise<void>
}

export interface SessionSlice {
  currentSession: Session | null
  sessionsList: Session[]
  resetPipeline: () => Promise<void>
  fetchSessionsList: () => Promise<void>
  loadSession: (sessionId: string, fromProjectImport?: boolean) => Promise<boolean>
}

export interface AlgorithmSlice {
  algorithm: string | null
  planMode: PlanMode
  trainingMode: 'single' | 'multi'
  multiModelCandidates: string[]
  algorithmRecommendation: RecommendedAlgorithm | null
  datasetAlgorithmCandidates: DatasetAlgorithmCandidate[]
  algorithmValidationResult: string | null
  isValidatingAlgorithm: boolean
  isRecommendingAlgorithm: boolean
  userOverrodeWarning: boolean
  isAlgorithmLocked: boolean
  setPlanMode: (mode: PlanMode) => void
  setTrainingMode: (mode: 'single' | 'multi') => void
  setMultiModelCandidates: (candidates: string[]) => void
  setSelectedAlgorithm: (algo: string | null) => void
  recommendAlgorithm: () => Promise<string | null>
  fetchDatasetAlgorithms: () => Promise<void>
  validateAlgorithm: (algo: string) => Promise<boolean>
  overrideWarning: () => void
  lockAlgorithm: () => void
  unlockAlgorithm: () => void
}

export interface StepSlice {
  steps: Step[]
  plannedSteps: PlannedStep[]
  activeStepId: string | null
  isLoading: boolean
  loadingMessage: string | null
  setLoading: (isLoading: boolean, message?: string | null) => void
  error: string | null
  regeneratingStepIds: string[]
  cancellingStepIds: string[]
  customStepReview: { stepId: string; stepName: string; result: CustomStepAnalysisResult } | null
  clearError: () => void
  planPipeline: (targetColumns: string[], objective: string) => Promise<void>
  setPlannedSteps: (steps: PlannedStep[]) => void
  updateStepResult: (stepId: string, result: StepResult) => void
  updateStepDecision: (stepId: string, decision: UserDecision) => void
  runStep: (stepId: string, stepType: string) => Promise<StepResult | null>
  resetSessionKernel: () => Promise<boolean>
  approveStep: (stepId: string) => Promise<void>
  skipStep: (stepId: string) => Promise<void>
  rerunStepAndCascade: (stepId: string) => Promise<void>
  runAllSteps: () => Promise<void>
  stopPipeline: () => void
  cancelStepExecution: (stepId: string) => Promise<void>
  insertStep: (stepData: { step_type: string; step_name: string; target_position: number; generated_script?: string; reason?: string }) => Promise<PlannedStep | null>
  deleteStep: (stepId: string) => Promise<void>
  addCustomStep: (name: string, mode: 'custom' | 'ai_generate', instruction?: string, targetPosition?: number) => Promise<void>
  analyzeCustomStep: (stepId: string, stepName: string, script: string, instruction?: string) => Promise<CustomStepAnalysisResult | null>
  saveStepScript: (stepId: string, script: string) => Promise<void>
  saveCustomStepScript: (stepId: string, script: string) => Promise<void>
  clearCustomStepReview: () => void
  regenerateStep: (
    stepId: string,
    stepType: string,
    technique: string,
    instruction?: string,
    parameters?: Record<string, unknown>
  ) => Promise<RegenerateResult | null>
}

export interface ChatSlice {
  chatHistory: ChatMessage[]
  isSendingChat: boolean
  setChatHistory: (history: ChatMessage[]) => void
  sendChat: (message: string, automaticStepId?: string, targetStepId?: string) => Promise<void>
  applyChatCodeToStep: (stepId: string, script: string) => Promise<{ success: boolean; error?: string }>
}

export interface ProviderSlice {
  provider: AIProvider
  setProvider: (provider: AIProvider) => void
}

export interface MemorySlice {
  memoryStats: MemoryStats | null
  librarySteps: LibraryStep[]
  pendingPatches: PromptPatch[]
  activeChatContexts: ChatContextSnippet[]
  isPatchModalOpen: boolean
  loadMemoryStats: () => Promise<void>
  fetchLibrarySteps: () => Promise<void>
  deleteLibraryStep: (id: number) => Promise<void>
  fetchPendingPatches: () => Promise<void>
  reviewPromptPatch: (patchId: number, approved: boolean) => Promise<void>
  fetchChatContexts: (keywords?: string[]) => Promise<void>
  clearMemory: (memoryType: string) => Promise<void>
  deleteChatContext: (contextKey: string) => Promise<void>
  setPatchModalOpen: (open: boolean) => void
}

export interface ProjectPersistenceSlice {
  projectGeneration: number
  revision: number
  exportedRevision: number | null
  requiresResave: boolean
  dirty: boolean
  activePath: string | null
  activeFingerprint: FileFingerprint | null
  activePathTrust: ActivePathTrust
  schemaVersion: string
  persistedPayload: PersistedProjectPayload
  artifactSnapshotLease: ArtifactSnapshotLease | null
  replaceActiveProject: (project: ActiveProjectInput) => void
  beginNewProject: () => void
  recordPersistedMutation: () => void
  setProjectPayload: (payload: PersistedProjectPayload) => void
  setArtifactSnapshotLease: (lease: ArtifactSnapshotLease | null) => void
  setRequiresResave: (requiresResave: boolean) => void
  createExportSnapshot: () => ExportSnapshot
  reconcileExportResult: (snapshot: ExportSnapshot, result: ExportReconciliation) => boolean
  applyActivePathRevalidation: (result: ActivePathRevalidation) => void
}

export type PipelineStore = NavigationSlice &
  AlgorithmChangeSlice &
  DatasetSlice &
  SessionSlice &
  AlgorithmSlice &
  StepSlice &
  ChatSlice &
  ProviderSlice &
  MemorySlice &
  ProjectPersistenceSlice
