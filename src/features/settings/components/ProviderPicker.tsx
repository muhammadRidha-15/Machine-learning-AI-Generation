// filepath: src/features/settings/components/ProviderPicker.tsx

import { Button, Badge } from '../../../shared/components/ui'
import { ProviderId, ProviderMeta } from '../settings.types'

interface ProviderPickerProps {
  providers: ProviderMeta[]
  selectedId: ProviderId
  activeId: string
  onSelect: (id: ProviderId) => void
}

export function ProviderPicker({
  providers,
  selectedId,
  activeId,
  onSelect,
}: ProviderPickerProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {providers.map((p) => {
        const isSelected = selectedId === p.id
        const isActive = activeId === p.id

        return (
          <Button
            key={p.id}
            type="button"
            variant={isSelected ? 'primary' : 'secondary'}
            size="sm"
            data-selected={isSelected ? 'true' : 'false'}
            data-testid={`provider-picker-${p.id}`}
            onClick={() => onSelect(p.id)}
            className="flex items-center gap-2"
          >
            <span>{p.label}</span>
            {isActive && (
              <Badge
                variant={isSelected ? 'neutral' : 'primary'}
                size="sm"
                className="text-[10px] uppercase font-semibold"
              >
                AKTIF
              </Badge>
            )}
          </Button>
        )
      })}
    </div>
  )
}
