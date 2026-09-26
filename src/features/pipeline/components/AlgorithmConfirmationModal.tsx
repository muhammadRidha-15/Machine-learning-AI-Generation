import React, { useState, useEffect } from 'react'
import { LuLock, LuCircleCheck, LuX, LuLayers, LuZap } from 'react-icons/lu'
import { IoBulbSharp } from 'react-icons/io5'
import { getAlgorithmsByCategory } from '../../../types/algorithms'

interface AlgorithmConfirmationModalProps {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
  algorithmName: string
  planMode: 'auto' | 'manual'
  trainingMode: 'single' | 'multi'
  onTrainingModeChange: (mode: 'single' | 'multi') => void
  candidates: string[]
  onCandidatesChange: (candidates: string[]) => void
  problemType?: string
}

export const AlgorithmConfirmationModal: React.FC<AlgorithmConfirmationModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  algorithmName,
  planMode,
  trainingMode,
  onTrainingModeChange,
  candidates,
  onCandidatesChange,
  problemType = 'classification',
}) => {
  const isRegression = problemType.toLowerCase().includes('regress')
  const defaultList = isRegression
    ? ['Ridge', 'Random Forest Regressor', 'Gradient Boosting Regressor']
    : ['Logistic Regression', 'Random Forest Classifier', 'Gradient Boosting Classifier']

  useEffect(() => {
    if (isOpen && candidates.length === 0) {
      const initial = Array.from(new Set([algorithmName, ...defaultList]))
      onCandidatesChange(initial)
    }
  }, [isOpen, algorithmName, candidates.length, defaultList, onCandidatesChange])

  const [selectedToAdd, setSelectedToAdd] = useState('')

  if (!isOpen) return null

  const category = isRegression ? 'regression' : 'classification'
  const availableAlgMeta = getAlgorithmsByCategory(category)
  const availableToAdd = availableAlgMeta
    .map((a) => a.name)
    .filter((name) => !candidates.includes(name))

  const handleRemoveCandidate = (nameToRemove: string) => {
    if (candidates.length <= 2) return
    onCandidatesChange(candidates.filter((c) => c !== nameToRemove))
  }

  const handleAddCandidate = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value
    if (val && !candidates.includes(val)) {
      onCandidatesChange([...candidates, val])
      setSelectedToAdd('')
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100,
        backdropFilter: 'blur(4px)',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '480px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '16px',
          overflow: 'hidden',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '20px 24px 16px',
            borderBottom: '1px solid var(--color-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                backgroundColor: 'rgba(16, 185, 129, 0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <LuLock size={20} color="#10b981" />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                Konfirmasi Algoritma & Mode Pelatihan
              </h3>
              <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                Kunci pilihan untuk perancangan pipeline
              </span>
            </div>
          </div>

          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-secondary)',
              cursor: 'pointer',
              padding: '4px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <LuX size={18} />
          </button>
        </div>

        {/* Content */}
        <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '14px', maxHeight: '68vh', overflowY: 'auto' }}>
          {/* Selected primary algorithm */}
          <div
            style={{
              padding: '12px 16px',
              borderRadius: '10px',
              backgroundColor: 'var(--color-surface-raised, rgba(0, 0, 0, 0.03))',
              border: '1px solid var(--color-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <span style={{ fontSize: '11px', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Algoritma Utama
              </span>
              <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {algorithmName}
              </div>
            </div>

            <span
              style={{
                fontSize: '11px',
                fontWeight: 600,
                color: '#10b981',
                backgroundColor: 'rgba(16, 185, 129, 0.12)',
                padding: '3px 10px',
                borderRadius: '12px',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {planMode === 'auto' ? 'Otomatis AI' : 'Pilih Manual'}
            </span>
          </div>

          {/* Training Mode Selection */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              Pilih Strategi Pelatihan:
            </span>

            <div style={{ display: 'flex', gap: '10px' }}>
              {/* Single Model Option */}
              <div
                onClick={() => onTrainingModeChange('single')}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: '10px',
                  border: trainingMode === 'single' ? '2px solid var(--color-primary, #3D7A5F)' : '1px solid var(--color-border)',
                  backgroundColor: trainingMode === 'single' ? 'rgba(61, 122, 95, 0.08)' : 'var(--color-ground)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  transition: 'all 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <LuZap size={14} color={trainingMode === 'single' ? 'var(--color-primary, #3D7A5F)' : 'var(--color-text-secondary)'} />
                  <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>Satu Model</span>
                </div>
                <span style={{ fontSize: '11px', color: 'var(--color-text-secondary)', lineHeight: 1.3 }}>
                  Latih langsung model terpilih (cepat).
                </span>
              </div>

              {/* Multi Model Option */}
              <div
                onClick={() => onTrainingModeChange('multi')}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: '10px',
                  border: trainingMode === 'multi' ? '2px solid var(--color-primary, #3D7A5F)' : '1px solid var(--color-border)',
                  backgroundColor: trainingMode === 'multi' ? 'rgba(61, 122, 95, 0.08)' : 'var(--color-ground)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  position: 'relative',
                  transition: 'all 0.15s ease',
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    top: '-7px',
                    right: '8px',
                    fontSize: '9px',
                    fontWeight: 700,
                    color: '#ffffff',
                    backgroundColor: 'var(--color-primary, #3D7A5F)',
                    padding: '1px 6px',
                    borderRadius: '8px',
                    textTransform: 'uppercase',
                  }}
                >
                  Recommended
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <LuLayers size={14} color={trainingMode === 'multi' ? 'var(--color-primary, #3D7A5F)' : 'var(--color-text-secondary)'} />
                  <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>Multi-Model</span>
                </div>
                <span style={{ fontSize: '11px', color: 'var(--color-text-secondary)', lineHeight: 1.3 }}>
                  Evaluasi kandidat via 5-Fold CV.
                </span>
              </div>
            </div>
          </div>

          {/* Multi-Model Candidates List if active */}
          {trainingMode === 'multi' && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                backgroundColor: 'var(--color-ground)',
                border: '1px solid var(--color-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  Kandidat yang Dievaluasi ({candidates.length})
                </span>
                <span style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>Min 2 model</span>
              </div>

              {/* Chips */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {candidates.map((cand) => (
                  <div
                    key={cand}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '4px 10px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--color-surface)',
                      border: '1px solid var(--color-border)',
                      fontSize: '12px',
                      fontWeight: 500,
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    <span>{cand}</span>
                    {candidates.length > 2 && (
                      <button
                        onClick={() => handleRemoveCandidate(cand)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--color-text-tertiary)',
                          cursor: 'pointer',
                          padding: 0,
                          display: 'flex',
                          alignItems: 'center',
                        }}
                        title="Hapus kandidat"
                      >
                        <LuX size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Add Candidate Dropdown */}
              {availableToAdd.length > 0 && (
                <div style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <select
                    value={selectedToAdd}
                    onChange={handleAddCandidate}
                    style={{
                      flex: 1,
                      padding: '6px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--color-border)',
                      backgroundColor: 'var(--color-surface)',
                      color: 'var(--color-text-primary)',
                      fontSize: '12px',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="">+ Tambah Kandidat Lain...</option>
                    {availableToAdd.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
            <IoBulbSharp style={{ fontSize: '14px', color: '#eab308', flexShrink: 0, marginTop: '2px' }} />
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--color-text-secondary)', fontStyle: 'italic', lineHeight: 1.4 }}>
              {trainingMode === 'multi'
                ? 'Pada mode multi-model, setiap kandidat akan diuji dengan 5-fold cross-validation pada data latih. Model dengan skor tertinggi otomatis terpilih.'
                : 'Pilihan algoritma akan dikunci untuk pembuatan pipeline tunggal.'}
            </p>
          </div>
        </div>

        {/* Actions */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '10px',
            padding: '16px 24px',
            borderTop: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-ground)',
          }}
        >
          <button
            onClick={onClose}
            style={{
              padding: '8px 16px',
              borderRadius: '8px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              fontSize: '13px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Batal
          </button>
          <button
            onClick={onConfirm}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: '#ffffff',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
            }}
          >
            <LuCircleCheck size={16} /> Konfirmasi & Mulai Pipeline
          </button>
        </div>
      </div>
    </div>
  )
}
