import { useState, useRef, useEffect, useCallback } from 'react'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { usePipelineStore } from '../../../stores/pipeline'
import { ChatMessageItem } from './chat/ChatMessageItem'
import { ChatTypingIndicator } from './chat/ChatTypingIndicator'
import { ChatProposalCard } from './chat/ChatProposalCard'
import { ChatScrollButton } from './chat/ChatScrollButton'
import { ChatInputArea } from './chat/ChatInputArea'
import { ChatMemoryIndicator } from './ChatMemoryIndicator'

export function ChatPanel() {
  const [sending, setSending] = useState(false)
  const [activeModel, setActiveModel] = useState('...')
  const [showScrollBtn, setShowScrollBtn] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  // true = user sudah di bawah (atau belum scroll sama sekali)
  const isAtBottomRef = useRef(true)
  // jumlah pesan saat user mulai scroll ke atas
  const msgCountRef = useRef(0)

  const { chatHistory, sendChat, pendingProposal, setPendingProposal, regenerateStep } = usePipelineStore()

  // ── Model label ────────────────────────────────────────────
  useEffect(() => {
    fetchModel()
    window.addEventListener('focus', fetchModel)
    window.addEventListener('ai-settings-updated', fetchModel)
    return () => {
      window.removeEventListener('focus', fetchModel)
      window.removeEventListener('ai-settings-updated', fetchModel)
    }
  }, [])

  async function fetchModel() {
    try {
      const m = await tauriInvoke<string>('cmd_get_active_model')
      setActiveModel(m || '—')
    } catch {
      setActiveModel('—')
    }
  }

  // ── Scroll logic ───────────────────────────────────────────
  const checkAtBottom = useCallback(() => {
    const el = scrollContainerRef.current
    if (!el) return true
    return el.scrollHeight - el.scrollTop - el.clientHeight < 100
  }, [])

  const handleScroll = useCallback(() => {
    const atBottom = checkAtBottom()
    isAtBottomRef.current = atBottom
    setShowScrollBtn(!atBottom)
    if (atBottom) {
      setUnreadCount(0)
    }
  }, [checkAtBottom])

  // Saat chatHistory berubah (pesan baru masuk)
  useEffect(() => {
    const newCount = chatHistory.length
    const prevCount = msgCountRef.current

    if (newCount > prevCount) {
      if (isAtBottomRef.current) {
        // User di bawah → auto-scroll
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
        setUnreadCount(0)
      } else {
        // User scroll ke atas → tambah badge counter
        // Hitung pesan baru yang belum dilihat (hanya dari AI)
        const newMessages = chatHistory.slice(prevCount)
        const newAiMessages = newMessages.filter(m => m.role === 'assistant').length
        if (newAiMessages > 0) {
          setUnreadCount(c => c + newAiMessages)
        }
      }
    }
    msgCountRef.current = newCount
  }, [chatHistory])

  // Saat sending selesai juga scroll kalau di bawah
  useEffect(() => {
    if (!sending && isAtBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [sending])

  function scrollToBottom() {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    setShowScrollBtn(false)
    setUnreadCount(0)
    isAtBottomRef.current = true
  }

  // ── Send ───────────────────────────────────────────────────
  async function handleSend(msg: string) {
    if (sending) return
    setSending(true)
    // Scroll ke bawah saat kirim
    isAtBottomRef.current = true
    setShowScrollBtn(false)
    setUnreadCount(0)
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50)
    try {
      await sendChat(msg)
    } finally {
      setSending(false)
    }
  }

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      overflow: 'hidden',
      backgroundColor: 'var(--color-surface)',
    }}>
      {/* Header */}
      <div style={{
        padding: '16px 20px',
        borderBottom: '1px solid var(--color-border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexShrink: 0,
        backgroundColor: 'var(--color-surface)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{
            width: '28px',
            height: '28px',
            borderRadius: '8px',
            backgroundColor: 'var(--color-primary-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M7 1C3.686 1 1 3.358 1 6.25c0 1.37.563 2.614 1.484 3.538L2 12l2.45-1.05C5.2 11.3 6.08 11.5 7 11.5c3.314 0 6-2.358 6-5.25S10.314 1 7 1z" fill="var(--color-primary)" />
            </svg>
          </div>
          <div>
            <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0, lineHeight: 1.2 }}>
              AI Assistant
            </h3>
            <p style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', margin: 0, marginTop: '1px' }}>
              9Router · {activeModel}
            </p>
          </div>
        </div>

        <ChatMemoryIndicator />
      </div>

      {/* Messages — posisi relative untuk tombol scroll */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          position: 'relative',
        }}
      >
        {chatHistory.length === 0 ? (
          <div style={{
            margin: 'auto',
            textAlign: 'center',
            color: 'var(--color-text-tertiary)',
            fontSize: '13px',
            padding: '0 16px',
          }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              backgroundColor: 'var(--color-primary-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 12px',
            }}>
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                <path d="M9 1.5C4.858 1.5 1.5 4.47 1.5 8.125c0 1.711.703 3.267 1.855 4.423L3 15.5l3.063-1.313A8.14 8.14 0 009 14.75c4.142 0 7.5-2.97 7.5-6.625S13.142 1.5 9 1.5z" fill="var(--color-primary)" opacity="0.7"/>
              </svg>
            </div>
            <p style={{ margin: '0 0 4px', fontWeight: 500, color: 'var(--color-text-secondary)', fontSize: '13px' }}>
              Tanyakan apa saja
            </p>
            <p style={{ margin: 0, fontSize: '12px', lineHeight: 1.5 }}>
              Analisis dataset, penjelasan step, atau rekomendasi algoritma.
            </p>
          </div>
        ) : (
          chatHistory.map((msg) => (
            <ChatMessageItem key={msg.id} message={msg} />
          ))
        )}

        {sending && <ChatTypingIndicator />}

        {/* Proposal box — shown after last AI message if pendingProposal exists */}
        {pendingProposal && (
          <ChatProposalCard
            proposal={pendingProposal}
            onApprove={async () => {
              if ((pendingProposal.intent === 'regenerate_step' || pendingProposal.intent === 'modify_step') && pendingProposal.step_id) {
                if (pendingProposal.generated_script) {
                  usePipelineStore.setState({ regeneratingStepId: pendingProposal.step_id })
                  await new Promise((r) => setTimeout(r, 600))
                  await usePipelineStore.getState().saveStepScript(pendingProposal.step_id, pendingProposal.generated_script)
                  usePipelineStore.setState((state) => ({
                    regeneratingStepId: null,
                    plannedSteps: state.plannedSteps.map((s) =>
                      s.id === pendingProposal.step_id
                        ? {
                            ...s,
                            status: 'pending',
                            generated_script: pendingProposal.generated_script || undefined,
                            execution_result: undefined,
                            user_decision: undefined,
                          }
                        : s
                    ),
                  }))
                } else {
                  await regenerateStep(
                    pendingProposal.step_id,
                    pendingProposal.step_type || 'custom',
                    pendingProposal.technique || 'default',
                    pendingProposal.instruction || undefined
                  )
                }
              } else if (pendingProposal.intent === 'add_step') {
                const steps = usePipelineStore.getState().steps
                await usePipelineStore.getState().insertStep({
                  step_type: pendingProposal.step_type || 'custom',
                  step_name: pendingProposal.step_name || 'Penyesuaian Custom Data',
                  target_position: pendingProposal.target_position ?? steps.length,
                  generated_script: pendingProposal.generated_script || undefined,
                  reason: pendingProposal.instruction || undefined,
                })
              } else if (pendingProposal.intent === 'delete_step' && pendingProposal.step_id) {
                await usePipelineStore.getState().deleteStep(pendingProposal.step_id)
              }
              setPendingProposal(null)
            }}
            onDismiss={() => setPendingProposal(null)}
          />
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Scroll-to-bottom button — di luar scroll container agar tidak ikut scroll */}
      <ChatScrollButton
        show={showScrollBtn}
        unreadCount={unreadCount}
        onClick={scrollToBottom}
      />

      <ChatInputArea sending={sending} onSend={handleSend} />

      <style>{`
        @keyframes bounce {
          0%, 80%, 100% { transform: scale(0.6); opacity: 0.3; }
          40% { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  )
}