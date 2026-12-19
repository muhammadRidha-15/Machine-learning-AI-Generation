import { useState, useEffect, useRef } from 'react'
import {
  LuBot,
  LuUser,
  LuSend,
  LuSparkles,
  LuRotateCcw,
  LuLoaderCircle,
  LuBrain,
  LuArrowRight,
  LuCircleHelp,
  LuSquare,
} from 'react-icons/lu'
import { IoBulbSharp } from 'react-icons/io5'
import { usePipelineStore } from '../../../stores/pipeline'
import { cancelInterviewMessage, sendInterviewMessage, finalizeObjectiveSpec } from '../interview.service'
import type { InterviewChatMessage, ObjectiveSpec } from '../interview.types'
import { ObjectiveSpecCard } from './ObjectiveSpecCard'
import { Button, Card, Input } from '../../../shared/components/ui'
import { ChatCopyButton } from '../../../shared/components/chat/ChatCopyButton'
import { CopyableMarkdown } from '../../../shared/components/chat/CopyableMarkdown'

const STARTER_PROMPTS = [
  {
    icon: IoBulbSharp,
    label: 'Apa yang bisa dibuat dengan Machine Learning dari dataset ini?',
    prompt: 'Tolong analisis dataset ini dan tunjukkan apa saja yang bisa dibangun dengan Machine Learning.',
  },
  {
    icon: LuSparkles,
    label: 'Saya ingin memprediksi sesuatu dari data ini',
    prompt: 'Saya ingin memprediksi nilai tertentu dari data ini. Bantu saya menentukan apa yang paling relevan untuk diprediksi.',
  },
  {
    icon: LuBrain,
    label: 'Saya ingin mengelompokkan data ini menjadi beberapa kategori',
    prompt: 'Saya ingin mengelompokkan data ini menjadi beberapa kategori atau segmen. Apa yang bisa kita lakukan?',
  },
  {
    icon: LuCircleHelp,
    label: 'Faktor atau kolom apa yang paling berpengaruh di dataset ini?',
    prompt: 'Saya ingin mengetahui faktor atau kolom apa yang paling berpengaruh terhadap hasil tertentu di dataset ini.',
  },
  {
    icon: IoBulbSharp,
    label: 'Ini dataset tugas kuliah saya, bantu saya mulai dari awal',
    prompt: 'Ini adalah dataset untuk tugas kuliah saya. Tolong bantu saya memulai analisis Machine Learning dari awal.',
  },
  {
    icon: LuSparkles,
    label: 'Saya belum yakin, tolong rekomendasikan pendekatan ML terbaik',
    prompt: 'Saya belum yakin mau menganalisis apa. Tolong rekomendasikan pendekatan Machine Learning terbaik untuk dataset ini.',
  },
]

export function ObjectiveInterview() {
  const [history, setHistory] = useState<InterviewChatMessage[]>([])
  const [inputText, setInputText] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [quickReply, setQuickReply] = useState<string | null>(null)
  const [isComplete, setIsComplete] = useState(false)
  const [currentSpec, setCurrentSpec] = useState<ObjectiveSpec | null>(null)

  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const activeInterviewIdRef = useRef<string | null>(null)
  const mountedRef = useRef(false)

  const projectGeneration = usePipelineStore((s) => s.projectGeneration)
  const previousGenerationRef = useRef(projectGeneration)
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const setObjective = usePipelineStore((s) => s.setObjective)
  const setTargetColumn = usePipelineStore((s) => s.setTargetColumn)
  const setChatHistory = usePipelineStore((s) => s.setChatHistory)
  const setObjectiveSpec = usePipelineStore((s) => s.setObjectiveSpec)
  const setSelectedAlgorithm = usePipelineStore((s) => s.setSelectedAlgorithm)
  const setTrainingMode = usePipelineStore((s) => s.setTrainingMode)
  const setMultiModelCandidates = usePipelineStore((s) => s.setMultiModelCandidates)
  const fetchDatasetAlgorithms = usePipelineStore((s) => s.fetchDatasetAlgorithms)
  const isPipelineLoading = usePipelineStore((s) => s.isLoading)
  const previewPlan = usePipelineStore((s) => s.previewPlan)
  const isPlanningPreview = usePipelineStore((s) => s.isPlanningPreview)
  const buildPreviewPlan = usePipelineStore((s) => s.buildPreviewPlan)

  const scrollToBottom = () => {
    const container = scrollContainerRef.current
    container?.scrollTo({ top: container.scrollHeight, behavior: 'smooth' })
  }

  const cancelActiveRequest = (interviewId: string) => {
    if (activeInterviewIdRef.current === interviewId) {
      activeInterviewIdRef.current = null
    }
    try {
      void Promise.resolve(cancelInterviewMessage(interviewId)).catch(() => undefined)
    } catch {
      // Best-effort cancellation; local UI is already cleared.
    }
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      const activeId = activeInterviewIdRef.current
      if (activeId) cancelActiveRequest(activeId)
    }
  }, [])

  useEffect(() => {
    if (previousGenerationRef.current === projectGeneration) return
    previousGenerationRef.current = projectGeneration
    const activeId = activeInterviewIdRef.current
    if (activeId) {
      cancelActiveRequest(activeId)
      setIsLoading(false)
    }
  }, [projectGeneration])

  useEffect(() => {
    scrollToBottom()
  }, [history, isLoading, isComplete, currentSpec, quickReply])

  const handleSendMessage = async (messageText: string) => {
    if (!messageText.trim() || isLoading) return

    const generation = usePipelineStore.getState().projectGeneration
    if (generation !== projectGeneration) return
    const interviewId = crypto.randomUUID()
    const userMessage: InterviewChatMessage = {
      role: 'user',
      content: messageText.trim(),
    }

    const updatedHistory = [...history, userMessage]
    activeInterviewIdRef.current = interviewId
    setHistory(updatedHistory)
    setInputText('')
    setQuickReply(null)
    setIsLoading(true)

    const isActiveRequest = () => (
      mountedRef.current &&
      activeInterviewIdRef.current === interviewId &&
      usePipelineStore.getState().projectGeneration === generation
    )

    try {
      const response = await sendInterviewMessage(userMessage.content, history, interviewId)
      if (!isActiveRequest()) return

      const assistantMessage: InterviewChatMessage = {
        role: 'assistant',
        content: response.reply,
      }

      const completedHistory = [...updatedHistory, assistantMessage]
      setHistory(completedHistory)
      if (response.suggested_quick_reply) {
        setQuickReply(response.suggested_quick_reply)
      }
      if (response.is_complete && response.spec) {
        await finalizeObjectiveSpec(response.spec)
        if (!isActiveRequest()) return
        setChatHistory(completedHistory.map((message) => ({
          role: message.role,
          content: message.content,
          id: crypto.randomUUID(),
          timestamp: new Date(),
        })))
        setIsComplete(true)
        setCurrentSpec(response.spec)
        setObjectiveSpec(response.spec)
        setObjective(response.spec.objective_text)
        setTargetColumn(response.spec.target_column)

        if (response.spec.training_mode) {
          setTrainingMode(response.spec.training_mode)
        }
        if (
          response.spec.training_mode === 'multi' &&
          response.spec.multi_model_candidates &&
          response.spec.multi_model_candidates.length > 0
        ) {
          setMultiModelCandidates(response.spec.multi_model_candidates)
        }
        if (response.spec.algorithm) {
          setSelectedAlgorithm(response.spec.algorithm)
        }

        void fetchDatasetAlgorithms()
      }
    } catch (err) {
      if (!isActiveRequest()) return
      console.error('Interview chat error:', err)
      const errorMessage: InterviewChatMessage = {
        role: 'assistant',
        content: `Maaf, terjadi kesalahan saat menghubungi AI Interviewer: ${String(err)}. Silakan coba lagi.`,
      }
      setHistory([...updatedHistory, errorMessage])
    } finally {
      if (activeInterviewIdRef.current === interviewId) {
        activeInterviewIdRef.current = null
        if (mountedRef.current) setIsLoading(false)
      }
    }
  }

  const handleStopResponse = () => {
    const activeId = activeInterviewIdRef.current
    if (!activeId) return
    cancelActiveRequest(activeId)
    setHistory((current) => {
      const next = [...current]
      for (let index = next.length - 1; index >= 0; index -= 1) {
        if (next[index].role === 'user') {
          next[index] = { ...next[index], cancelled: true }
          break
        }
      }
      return [...next, { role: 'assistant', content: 'Pesan dibatalkan', cancelled: true }]
    })
    setQuickReply(null)
    setIsLoading(false)
  }

  const handleResetChat = () => {
    const activeId = activeInterviewIdRef.current
    if (activeId) cancelActiveRequest(activeId)
    setIsLoading(false)
    setHistory([])
    setIsComplete(false)
    setCurrentSpec(null)
    setQuickReply(null)
  }



  const handleConfirm = async () => {
    const generation = usePipelineStore.getState().projectGeneration
    if (previewPlan.length === 0) {
      await buildPreviewPlan()
    }
    const next = usePipelineStore.getState()
    if (next.projectGeneration !== generation || next.planningPreviewError || next.previewPlan.length === 0) return
    await next.confirmPreviewPlan()
  }

  return (
    <Card className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-border bg-ground px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex size-8 items-center justify-center rounded-md bg-primary-subtle text-primary">
            <LuBrain className="size-[18px]" />
          </div>
          <div>
            <h2 className="m-0 flex items-center gap-2 text-sm font-semibold text-text-primary">
              AI ML Mentor & Consultant
            </h2>
            <p className="mt-0.5 mb-0 text-xs text-text-secondary">
              Konsultasi edukatif berbasis dataset untuk menentukan alur Machine Learning Anda.
            </p>
          </div>
        </div>

        {history.length > 0 && (
          <Button
            onClick={handleResetChat}
            className="!gap-1.5 !rounded-md !border !border-border !bg-surface-raised !px-3 !py-1.5 !text-xs !font-normal !text-text-secondary"
            title="Mulai Ulang Percakapan"
          >
            <LuRotateCcw className="size-3.5" />
            Reset Chat
          </Button>
        )}
      </div>

      {/* Messages List Area */}
      <div ref={scrollContainerRef} className="min-h-0 flex flex-1 flex-col gap-3.5 overflow-y-auto overscroll-contain p-4">
        {/* Initial Starter Prompt Chips (Rendered when chat history is empty) */}
        {history.length === 0 && !isLoading && (
          <div className="my-auto flex flex-col gap-4 p-4">
            <div className="flex flex-col items-center gap-1.5 text-center">
              <div className="mb-1 flex size-10 items-center justify-center rounded-md bg-primary-subtle text-primary">
                <LuBrain className="size-[22px]" />
              </div>
              <h3 className="m-0 text-base font-semibold text-text-primary">
                Mulai dari mana kita hari ini?
              </h3>
              <p className="m-0 max-w-[480px] text-xs leading-[1.5] text-text-secondary">
                {datasetProfile
                  ? `Dataset Anda (${datasetProfile.shape[0]} baris, ${datasetProfile.shape[1]} kolom) siap dianalisis. Pilih salah satu pertanyaan template di bawah atau ketik tujuan Anda di kolom input.`
                  : 'Pilih salah satu pertanyaan template di bawah atau ketik tujuan Anda di kolom input.'}
              </p>
            </div>

            <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-2">
              {STARTER_PROMPTS.map((item, idx) => {
                const IconComponent = item.icon
                return (
                  <Button
                    key={idx}
                    onClick={() => handleSendMessage(item.prompt)}
                    className="!flex !items-start !justify-start !gap-2.5 !rounded-md !border !border-border !bg-ground !px-4 !py-3 !text-left hover:!border-primary hover:!bg-primary-subtle"
                  >
                    <IconComponent className="mt-0.5 size-4 shrink-0 text-primary" />
                    <span className="text-xs font-medium leading-[1.4] text-text-primary">
                      {item.label}
                    </span>
                  </Button>
                )
              })}
            </div>
          </div>
        )}

        {/* Render Chat Messages */}
        {!(isComplete && currentSpec) && history.map((msg, index) => {
          const isUser = msg.role === 'user'
          return (
            <div
              key={index}
              className={`shrink-0 min-w-0 max-w-[85%] flex gap-2 items-start ${isUser ? 'self-end' : 'self-start'}`}
            >
              {!isUser && (
                <div className="mt-1 flex h-7 w-7 shrink-0 self-start items-center justify-center rounded-sm bg-primary-subtle text-primary-text">
                  <LuBot className="size-4" />
                </div>
              )}

              {isUser ? (
                <div className="flex min-w-0 flex-col items-end gap-0.5">
                  <div className="min-w-0 rounded-[12px_12px_2px_12px] bg-primary px-4 py-3 text-[13px] leading-[1.6] whitespace-pre-wrap text-white break-words">
                    {msg.content}
                  </div>
                  {msg.cancelled && (
                    <span className="text-[11px] italic leading-[1.4] text-text-tertiary opacity-70">
                      Pesan dibatalkan
                    </span>
                  )}
                  <ChatCopyButton text={msg.content} label="Salin pesan" />
                </div>
              ) : (
                <div className="flex min-w-0 flex-col items-start gap-0.5">
                  <div className="min-w-0 rounded-[2px_12px_12px_12px] border border-border bg-ground px-4 py-3 text-text-primary">
                    <CopyableMarkdown content={msg.content} />
                  </div>
                  {!msg.cancelled && <ChatCopyButton text={msg.content} label="Salin pesan" />}
                </div>
              )}

              {isUser && (
                <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-sm bg-surface-raised text-text-secondary">
                  <LuUser className="size-4" />
                </div>
              )}
            </div>
          )
        })}

        {isLoading && (
          <div className="flex items-start gap-2 self-start">
            <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-primary-subtle text-primary-text">
              <LuBot className="size-4" />
            </div>
            <div className="flex items-center gap-2 rounded-[2px_12px_12px_12px] border border-border bg-ground px-4 py-3 text-xs text-text-secondary">
              <span className="flex items-center gap-2">
                <LuLoaderCircle className="size-3.5 animate-spin" />
                AI sedang menganalisis dataset...
              </span>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={handleStopResponse}
                title="Hentikan respons AI"
                aria-label="Hentikan respons AI"
                className="!gap-1 !rounded-md !border !border-border !bg-surface-raised !px-2 !py-1 !text-[11px] !font-medium !text-text-secondary hover:!border-primary hover:!text-primary"
              >
                <LuSquare className="size-3" aria-hidden="true" />
                Hentikan
              </Button>
            </div>
          </div>
        )}

        {/* Spec Card Summary (Rendered when interview is complete) */}
        {isComplete && currentSpec && (
          <div className="shrink-0 min-w-0">
            <ObjectiveSpecCard
              spec={currentSpec}
              onEdit={() => setIsComplete(false)}
              onConfirm={handleConfirm}
              isConfirmLoading={isPlanningPreview || isPipelineLoading}
              isPlanningPreview={isPlanningPreview}
              confirmText="Setuju & Jalankan Pipeline"
            />
          </div>
        )}

      </div>

      {/* Dual Input Control Panel */}
      {!(isComplete && currentSpec) && <div className="flex shrink-0 flex-col gap-2 border-t border-border bg-surface px-4 py-3">
        {/* Quick Reply Button ("Lanjutkan (Setuju Rekomendasi AI)") */}
        {quickReply && !isLoading && !isComplete && (
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1 text-xs text-text-tertiary">
              <LuSparkles className="size-3 text-primary" />
              Saran Balasan:
            </span>
            <Button
              onClick={() => handleSendMessage(quickReply)}
              className="!gap-1.5 !rounded-md !border !border-primary !bg-primary-subtle !px-3 !py-1.5 !text-xs !text-primary-text"
            >
              Lanjutkan: &ldquo;{quickReply}&rdquo;
              <LuArrowRight className="size-3" />
            </Button>
          </div>
        )}

        {/* Text Input Area */}
        <div
          className="flex items-center gap-2 rounded-md border border-border bg-ground py-1.5 pr-2 pl-3"
        >
          <Input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleSendMessage(inputText)
            }}
            disabled={isLoading}
            placeholder="Ketik jawaban atau pertanyaan Anda di sini..."
            className="!min-w-0 !w-auto !flex-1 !border-0 !bg-transparent !p-0 !text-sm !leading-[1.5] focus:!ring-0 disabled:!opacity-100"
          />

          <Button
            type="button"
            onClick={() => handleSendMessage(inputText)}
            disabled={isLoading || !inputText.trim()}
            className="!size-8 !shrink-0 !rounded-md !border-0 !p-0 disabled:!bg-border disabled:!text-text-tertiary disabled:!opacity-100"
            title="Kirim Pesan"
          >
            {isLoading ? (
              <LuLoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <LuSend className="size-3.5" />
            )}
          </Button>
        </div>
      </div>}
    </Card>
  )
}
