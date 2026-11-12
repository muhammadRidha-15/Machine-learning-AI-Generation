import { LuSparkles } from 'react-icons/lu'
import { Badge, Card } from '../../../../shared/components/ui'

export interface ScoredAlgorithm { name: string; isTopRec: boolean; confidence: number; explanation: string }
interface AlgorithmSelectionGridProps {
  scoredAlgorithms: ScoredAlgorithm[]; selectedAlgorithm: string | null; currentDisplayAlgo: string
  onSelectAlgorithm: (name: string) => void; isMultiModel?: boolean; disabled?: boolean
}

export function AlgorithmSelectionGrid({ scoredAlgorithms, selectedAlgorithm, currentDisplayAlgo, onSelectAlgorithm, isMultiModel = false, disabled = false }: AlgorithmSelectionGridProps) {
  const locked = disabled || isMultiModel
  return (
    <Card className="flex flex-col gap-3 p-4">
      <h4 className="flex items-center gap-2 text-xs font-semibold text-text-primary"><LuSparkles className="text-primary" />Rekomendasi Algoritma Berbasis Data</h4>
      <p className="text-xs text-text-secondary">{isMultiModel ? 'Kandidat Multi-Model diatur di atas.' : 'Pilih algoritma sebagai draft, lalu tekan Ubah untuk menerapkan.'}</p>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {scoredAlgorithms.map(item => {
          const selected = !isMultiModel && (selectedAlgorithm || currentDisplayAlgo) === item.name
          return <Card key={item.name} variant={selected ? 'active' : locked ? 'default' : 'interactive'}
            role="button" aria-label={item.name} aria-pressed={selected} aria-disabled={locked} tabIndex={locked ? -1 : 0}
            onClick={locked ? undefined : () => onSelectAlgorithm(item.name)} className={`flex min-w-0 flex-col gap-2 p-3 ${locked ? 'opacity-60' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="break-words text-xs font-semibold text-text-primary">{item.name}</span>
              {item.isTopRec && <Badge variant="primary">AI Best</Badge>}
            </div>
            <div className="flex items-center gap-2">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, item.confidence))}%` }} /></div>
              <span className="text-xs tabular-nums text-text-secondary">{item.confidence}%</span>
            </div>
            <p className="text-xs leading-relaxed text-text-secondary">{item.explanation}</p>
          </Card>
        })}
      </div>
    </Card>
  )
}
