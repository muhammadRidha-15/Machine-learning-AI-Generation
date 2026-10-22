// filepath: src/features/settings/components/provider/ProviderPicker.tsx

import { Card, Badge } from '../../../../shared/components/ui'
import {
  ProviderId,
  ProviderMeta,
  ProviderDraftMap,
  ProviderBaselineMap,
} from '../../settings.types'
import { isDraftDifferent } from '../../hooks/useProviderSettings'
import { LuCheck } from 'react-icons/lu'

export interface ProviderPickerProps {
  providers: ProviderMeta[]
  selectedId: ProviderId
  activeId: string
  onSelect: (id: ProviderId) => void
  draftMap?: ProviderDraftMap
  baselineMap?: ProviderBaselineMap
}

interface ProviderVisualConfig {
  acronym: string
  acronymClasses: string
  subtitle: string
}

const PROVIDER_VISUALS: Record<ProviderId, ProviderVisualConfig> = {
  '9router': {
    acronym: '9R',
    acronymClasses: 'bg-primary-subtle text-primary',
    subtitle: 'localhost:20128',
  },
  gemini: {
    acronym: 'G',
    acronymClasses: 'bg-info-subtle text-info',
    subtitle: 'Direct Cloud API',
  },
  claude: {
    acronym: 'CL',
    acronymClasses: 'bg-warning-subtle text-warning',
    subtitle: 'api.anthropic.com',
  },
  openai: {
    acronym: 'OA',
    acronymClasses: 'bg-success-subtle text-success',
    subtitle: 'api.openai.com',
  },
}

function getSubtitle(p: ProviderMeta, customBaseUrl?: string): string {
  const visual = PROVIDER_VISUALS[p.id]
  if (customBaseUrl && customBaseUrl.trim() !== '' && customBaseUrl.trim() !== p.endpoint) {
    try {
      const u = new URL(customBaseUrl)
      return u.host || customBaseUrl
    } catch {
      return customBaseUrl
    }
  }
  return visual?.subtitle || p.endpoint
}

export function ProviderPicker({
  providers,
  selectedId,
  activeId,
  onSelect,
  draftMap,
  baselineMap,
}: ProviderPickerProps) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <label className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
          Pilih Provider untuk Dikonfigurasi
        </label>
        <span className="text-[11px] text-text-tertiary">
          Tiap provider menyimpan draf in-memory independen
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {providers.map((p) => {
          const isSelected = selectedId === p.id
          const isActive = activeId === p.id
          const draft = draftMap?.[p.id]
          const baseline = baselineMap?.[p.id]
          const hasDraft = isDraftDifferent(draft, baseline)
          const visual = PROVIDER_VISUALS[p.id] || {
            acronym: p.id.slice(0, 2).toUpperCase(),
            acronymClasses: 'bg-surface-subtle text-text-secondary',
            subtitle: p.endpoint,
          }
          const subtitle = getSubtitle(p, draft?.baseUrl)

          const draftClass =
            hasDraft && !isSelected
              ? 'border-warning bg-warning-bg hover:bg-warning-subtle'
              : ''

          return (
            <Card
              key={p.id}
              variant={isSelected ? 'active' : 'interactive'}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              data-selected={isSelected ? 'true' : 'false'}
              data-testid={`provider-picker-${p.id}`}
              onClick={() => onSelect(p.id)}
              className={`relative p-3.5 h-auto w-full text-left flex flex-col items-stretch justify-between select-none ${draftClass}`}
            >
              <div className="flex items-start justify-between w-full">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${visual.acronymClasses}`}
                >
                  {visual.acronym}
                </div>
                {isActive ? (
                  <Badge variant="primary" size="sm">
                    <LuCheck className="w-2.5 h-2.5 stroke-[3]" />
                    Aktif
                    {hasDraft && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse ml-0.5"
                        title="Ada perubahan draf"
                      />
                    )}
                  </Badge>
                ) : hasDraft ? (
                  <Badge variant="warning" size="sm">
                    <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" />
                    Draf
                  </Badge>
                ) : (
                  <Badge variant="neutral" size="sm">
                    Tersedia
                  </Badge>
                )}
              </div>
              <div className="mt-3 text-left w-full">
                <div className="text-xs font-semibold text-text-primary truncate">
                  {p.label}
                </div>
                <div className="text-[11px] text-text-secondary mt-0.5 line-clamp-1 truncate">
                  {subtitle}
                </div>
              </div>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
