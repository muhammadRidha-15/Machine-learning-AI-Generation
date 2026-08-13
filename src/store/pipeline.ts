import { create } from 'zustand'
import { invoke } from '@tauri-apps/api/core'
import type {
  DatasetProfile,
  Step,
  StepResult,
  Session,
  ChatMessage,
  AIProvider,
  MemoryStats,
  AppView,
} from '../types'

interface PipelineStore {
  // ─── Navigation ───────────────────────────────────────────────────────
  currentView: AppView
  setView: (view: AppView) => void

  // ─── Dataset ──────────────────────────────────────────────────────────
  csvPath: string | null
  datasetProfile: DatasetProfile | null
  targetColumn: string | null
  setTargetColumn: (col: string) => void

  // ─── Session ──────────────────────────────────────────────────────────
  currentSession: Session | null
  algorithm: string | null
  algorithmMode: 'auto' | 'manual' | null

  // ─── Pipeline Steps ───────────────────────────────────────────────────
  steps: Step[]
  activeStepId: string | null

  // ─── Chat ─────────────────────────────────────────────────────────────
  chatHistory: ChatMessage[]

  // ─── AI Provider ──────────────────────────────────────────────────────
  provider: AIProvider
  setProvider: (provider: AIProvider) => void

  // ─── Memory ───────────────────────────────────────────────────────────
  memoryStats: MemoryStats | null

  // ─── Loading / Error ──────────────────────────────────────────────────
  isLoading: boolean
  error: string | null
  clearError: () => void

  // ─── Actions ──────────────────────────────────────────────────────────
  uploadCSV: (path: string) => Promise<void>
  runStep: (stepType: string) => Promise<StepResult | null>
  approveStep: (stepId: string) => Promise<void>
  skipStep: (stepId: string) => Promise<void>
  sendChat: (message: string) => Promise<void>
  loadMemoryStats: () => Promise<void>
}

export const usePipelineStore = create<PipelineStore>((set) => ({
  // ─── Navigation ───────────────────────────────────────────────────────
  currentView: 'home',
  setView: (view) => set({ currentView: view }),

  // ─── Dataset ──────────────────────────────────────────────────────────
  csvPath: null,
  datasetProfile: null,
  targetColumn: null,
  setTargetColumn: (col) => set({ targetColumn: col }),

  // ─── Session ──────────────────────────────────────────────────────────
  currentSession: null,
  algorithm: null,
  algorithmMode: null,

  // ─── Pipeline Steps ───────────────────────────────────────────────────
  steps: [],
  activeStepId: null,

  // ─── Chat ─────────────────────────────────────────────────────────────
  chatHistory: [],

  // ─── AI Provider ──────────────────────────────────────────────────────
  provider: '9router',
  setProvider: (provider) => set({ provider }),

  // ─── Memory ───────────────────────────────────────────────────────────
  memoryStats: null,

  // ─── Loading / Error ──────────────────────────────────────────────────
  isLoading: false,
  error: null,
  clearError: () => set({ error: null }),

  // ─── Actions ──────────────────────────────────────────────────────────

  uploadCSV: async (path) => {
    set({ isLoading: true, error: null })
    try {
      const profile = await invoke<DatasetProfile>('cmd_upload_csv', { path })
      set({ csvPath: path, datasetProfile: profile })
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
    }
  },

  runStep: async (stepType) => {
    set({ isLoading: true, error: null })
    try {
      const result = await invoke<StepResult>('cmd_run_step', { stepType })
      if (result.new_profile) {
        set({ datasetProfile: result.new_profile })
      }
      return result
    } catch (e) {
      set({ error: String(e) })
      return null
    } finally {
      set({ isLoading: false })
    }
  },

  approveStep: async (stepId) => {
    try {
      await invoke('cmd_approve_step', { stepId })
      set((state) => ({
        steps: state.steps.map((s) =>
          s.id === stepId ? { ...s, status: 'success', user_decision: 'approved' } : s
        ),
      }))
    } catch (e) {
      set({ error: String(e) })
    }
  },

  skipStep: async (stepId) => {
    try {
      await invoke('cmd_skip_step', { stepId })
      set((state) => ({
        steps: state.steps.map((s) =>
          s.id === stepId ? { ...s, status: 'skipped', user_decision: 'skipped' } : s
        ),
      }))
    } catch (e) {
      set({ error: String(e) })
    }
  },

  sendChat: async (message) => {
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: message,
      timestamp: new Date(),
    }
    set((state) => ({ chatHistory: [...state.chatHistory, userMsg] }))
    try {
      const reply = await invoke<string>('cmd_send_chat', { message })
      const assistantMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: reply,
        timestamp: new Date(),
      }
      set((state) => ({ chatHistory: [...state.chatHistory, assistantMsg] }))
    } catch (e) {
      set({ error: String(e) })
    }
  },

  loadMemoryStats: async () => {
    try {
      const stats = await invoke<MemoryStats>('cmd_get_memory_stats')
      set({ memoryStats: stats })
    } catch {
      // Belum diimplementasi di M0 — silent fail
    }
  },
}))
