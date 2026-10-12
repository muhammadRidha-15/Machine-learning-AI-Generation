import { useState, useEffect, useRef } from 'react'
import type { PlanningProgressEvent } from '../../hooks/usePipelinePlanningProgress'

interface StepProgressIndicatorProps {
  progress: PlanningProgressEvent
}

const CIRCLE_COUNT = 4

const PULSE_KEYFRAMES = `
@keyframes stepPulse {
  0% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.7);
  }
  50% {
    transform: scale(1.12);
    box-shadow: 0 0 0 10px rgba(34, 197, 94, 0);
  }
  100% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(34, 197, 94, 0);
  }
}
`

const PLANNING_SUB_MESSAGES: Record<number, string[]> = {
  1: [
    'Menganalisis karakteristik dataset dan parameter target...',
    'Meninjau struktur tipe data dan profil kolom...',
  ],
  2: [
    'AI sedang merancang urutan card tahapan pipeline...',
    'Menganalisis keterkaitan fitur dan pemilihan algoritma...',
    'Menyusun kerangka card preprocessing dan training...',
  ],
  3: [
    'AI sedang menyelaraskan parameter teknis card pipeline...',
    'Menyesuaikan strategi imputasi dan encoding kolom...',
    'Mengoptimasi parameter card sesuai karakteristik data...',
  ],
  4: [
    'Memvalidasi script eksekusi dan dependensi pipeline...',
    'Memeriksa integritas library procedural...',
  ],
}

export function StepProgressIndicator({ progress }: StepProgressIndicatorProps) {
  const [displayItem, setDisplayItem] = useState<PlanningProgressEvent>(progress)
  const [animPhase, setAnimPhase] = useState<'in' | 'out'>('in')

  const progressRef = useRef(progress)
  progressRef.current = progress

  // ── 1. Sinkronisasi Event Progres dari Props / Backend ──
  useEffect(() => {
    if (
      progress.phase === displayItem.phase &&
      progress.step === displayItem.step &&
      progress.status === displayItem.status &&
      progress.message === displayItem.message
    ) {
      return
    }

    setAnimPhase('out')
    const timer = setTimeout(() => {
      setDisplayItem(progressRef.current)
      setAnimPhase('in')
    }, 140)

    return () => clearTimeout(timer)
  }, [progress.phase, progress.step, progress.status, progress.message, displayItem.phase, displayItem.step, displayItem.status, displayItem.message])

  // ── 2. Rotasi Sub-Teks Dinamis Saat AI Sedang Berpikir (Fase 1 in_progress) ──
  useEffect(() => {
    const isPlanning = (displayItem.phase ?? 'planning') === 'planning'
    if (!isPlanning || displayItem.status !== 'in_progress') {
      return
    }

    const messages = PLANNING_SUB_MESSAGES[displayItem.step]
    if (!messages || messages.length <= 1) {
      return
    }

    let currentIndex = messages.indexOf(displayItem.message)
    if (currentIndex === -1) currentIndex = 0

    const interval = setInterval(() => {
      currentIndex = (currentIndex + 1) % messages.length
      const nextMessage = messages[currentIndex]

      setAnimPhase('out')
      setTimeout(() => {
        setDisplayItem((prev) => ({
          ...prev,
          message: nextMessage,
        }))
        setAnimPhase('in')
      }, 140)
    }, 3400)

    return () => clearInterval(interval)
  }, [displayItem.phase, displayItem.step, displayItem.status])

  const isPlanning = (displayItem.phase ?? 'planning') === 'planning'
  const isCompleted = displayItem.status === 'completed'

  const effectiveStep = Math.max(1, displayItem.step)
  const cycle = isPlanning ? 0 : Math.floor((effectiveStep - 1) / CIRCLE_COUNT)
  const positionInCycle = isPlanning
    ? Math.min(CIRCLE_COUNT - 1, effectiveStep - 1)
    : (effectiveStep - 1) % CIRCLE_COUNT

  // Judul teks dinamis per fase
  const title = isPlanning
    ? isCompleted
      ? `Tahap ${displayItem.step} Selesai: ${displayItem.step_name}`
      : `Tahap ${displayItem.step}/4: ${displayItem.step_name}`
    : isCompleted
      ? `Card ${displayItem.step} Selesai: ${displayItem.step_name}`
      : `Menyiapkan Card ${displayItem.step}/${displayItem.total_steps || 6}: ${displayItem.step_name}`

  return (
    <div
      style={{
        width: '100%',
        maxWidth: '380px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '14px',
      }}
    >
      <style>{PULSE_KEYFRAMES}</style>

      {/* ── Badge Fase (Sintesis AI vs Konfigurasi Card) ── */}
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '2px 10px',
          borderRadius: 'var(--radius-full)',
          backgroundColor: 'rgba(34, 197, 94, 0.1)',
          border: '1px solid rgba(34, 197, 94, 0.25)',
          color: 'var(--color-success, #16a34a)',
          fontSize: '12px',
          fontWeight: 600,
          letterSpacing: '0.02em',
        }}
      >
        <span
          style={{
            width: '6px',
            height: '6px',
            borderRadius: '50%',
            backgroundColor: 'var(--color-success, #22c55e)',
            display: 'inline-block',
            boxShadow: '0 0 6px rgba(34, 197, 94, 0.8)',
          }}
        />
        {isPlanning
          ? 'Fase 1: Sintesis AI Pipeline'
          : `Fase 2: Konfigurasi Card (${displayItem.step}/${displayItem.total_steps || 6})`}
      </div>

      {/* ── 4 Bulatan Hijau dengan Garis Penghubung Tebal & Animasi Denyut ── */}
      <div
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        {Array.from({ length: CIRCLE_COUNT }, (_, i) => {
          const circleNum = cycle * CIRCLE_COUNT + i + 1
          const isActive = isPlanning && isCompleted && effectiveStep === CIRCLE_COUNT
            ? true
            : i <= positionInCycle
          const isCurrent = i === positionInCycle && !isCompleted
          const isLineActive = isPlanning && isCompleted && effectiveStep === CIRCLE_COUNT
            ? true
            : i < positionInCycle

          return (
            <div
              key={i}
              style={{
                display: 'flex',
                alignItems: 'center',
                flex: i < CIRCLE_COUNT - 1 ? 1 : 'none',
              }}
            >
              {/* Bulatan */}
              <div
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '14px',
                  fontWeight: 600,
                  border: '2.5px solid',
                  borderColor: isActive ? 'var(--color-success, #22c55e)' : 'var(--color-border)',
                  backgroundColor: isActive ? 'var(--color-success, #22c55e)' : 'var(--color-surface)',
                  color: isActive ? '#ffffff' : 'var(--color-text-secondary)',
                  boxShadow: isCurrent
                    ? '0 0 14px rgba(34, 197, 94, 0.5)'
                    : 'none',
                  animation: isCurrent ? 'stepPulse 1.6s ease-in-out infinite' : 'none',
                  transform: isCurrent ? 'scale(1.1)' : 'scale(1)',
                  transition: 'background-color 0.35s ease, border-color 0.35s ease, color 0.35s ease',
                  flexShrink: 0,
                }}
              >
                {circleNum}
              </div>

              {/* Garis Penghubung Sedikit Tebal (4px) */}
              {i < CIRCLE_COUNT - 1 && (
                <div
                  style={{
                    flex: 1,
                    height: '4px',
                    margin: '0 6px',
                    borderRadius: 'var(--radius-xs)',
                    backgroundColor: isLineActive
                      ? 'var(--color-success, #22c55e)'
                      : 'var(--color-border)',
                    transition: 'background-color 0.4s ease',
                  }}
                />
              )}
            </div>
          )
        })}
      </div>

      {/* ── Animasi Teks Real-Time Hijau (In-and-Out dari Bawah ke Atas dan Turun ke Bawah) ── */}
      <div
        style={{
          width: '100%',
          minHeight: '52px',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            transform: animPhase === 'in' ? 'translateY(0)' : 'translateY(16px)',
            opacity: animPhase === 'in' ? 1 : 0,
            transition:
              animPhase === 'in'
                ? 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease-out'
                : 'transform 140ms ease-in, opacity 140ms ease-in',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '4px',
            textAlign: 'center',
          }}
        >
          <h4
            style={{
              fontSize: '14px',
              fontWeight: 600,
              color: 'var(--color-success, #16a34a)',
              margin: 0,
            }}
          >
            {title}
          </h4>
          <p
            style={{
              fontSize: '12px',
              color: 'var(--color-success, #22c55e)',
              margin: 0,
              lineHeight: 1.4,
              opacity: 0.9,
            }}
          >
            {displayItem.message}
          </p>
        </div>
      </div>
    </div>
  )
}
