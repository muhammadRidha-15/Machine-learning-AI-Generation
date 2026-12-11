// filepath: src/features/settings/components/memory/StepCatalogSection.tsx

import { useCallback, useEffect, useState } from 'react'
import { IoArchiveOutline, IoWarningOutline } from 'react-icons/io5'
import { LuBoxes } from 'react-icons/lu'
import { Badge, Button, Card } from '../../../../shared/components/ui'
import { tauriInvoke } from '../../../../shared/utils/tauri'
import type { StepCatalogEntry, StepPhase } from '../../../../types'

const PHASE_LABEL: Record<StepPhase, string> = {
  pre_split: 'Pre-Split',
  post_split_feature: 'Post-Split',
  post_training: 'Post-Training',
}

const PHASE_VARIANT: Record<StepPhase, 'info' | 'primary' | 'warning'> = {
  pre_split: 'info',
  post_split_feature: 'primary',
  post_training: 'warning',
}

function EntryRow({
  entry,
  action,
}: {
  entry: StepCatalogEntry
  action?: React.ReactNode
}) {
  return (
    <li className="flex items-start justify-between gap-3 border-b border-border py-2 last:border-b-0">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-text-primary">{entry.display_name}</span>
          <code className="text-xs text-text-tertiary">{entry.step_type}</code>
          <Badge variant={PHASE_VARIANT[entry.phase]} size="sm">
            {PHASE_LABEL[entry.phase]}
          </Badge>
        </div>
        {entry.description && (
          <p className="mt-1 text-xs text-text-secondary">{entry.description}</p>
        )}
      </div>
      {action}
    </li>
  )
}

export function StepCatalogSection() {
  const [entries, setEntries] = useState<StepCatalogEntry[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [archiving, setArchiving] = useState<string | null>(null)
  const [showBuiltin, setShowBuiltin] = useState(false)

  const load = useCallback(async () => {
    try {
      const catalog = await tauriInvoke<StepCatalogEntry[]>('cmd_list_step_catalog')
      setEntries(catalog)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const handleArchive = useCallback(
    async (stepType: string) => {
      setArchiving(stepType)
      try {
        await tauriInvoke('cmd_archive_step_catalog_entry', { stepType })
        await load()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setArchiving(null)
      }
    },
    [load]
  )

  const customEntries = entries.filter(
    (entry) => entry.origin === 'custom' && entry.status === 'active'
  )
  const candidateEntries = entries.filter((entry) => entry.origin === 'candidate')
  const builtinEntries = entries.filter((entry) => entry.origin === 'builtin')

  return (
    <section className="space-y-3 border-t border-border pt-4">
      <div className="flex items-center gap-2">
        <LuBoxes size={16} className="text-primary" />
        <h4 className="text-sm font-semibold text-text-primary">Katalog Jenis Step</h4>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-md border border-error/20 bg-error-bg px-3 py-2 text-xs text-error">
          <IoWarningOutline size={14} />
          <span>{error}</span>
        </div>
      )}

      {isLoading && <p className="text-xs text-text-secondary">Memuat katalog step…</p>}

      {!isLoading && (
        <>
          <Card className="p-3">
            <h5 className="mb-1 text-xs font-semibold text-text-secondary">
              Step Kustom Aktif ({customEntries.length})
            </h5>
            {customEntries.length === 0 ? (
              <p className="text-xs text-text-tertiary">
                Belum ada step kustom yang dipromosikan ke katalog global.
              </p>
            ) : (
              <ul>
                {customEntries.map((entry) => (
                  <EntryRow
                    key={`custom-${entry.step_type}`}
                    entry={entry}
                    action={
                      <Button
                        variant="outline"
                        size="xs"
                        leftIcon={<IoArchiveOutline size={13} />}
                        isLoading={archiving === entry.step_type}
                        onClick={() => void handleArchive(entry.step_type)}
                      >
                        Arsipkan
                      </Button>
                    }
                  />
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-3">
            <h5 className="mb-1 text-xs font-semibold text-text-secondary">
              Kandidat Sesi ({candidateEntries.length})
            </h5>
            <p className="mb-2 text-xs text-text-tertiary">
              Kandidat dipromosikan otomatis saat finalisasi sesi jika lolos gerbang kualitas
              (AST valid, skor uji melampaui baseline, slug unik). Tidak dapat diarsipkan manual.
            </p>
            {candidateEntries.length === 0 ? (
              <p className="text-xs text-text-tertiary">Tidak ada kandidat pada sesi aktif.</p>
            ) : (
              <ul>
                {candidateEntries.map((entry) => (
                  <EntryRow
                    key={`candidate-${entry.step_type}`}
                    entry={entry}
                    action={
                      <Badge variant="warning" size="sm">
                        Kandidat Sesi
                      </Badge>
                    }
                  />
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-3">
            <div className="flex items-center justify-between">
              <h5 className="text-xs font-semibold text-text-secondary">
                Step Bawaan ({builtinEntries.length})
              </h5>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setShowBuiltin((prev) => !prev)}
              >
                {showBuiltin ? 'Sembunyikan' : 'Tampilkan'}
              </Button>
            </div>
            {showBuiltin && (
              <ul>
                {builtinEntries.map((entry) => (
                  <EntryRow key={`builtin-${entry.step_type}`} entry={entry} />
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </section>
  )
}
