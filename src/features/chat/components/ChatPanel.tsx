import { useState, useRef, useEffect, useCallback } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { usePipelineStore } from '../../../stores/pipeline'

export function ChatPanel() {
  const [input, setInput] = useState('')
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
      const m = await invoke<string>('cmd_get_active_model')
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
  async function handleSend() {
    if (!input.trim() || sending) return
    const msg = input
    setInput('')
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

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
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
        gap: '8px',
        flexShrink: 0,
        backgroundColor: 'var(--color-surface)',
      }}>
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
          chatHistory.map((msg) => {
            const isUser = msg.role === 'user'
            return (
              <div
                key={msg.id}
                style={{
                  alignSelf: isUser ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                }}
              >
                {!isUser && (
                  <div style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', marginBottom: '3px', paddingLeft: '2px' }}>
                    AI Assistant
                  </div>
                )}
                <div style={{
                  padding: '9px 13px',
                  borderRadius: isUser ? '12px 12px 2px 12px' : '2px 12px 12px 12px',
                  backgroundColor: isUser ? 'var(--color-primary)' : 'var(--color-ground)',
                  color: isUser ? 'white' : 'var(--color-text-primary)',
                  border: isUser ? 'none' : '1px solid var(--color-border)',
                  fontSize: '13px',
                  lineHeight: '1.55',
                  whiteSpace: 'pre-wrap',
                }}>
                  {msg.content}
                </div>
              </div>
            )
          })
        )}

        {sending && (
          <div style={{ alignSelf: 'flex-start', maxWidth: '88%' }}>
            <div style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', marginBottom: '3px', paddingLeft: '2px' }}>
              AI Assistant
            </div>
            <div style={{
              padding: '9px 13px',
              borderRadius: '2px 12px 12px 12px',
              backgroundColor: 'var(--color-ground)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
            }}>
              {[0, 1, 2].map(i => (
                <div key={i} style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--color-primary)',
                  opacity: 0.4,
                  animation: `bounce 1.2s ${i * 0.2}s infinite ease-in-out`,
                }} />
              ))}
            </div>
          </div>
        )}

        {/* Proposal box — shown after last AI message if pendingProposal exists */}
        {pendingProposal && (
          <div style={{
            alignSelf: 'flex-start',
            maxWidth: '92%',
            border: '1px solid var(--color-primary)',
            borderRadius: '12px',
            backgroundColor: 'var(--color-primary-subtle)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}>
            <span style={{ fontSize: '13px', color: 'var(--color-text-primary)', lineHeight: 1.5 }}>
              {pendingProposal.proposed_action}
            </span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={async () => {
                  if (pendingProposal.intent === 'regenerate_step' && pendingProposal.step_id && pendingProposal.step_type && pendingProposal.technique) {
                    await regenerateStep(pendingProposal.step_id, pendingProposal.step_type, pendingProposal.technique)
                  }
                  setPendingProposal(null)
                }}
                style={{
                  padding: '6px 16px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: 'var(--color-primary)',
                  color: 'white',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                ✓ Lanjutkan
              </button>
              <button
                onClick={() => setPendingProposal(null)}
                style={{
                  padding: '6px 16px',
                  borderRadius: '8px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'transparent',
                  color: 'var(--color-text-secondary)',
                  fontSize: '13px',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                ✗ Batal
              </button>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Scroll-to-bottom button — di luar scroll container agar tidak ikut scroll */}
      <div style={{ position: 'relative', flexShrink: 0, height: 0 }}>
        <button
          onClick={scrollToBottom}
          title="Scroll ke bawah"
          style={{
            position: 'absolute',
            bottom: '12px',
            right: '16px',
            width: '32px',
            height: '32px',
            borderRadius: '50%',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface)',
            color: 'var(--color-text-primary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
            zIndex: 20,
            opacity: showScrollBtn ? 1 : 0,
            pointerEvents: showScrollBtn ? 'auto' : 'none',
            transition: 'opacity 200ms ease',
          }}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M6 9L1 4h10L6 9z" fill="currentColor"/>
          </svg>
          {/* Badge counter */}
          {unreadCount > 0 && (
            <div style={{
              position: 'absolute',
              top: '-6px',
              right: '-6px',
              minWidth: '16px',
              height: '16px',
              borderRadius: '8px',
              backgroundColor: 'var(--color-primary)',
              color: 'white',
              fontSize: '10px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0 4px',
              lineHeight: 1,
            }}>
              {unreadCount > 9 ? '9+' : unreadCount}
            </div>
          )}
        </button>
      </div>

      {/* Input */}
      <div style={{
        padding: '12px 16px',
        borderTop: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-surface)',
        flexShrink: 0,
      }}>
        <div style={{
          display: 'flex',
          gap: '8px',
          alignItems: 'flex-end',
          backgroundColor: 'var(--color-ground)',
          border: '1px solid var(--color-border)',
          borderRadius: '10px',
          padding: '8px 8px 8px 12px',
        }}>
          <textarea
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              e.target.style.height = 'auto'
              e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px'
            }}
            onKeyDown={handleKeyDown}
            placeholder="Tanyakan sesuatu..."
            style={{
              flex: 1,
              fontSize: '13px',
              backgroundColor: 'transparent',
              color: 'var(--color-text-primary)',
              fontFamily: 'inherit',
              resize: 'none',
              outline: 'none',
              border: 'none',
              lineHeight: '1.5',
              minHeight: '20px',
              maxHeight: '120px',
              overflowY: 'auto',
              padding: 0,
            }}
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || sending}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: input.trim() && !sending ? 'var(--color-primary)' : 'var(--color-border)',
              color: input.trim() && !sending ? 'white' : 'var(--color-text-tertiary)',
              cursor: input.trim() && !sending ? 'pointer' : 'not-allowed',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              transition: 'background-color 150ms ease-out',
            }}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M13 7L1 1l3 6-3 6 12-6z" fill="currentColor"/>
            </svg>
          </button>
        </div>
        <p style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', margin: '6px 0 0', textAlign: 'center' }}>
          Enter kirim · Shift+Enter baris baru
        </p>
      </div>

      <style>{`
        @keyframes bounce {
          0%, 80%, 100% { transform: scale(0.6); opacity: 0.3; }
          40% { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  )
}
