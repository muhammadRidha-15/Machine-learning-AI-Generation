import { LuSlidersHorizontal } from 'react-icons/lu'
import { Card, Badge } from '../../../../shared/components/ui'

interface TrainingStrategySectionProps {
  tuningMode: 'quick' | 'balanced' | 'thorough'
  setTuningMode: (mode: 'quick' | 'balanced' | 'thorough') => void
}

export function TrainingStrategySection({
  tuningMode,
  setTuningMode,
}: TrainingStrategySectionProps) {
  return (
    <div className="flex flex-col gap-2 p-3 sm:p-4 rounded-lg bg-surface border border-border">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
          <LuSlidersHorizontal className="w-3.5 h-3.5 text-primary" />
          Penyesuaian Hyperparameter (Tuning):
        </span>
        <span className="text-xs text-text-tertiary">
          RandomizedSearchCV
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {/* Quick Mode */}
        <Card
          variant={tuningMode === 'quick' ? 'active' : 'interactive'}
          role="button"
          tabIndex={0}
          onClick={() => setTuningMode('quick')}
          className={`p-2.5 flex flex-col justify-between gap-1.5 transition-all text-left ${
            tuningMode === 'quick' ? 'bg-primary/5 border-primary' : 'bg-ground border-border-subtle'
          }`}
        >
          <span className="text-xs font-semibold text-text-primary leading-tight">
            Cepat (Quick)
          </span>
          <span className="text-[10px] text-text-secondary leading-snug">
            Default scikit-learn.
          </span>
        </Card>

        {/* Balanced Mode */}
        <Card
          variant={tuningMode === 'balanced' ? 'active' : 'interactive'}
          role="button"
          tabIndex={0}
          onClick={() => setTuningMode('balanced')}
          className={`p-2.5 flex flex-col justify-between gap-1.5 transition-all text-left ${
            tuningMode === 'balanced' ? 'bg-primary/5 border-primary' : 'bg-ground border-border-subtle'
          }`}
        >
          <div className="flex items-start justify-between gap-1.5">
            <span className="text-xs font-semibold text-text-primary leading-tight">
              Seimbang (Balanced)
            </span>
            <Badge
              variant="primary"
              size="sm"
              className="text-[10px] px-1.5 py-0 font-medium shrink-0"
            >
              Recommended
            </Badge>
          </div>
          <span className="text-[10px] text-text-secondary leading-snug">
            10 iterasi pencarian.
          </span>
        </Card>

        {/* Thorough Mode */}
        <Card
          variant={tuningMode === 'thorough' ? 'active' : 'interactive'}
          role="button"
          tabIndex={0}
          onClick={() => setTuningMode('thorough')}
          className={`p-2.5 flex flex-col justify-between gap-1.5 transition-all text-left ${
            tuningMode === 'thorough' ? 'bg-primary/5 border-primary' : 'bg-ground border-border-subtle'
          }`}
        >
          <span className="text-xs font-semibold text-text-primary leading-tight">
            Mendalam (Thorough)
          </span>
          <span className="text-[10px] text-text-secondary leading-snug">
            30 iterasi pencarian.
          </span>
        </Card>
      </div>
    </div>
  )
}
