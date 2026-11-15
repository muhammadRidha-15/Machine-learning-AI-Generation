import { LuCircleCheck, LuTarget, LuBrain, LuGitBranch } from 'react-icons/lu'
import { Card, Badge } from '../../../../shared/components/ui'
import type { ObjectiveSpec } from '../../interview.types'

interface ObjectiveSpecHeaderProps {
  spec: ObjectiveSpec
  currentDisplayAlgo: string
}

export function ObjectiveSpecHeader({ spec, currentDisplayAlgo }: ObjectiveSpecHeaderProps) {
  const isMulti = spec.training_mode === 'multi'
  const candidates = spec.multi_model_candidates ?? []

  return (
    <>
      {/* Title Bar */}
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <LuCircleCheck className="w-5 h-5 text-primary" />
          <h3 className="text-sm font-semibold text-text-primary m-0">
            Spesifikasi Proyek Machine Learning
          </h3>
        </div>
        <Badge variant="primary" size="md">Siap Direview</Badge>
      </div>

      {/* 60/40 Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">

        {/* LEFT — 60% / 7 cols: Narrative */}
        <div className="lg:col-span-7 flex flex-col justify-between p-4 rounded-xl bg-primary/5 border border-primary/20 relative overflow-hidden">
          <div className="absolute left-0 top-0 bottom-0 w-1 bg-primary rounded-l-xl" />

          <div className="space-y-2 pl-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="p-1 rounded bg-primary/15 text-primary">
                  <LuTarget className="w-3.5 h-3.5" />
                </span>
                <span className="text-xs font-bold uppercase tracking-wider text-primary">
                  Tujuan Analisis &amp; Hipotesis
                </span>
              </div>
              <span className="text-[11px] text-text-tertiary font-mono">Narasi AI Planner</span>
            </div>

            <p className="text-xs md:text-sm text-text-primary leading-relaxed pl-0">
              {spec.objective_text}
            </p>
          </div>

          <div className="pt-3 mt-3 pl-2 border-t border-primary/15 flex items-center justify-between text-xs text-text-secondary">
            <span className="inline-flex items-center gap-1.5 text-[11px]">
              <span className="w-1.5 h-1.5 rounded-full bg-primary" />
              {spec.target_column ? `Target: ${spec.target_column}` : 'Target tidak disetel'}
            </span>
          </div>
        </div>

        {/* RIGHT — 40% / 5 cols: Technical Parameters */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-2.5">

          {/* Tile 1: Tipe Masalah ML */}
          <Card className="p-3 flex items-center gap-2.5 flex-1">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="w-7 h-7 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <LuGitBranch className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider block">
                  Tipe Masalah
                </span>
                <span className="text-xs font-bold text-text-primary uppercase break-words">
                  {spec.problem_type ? spec.problem_type.replace(/_/g, ' ') : '-'}
                </span>
              </div>
            </div>
          </Card>

          {/* Tile 2: Kolom Target */}
          <Card className="p-3 flex items-center gap-2.5 flex-1">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="w-7 h-7 rounded-md bg-sienna/10 text-sienna dark:text-sienna-light flex items-center justify-center shrink-0">
                <LuTarget className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider block">
                  Kolom Target
                </span>
                <span className="font-mono text-xs font-bold text-sienna dark:text-sienna-light bg-sienna/10 px-1.5 py-0.5 rounded break-words">
                  {spec.target_column || '(Tanpa Target)'}
                </span>
              </div>
            </div>
          </Card>

          {/* Tile 3: Algoritma / Strategi Pelatihan */}
          <Card className="p-3 flex items-center gap-2.5 flex-1">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <LuBrain className="w-4 h-4" />
              </div>
              <div className="min-w-0 break-words">
                <span className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider block">
                  {isMulti ? 'Strategi Pelatihan' : 'Algoritma Terpilih'}
                </span>
                {isMulti ? (
                  <>
                    <Badge variant="primary" size="sm">
                      Multi-Model ({candidates.length} Model)
                    </Badge>
                    {candidates.length > 0 && (
                      <span className="mt-1 block text-xs font-medium text-text-primary break-words">
                        Model: {candidates.join(', ')}
                      </span>
                    )}
                    {spec.algorithm && currentDisplayAlgo && (
                      <span className="mt-1 block text-xs text-text-tertiary">
                        Baseline: {currentDisplayAlgo}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-xs font-bold text-text-primary">
                    {currentDisplayAlgo}
                  </span>
                )}
              </div>
            </div>
          </Card>

        </div>
      </div>
    </>
  )
}
