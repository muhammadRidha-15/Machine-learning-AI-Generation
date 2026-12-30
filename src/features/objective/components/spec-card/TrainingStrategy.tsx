import { LuLayers, LuX, LuZap } from 'react-icons/lu'
import { Badge, Button, Card, Select } from '../../../../shared/components/ui'
import { getAlgorithmsByCategory } from '../../../../types/algorithms'
import type { TaskTypeDescriptor } from '../../../../shared/types/taskTypes'

interface Props {
  mode: 'single' | 'multi'; algorithm: string; candidates: string[]; taskType: TaskTypeDescriptor; disabled: boolean
  onMode: (mode: 'single' | 'multi') => void; onCandidates: (names: string[]) => void
}

export function TrainingStrategy({ mode, algorithm, candidates, taskType, disabled, onMode, onCandidates }: Props) {
  const allowMulti = taskType.defaultCandidates.length > 0
  const available = taskType.algorithmCategories
    .flatMap(category => getAlgorithmsByCategory(category))
    .map(a => a.name).filter(name => !candidates.includes(name))
  return (
    <Card className="flex flex-col gap-3 p-4">
      <h4 className="text-xs font-semibold text-text-primary">Strategi pelatihan (draft)</h4>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button variant={mode === 'single' ? 'primary' : 'secondary'} disabled={disabled} onClick={() => onMode('single')} leftIcon={<LuZap />}>Satu Model</Button>
        {allowMulti && <Button variant={mode === 'multi' ? 'primary' : 'secondary'} disabled={disabled} onClick={() => onMode('multi')} leftIcon={<LuLayers />}>Multi-Model</Button>}
      </div>
      <p className="text-xs text-text-secondary">{mode === 'single' ? `Model terpilih: ${algorithm || 'Belum dipilih'}.` : 'Evaluasi empiris kandidat melalui 5-Fold Cross Validation. Minimal 2 model.'}</p>
      {mode === 'multi' && <>
        <div className="flex flex-wrap gap-2">
          {candidates.map(name => <Badge key={name} className="max-w-full gap-1 break-words">
            {name}
            <Button variant="ghost" size="xs" disabled={disabled || candidates.length <= 2} aria-label={`Hapus kandidat ${name}`} onClick={() => onCandidates(candidates.filter(c => c !== name))}><LuX aria-hidden="true" /></Button>
          </Badge>)}
        </div>
        {available.length > 0 && <Select aria-label="Tambah kandidat model" value="" disabled={disabled} onChange={e => { if (e.target.value) onCandidates([...candidates, e.target.value]) }}>
          <option value="">Tambah kandidat...</option>
          {available.map(name => <option key={name} value={name}>{name}</option>)}
        </Select>}
      </>}
    </Card>
  )
}
