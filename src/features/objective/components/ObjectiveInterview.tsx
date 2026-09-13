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
} from 'react-icons/lu'
import { IoBulbSharp } from 'react-icons/io5'
import { usePipelineStore } from '../../../stores/pipeline'
import { sendInterviewMessage, finalizeObjectiveSpec } from '../interview.service'
import type { InterviewChatMessage, ObjectiveSpec } from '../interview.types'
import { ObjectiveSpecCard } from './ObjectiveSpecCard'
import { renderMarkdown } from '../../../shared/utils/markdown'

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

  const messagesEndRef = useRef<HTMLDivElement>(null)

  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const setObjective = usePipelineStore((s) => s.setObjective)
  const setTargetColumn = usePipelineStore((s) => s.setTargetColumn)
  const setObjectiveSpec = usePipelineStore((s) => s.setObjectiveSpec)
  const setInterviewPhase = usePipelineStore((s) => s.setInterviewPhase)
  const setSelectedAlgorithm = usePipelineStore((s) => s.setSelectedAlgorithm)
  const fetchDatasetAlgorithms = usePipelineStore((s) => s.fetchDatasetAlgorithms)
  const isPipelineLoading = usePipelineStore((s) => s.isLoading)
  const planPipeline = usePipelineStore((s) => s.planPipeline)

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [history, isLoading, currentSpec])

  const handleSendMessage = async (messageText: string) => {
    if (!messageText.trim() || isLoading) return

    const userMessage: InterviewChatMessage = {
      role: 'user',
      content: messageText.trim(),
    }

    const updatedHistory = [...history, userMessage]
    setHistory(updatedHistory)
    setInputText('')
    setQuickReply(null)
    setIsLoading(true)

    try {
      const response = await sendInterviewMessage(userMessage.content, history)

      const assistantMessage: InterviewChatMessage = {
        role: 'assistant',
        content: response.reply,
      }

      setHistory([...updatedHistory, assistantMessage])
      if (response.suggested_quick_reply) {
        setQuickReply(response.suggested_quick_reply)
      }
      if (response.is_complete && response.spec) {
        setIsComplete(true)
        setCurrentSpec(response.spec)
        setObjectiveSpec(response.spec)
        setObjective(response.spec.objective_text)
        setTargetColumn(response.spec.target_column)
        if (response.spec.algorithm) {
          setSelectedAlgorithm(response.spec.algorithm)
        }
        void finalizeObjectiveSpec(response.spec).then(() => {
          void fetchDatasetAlgorithms()
        })
      }
    } catch (err) {
      console.error('Interview chat error:', err)
      const errorMessage: InterviewChatMessage = {
        role: 'assistant',
        content: `Maaf, terjadi kesalahan saat menghubungi AI Interviewer: ${String(err)}. Silakan coba lagi.`,
      }
      setHistory([...updatedHistory, errorMessage])
    } finally {
      setIsLoading(false)
    }
  }

  const handleFinalizeAndPlan = async () => {
    if (!currentSpec) return

    try {
      setObjectiveSpec(currentSpec)
      setObjective(currentSpec.objective_text)
      setTargetColumn(currentSpec.target_column)

      if (currentSpec.algorithm) {
        setSelectedAlgorithm(currentSpec.algorithm)
      }

      await finalizeObjectiveSpec(currentSpec)
      await fetchDatasetAlgorithms()
      const targets = currentSpec.target_column ? [currentSpec.target_column] : []
      await planPipeline(targets, currentSpec.objective_text)
      setInterviewPhase('done')
    } catch (err) {
      console.error('Finalize objective error:', err)
    }
  }

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: 'calc(100vh - 8rem)',
      backgroundColor: 'var(--color-surface)',
      border: '1px solid var(--color-border)',
      borderRadius: '12px',
      overflow: 'hidden',
      fontFamily: 'inherit',
    }}>
      {/* Header */}
      <div style={{
        padding: '12px 16px',
        borderBottom: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-ground)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '32px',
            height: '32px',
            borderRadius: '8px',
            backgroundColor: 'var(--color-primary-subtle)',
            color: 'var(--color-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <LuBrain style={{ width: '18px', height: '18px' }} />
          </div>
          <div>
            <h2 style={{
              fontSize: '14px',
              fontWeight: 600,
              color: 'var(--color-text-primary)',
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}>
              AI ML Mentor & Consultant
              <span style={{
                fontSize: '11px',
                fontWeight: 500,
                padding: '2px 8px',
                borderRadius: '9999px',
                backgroundColor: 'var(--color-primary-subtle)',
                color: 'var(--color-primary-text)',
                border: '1px solid var(--color-primary-subtle)',
              }}>
                Interactive Session
              </span>
            </h2>
            <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: '2px 0 0' }}>
              Konsultasi edukatif berbasis dataset untuk menentukan alur Machine Learning Anda.
            </p>
          </div>
        </div>

        {history.length > 0 && (
          <button
            onClick={() => {
              setHistory([])
              setIsComplete(false)
              setCurrentSpec(null)
              setQuickReply(null)
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              fontSize: '12px',
              color: 'var(--color-text-secondary)',
              backgroundColor: 'var(--color-surface-raised)',
              border: '1px solid var(--color-border)',
              borderRadius: '8px',
              cursor: 'pointer',
              transition: 'background-color 150ms ease-out',
            }}
            title="Mulai Ulang Percakapan"
          >
            <LuRotateCcw style={{ width: '14px', height: '14px' }} />
            Reset Chat
          </button>
        )}
      </div>

      {/* Messages List Area */}
      <div style={{
        flex: 1,
        overflowY: 'auto',
        padding: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}>
        {/* Initial Starter Prompt Chips (Rendered when chat history is empty) */}
        {history.length === 0 && !isLoading && (
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            margin: 'auto 0',
            padding: '16px',
          }}>
            <div style={{
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '6px',
            }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                backgroundColor: 'var(--color-primary-subtle)',
                color: 'var(--color-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '4px',
              }}>
                <LuBrain style={{ width: '22px', height: '22px' }} />
              </div>
              <h3 style={{
                fontSize: '15px',
                fontWeight: 600,
                color: 'var(--color-text-primary)',
                margin: 0,
              }}>
                Mulai dari mana kita hari ini?
              </h3>
              <p style={{
                fontSize: '12px',
                color: 'var(--color-text-secondary)',
                margin: 0,
                maxWidth: '480px',
                lineHeight: 1.5,
              }}>
                {datasetProfile
                  ? `Dataset Anda (${datasetProfile.shape[0]} baris, ${datasetProfile.shape[1]} kolom) siap dianalisis. Pilih salah satu pertanyaan template di bawah atau ketik tujuan Anda di kolom input.`
                  : 'Pilih salah satu pertanyaan template di bawah atau ketik tujuan Anda di kolom input.'}
              </p>
            </div>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '10px',
              marginTop: '8px',
            }}>
              {STARTER_PROMPTS.map((item, idx) => {
                const IconComponent = item.icon
                return (
                  <button
                    key={idx}
                    onClick={() => handleSendMessage(item.prompt)}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      padding: '12px 14px',
                      backgroundColor: 'var(--color-ground)',
                      border: '1px solid var(--color-border)',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 150ms ease-out',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--color-primary-subtle)'
                      e.currentTarget.style.borderColor = 'var(--color-primary)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--color-ground)'
                      e.currentTarget.style.borderColor = 'var(--color-border)'
                    }}
                  >
                    <IconComponent style={{
                      width: '16px',
                      height: '16px',
                      color: 'var(--color-primary)',
                      flexShrink: 0,
                      marginTop: '2px',
                    }} />
                    <span style={{
                      fontSize: '12px',
                      fontWeight: 500,
                      color: 'var(--color-text-primary)',
                      lineHeight: '1.4',
                    }}>
                      {item.label}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Render Chat Messages */}
        {history.map((msg, index) => {
          const isUser = msg.role === 'user'
          return (
            <div
              key={index}
              style={{
                alignSelf: isUser ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                display: 'flex',
                gap: '8px',
                alignItems: 'flex-start',
              }}
            >
              {!isUser && (
                <div style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--color-primary-subtle)',
                  color: 'var(--color-primary-text)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: '2px',
                }}>
                  <LuBot style={{ width: '16px', height: '16px' }} />
                </div>
              )}

              <div style={{
                padding: '10px 14px',
                borderRadius: isUser ? '12px 12px 2px 12px' : '2px 12px 12px 12px',
                backgroundColor: isUser ? 'var(--color-primary)' : 'var(--color-ground)',
                color: isUser ? '#FFFFFF' : 'var(--color-text-primary)',
                border: isUser ? 'none' : '1px solid var(--color-border)',
                fontSize: '13px',
                lineHeight: '1.6',
                whiteSpace: 'pre-wrap',
              }}>
                {renderMarkdown(msg.content)}
              </div>

              {isUser && (
                <div style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--color-surface-raised)',
                  color: 'var(--color-text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: '2px',
                }}>
                  <LuUser style={{ width: '16px', height: '16px' }} />
                </div>
              )}
            </div>
          )
        })}

        {isLoading && (
          <div style={{ alignSelf: 'flex-start', display: 'flex', gap: '8px', alignItems: 'center' }}>
            <div style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              backgroundColor: 'var(--color-primary-subtle)',
              color: 'var(--color-primary-text)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <LuBot style={{ width: '16px', height: '16px' }} />
            </div>
            <div style={{
              padding: '10px 14px',
              borderRadius: '2px 12px 12px 12px',
              backgroundColor: 'var(--color-ground)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text-secondary)',
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}>
              <LuLoaderCircle style={{ width: '14px', height: '14px', animation: 'spin 1s linear infinite' }} />
              AI sedang menganalisis dataset...
            </div>
          </div>
        )}

        {/* Spec Card Summary (Rendered when interview is complete) */}
        {isComplete && currentSpec && (
          <ObjectiveSpecCard
            spec={currentSpec}
            onEdit={() => setIsComplete(false)}
            onConfirm={handleFinalizeAndPlan}
            isConfirmLoading={isPipelineLoading}
            confirmText="Setuju & Mulai Pipeline"
          />
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Dual Input Control Panel */}
      <div style={{
        padding: '12px 16px',
        borderTop: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-surface)',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}>
        {/* Quick Reply Button ("Lanjutkan (Setuju Rekomendasi AI)") */}
        {quickReply && !isLoading && !isComplete && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <LuSparkles style={{ width: '12px', height: '12px', color: 'var(--color-primary)' }} />
              Saran Balasan:
            </span>
            <button
              onClick={() => handleSendMessage(quickReply)}
              style={{
                padding: '6px 12px',
                fontSize: '12px',
                fontWeight: 500,
                color: 'var(--color-primary-text)',
                backgroundColor: 'var(--color-primary-subtle)',
                border: '1px solid var(--color-primary)',
                borderRadius: '8px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'background-color 150ms ease-out',
              }}
            >
              Lanjutkan: &ldquo;{quickReply}&rdquo;
              <LuArrowRight style={{ width: '12px', height: '12px' }} />
            </button>
          </div>
        )}

        {/* Text Input Area */}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            handleSendMessage(inputText)
          }}
          style={{
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
            backgroundColor: 'var(--color-ground)',
            border: '1px solid var(--color-border)',
            borderRadius: '10px',
            padding: '6px 8px 6px 12px',
          }}
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isLoading}
            placeholder="Ketik jawaban atau pertanyaan Anda di sini..."
            style={{
              flex: 1,
              fontSize: '13px',
              backgroundColor: 'transparent',
              color: 'var(--color-text-primary)',
              fontFamily: 'inherit',
              outline: 'none',
              border: 'none',
              lineHeight: '1.5',
            }}
          />

          <button
            type="submit"
            disabled={isLoading || !inputText.trim()}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: inputText.trim() && !isLoading ? 'var(--color-primary)' : 'var(--color-border)',
              color: inputText.trim() && !isLoading ? 'white' : 'var(--color-text-tertiary)',
              cursor: inputText.trim() && !isLoading ? 'pointer' : 'not-allowed',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              transition: 'background-color 150ms ease-out',
            }}
            title="Kirim Pesan"
          >
            {isLoading ? (
              <LuLoaderCircle style={{ width: '14px', height: '14px', animation: 'spin 1s linear infinite' }} />
            ) : (
              <LuSend style={{ width: '14px', height: '14px' }} />
            )}
          </button>
        </form>
      </div>
    </div>
  )
}
