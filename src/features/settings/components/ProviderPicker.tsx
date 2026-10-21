// filepath: src/features/settings/components/ProviderPicker.tsx

import { Card, Badge } from '../../../shared/components/ui'
import {
  ProviderId,
  ProviderMeta,
  ProviderDraftMap,
  ProviderBaselineMap,
} from '../settings.types'
import { isDraftDifferent } from '../hooks/useProviderSettings'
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
    acronymClasses: 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300',
    subtitle: 'localhost:20128',
  },
  gemini: {
    acronym: 'G',
    acronymClasses: 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400',
    subtitle: 'Direct Cloud API',
  },
  claude: {
    acronym: 'CL',
    acronymClasses: 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400',
    subtitle: 'api.anthropic.com',
  },
  openai: {
    acronym: 'OA',
    acronymClasses: 'bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300',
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
        <label className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
          Pilih Provider untuk Dikonfigurasi
        </label>
        <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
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
            acronymClasses: 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300',
            subtitle: p.endpoint,
          }
          const subtitle = getSubtitle(p, draft?.baseUrl)

          let cardStyle =
            'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 hover:bg-neutral-50 dark:hover:bg-neutral-800/40 hover:border-neutral-300 dark:hover:border-neutral-700'
          if (isSelected) {
            cardStyle =
              'border-2 border-emerald-600 dark:border-emerald-500 bg-emerald-50/30 dark:bg-emerald-950/20 shadow-xs'
          } else if (hasDraft) {
            cardStyle =
              'border border-amber-300 dark:border-amber-700/80 bg-amber-50/20 dark:bg-amber-950/10 hover:bg-amber-50/40'
          }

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
              className={`relative p-3.5 h-auto w-full text-left flex flex-col items-stretch justify-between transition-all select-none ${cardStyle}`}
            >
              <div className="flex items-start justify-between w-full">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${visual.acronymClasses}`}
                >
                  {visual.acronym}
                </div>
                {isActive ? (
                  <Badge
                    variant="primary"
                    size="sm"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-600 dark:bg-emerald-600 text-white border-0"
                  >
                    <LuCheck className="w-2.5 h-2.5 stroke-[3]" />
                    Aktif
                    {hasDraft && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse ml-0.5"
                        title="Ada perubahan draf"
                      />
                    )}
                  </Badge>
                ) : hasDraft ? (
                  <Badge
                    variant="warning"
                    size="sm"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                    Draf
                  </Badge>
                ) : (
                  <Badge
                    variant="neutral"
                    size="sm"
                    className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border-0"
                  >
                    Tersedia
                  </Badge>
                )}
              </div>
              <div className="mt-3 text-left w-full">
                <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                  {p.label}
                </div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1 truncate">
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
