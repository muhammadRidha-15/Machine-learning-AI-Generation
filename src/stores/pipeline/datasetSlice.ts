import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { DatasetProfile, ObjectiveResult, SecondaryFile } from '../../types'
import type { DatasetSlice, PipelineStore } from './types'

export const generateLoadDataScript = (primaryCsvPath: string | null, secondaryFiles: SecondaryFile[]) => {
  const cleanPrimary = (primaryCsvPath || '').replace(/\\/g, '/')
  let script = `import pandas as pd\n\ndf = pd.read_csv(r"${cleanPrimary}")\nprint(f"Dataset utama (df) berhasil di-load: {df.shape[0]} baris, {df.shape[1]} kolom")`
  secondaryFiles.forEach((file) => {
    const cleanSec = file.filePath.replace(/\\/g, '/')
    const varName = file.varName || 'df2'
    script += `\n\n# Load ${file.fileName} (${varName})\n${varName} = pd.read_csv(r"${cleanSec}")\nprint(f"Dataset sekunder (${varName}) berhasil di-load: {${varName}.shape[0]} baris, {${varName}.shape[1]} kolom")`
  })
  return script
}

export const createDatasetSlice: StateCreator<
  PipelineStore,
  [],
  [],
  DatasetSlice
> = (set, get) => ({
  csvPath: null,
  datasetProfile: null,
  secondaryFiles: [],
  selectedPreviewVar: 'df',
  setSelectedPreviewVar: (varName) => set({ selectedPreviewVar: varName }),
  targetColumn: null,
  targetColumns: [],
  objective: '',
  objectiveSpec: null,
  isInterviewDone: false,
  interviewPhase: 'interview',
  goalMode: null,
  objectiveExplanation: null,
  isInterpretingObjective: false,
  setTargetColumn: (col) => set({ targetColumn: col }),
  setObjective: (val) => set({ objective: val }),
  setObjectiveSpec: (spec) => set({ objectiveSpec: spec }),
  setIsInterviewDone: (done) => set({ isInterviewDone: done, interviewPhase: done ? 'done' : 'interview' }),
  setInterviewPhase: (phase) => set({ interviewPhase: phase, isInterviewDone: phase === 'done' }),

  addSecondaryFile: (filePath: string, config) => {
    const fileName = filePath.split(/[/\\]/).pop() || 'secondary.csv'
    let assignedVarName = ''
    set((state) => {
      if (state.secondaryFiles.some((f) => f.filePath === filePath) || filePath === state.csvPath) {
        return state
      }
      const nextIdx = state.secondaryFiles.length + 2
      const defaultVar = `df${nextIdx}`
      assignedVarName = config?.varName || defaultVar
      const newFile: SecondaryFile = {
        filePath,
        fileName,
        varName: assignedVarName,
      }
      const updatedSecFiles = [...state.secondaryFiles, newFile]

      const loadStep = state.plannedSteps.find((s) => s.step_type === 'load_data')
      if (loadStep) {
        const updatedScript = generateLoadDataScript(state.csvPath, updatedSecFiles)
        void state.saveStepScript(loadStep.id, updatedScript)
      }

      return {
        secondaryFiles: updatedSecFiles,
      }
    })

    if (!assignedVarName) return

    // Auto-profile secondary CSV so preview is immediately available before kernel step execution
    void tauriInvoke<DatasetProfile>('cmd_profile_secondary_csv', { path: filePath })
      .then((secProf) => {
        set((state) => {
          if (!state.datasetProfile) return state
          const existingSecProfiles = state.datasetProfile.secondary_profiles || {}
          return {
            datasetProfile: {
              ...state.datasetProfile,
              secondary_profiles: {
                ...existingSecProfiles,
                [assignedVarName]: secProf,
              },
            },
          }
        })
      })
      .catch((err) => {
        console.warn('Auto profile secondary CSV failed:', err)
      })
  },

  updateSecondaryFile: (filePath: string, config) => {
    set((state) => ({
      secondaryFiles: state.secondaryFiles.map((f) =>
        f.filePath === filePath ? { ...f, ...config } : f
      ),
    }))
  },

  removeSecondaryFile: (filePath: string) => {
    set((state) => {
      const updatedSecFiles = state.secondaryFiles.filter((f) => f.filePath !== filePath)
      const loadStep = state.plannedSteps.find((s) => s.step_type === 'load_data')
      if (loadStep) {
        const updatedScript = generateLoadDataScript(state.csvPath, updatedSecFiles)
        void state.saveStepScript(loadStep.id, updatedScript)
      }
      void tauriInvoke('cmd_sync_secondary_csvs', { paths: updatedSecFiles.map((f) => f.filePath) })
      return { secondaryFiles: updatedSecFiles }
    })
  },

  uploadCSV: async (path) => {
    set({ isLoading: true, error: null })
    try {
      const profile = await tauriInvoke<DatasetProfile>('cmd_upload_csv', { path })
      const initialTarget = profile.target_candidates && profile.target_candidates.length > 0 ? profile.target_candidates[0] : null
      const initialTargets = initialTarget ? [initialTarget] : []

      set({
        csvPath: path,
        datasetProfile: profile,
        secondaryFiles: [],
        selectedPreviewVar: 'df',
        targetColumn: initialTarget,
        targetColumns: initialTargets,
        objective: '',
        objectiveSpec: null,
        isInterviewDone: false,
        interviewPhase: 'interview',
        goalMode: null,
        objectiveExplanation: null,
        isInterpretingObjective: false,
        algorithm: null,
        planMode: 'not_selected',
        algorithmRecommendation: null,
        datasetAlgorithmCandidates: [],
        algorithmValidationResult: null,
        isRecommendingAlgorithm: false,
        userOverrodeWarning: false,
        isAlgorithmLocked: false,
        plannedSteps: [],
        steps: [],
        activeStepId: null,
        chatHistory: [],
        pendingProposal: null,
      })
      void get().fetchDatasetAlgorithms()
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
    }
  },

  interpretObjective: async (objective) => {
    set({ isInterpretingObjective: true, error: null, algorithmRecommendation: null, algorithm: null })
    try {
      const result = await tauriInvoke<ObjectiveResult>('cmd_interpret_objective', { objective })
      const currentProfile = get().datasetProfile
      const updatedProfile = currentProfile
        ? { ...currentProfile, problem_type: result.problem_type as any }
        : null

      set({
        datasetProfile: updatedProfile,
        targetColumns: result.target_columns,
        targetColumn: result.target_columns[0] ?? null,
        goalMode: result.goal_mode,
        objective,
        objectiveExplanation: result.explanation,
        planMode: 'auto',
      })
      void get().fetchDatasetAlgorithms()
      void get().recommendAlgorithm()
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isInterpretingObjective: false })
    }
  },
})
