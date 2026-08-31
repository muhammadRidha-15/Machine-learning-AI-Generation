import { LuBrain } from 'react-icons/lu'
import { IoSparklesSharp } from 'react-icons/io5'

interface StepMemoryBadgeProps {
  memoryUsed?: string | null
  isUserCreated?: boolean
}

export function StepMemoryBadge({ memoryUsed, isUserCreated }: StepMemoryBadgeProps) {
  if (!memoryUsed && !isUserCreated) {
    return null
  }

  if (isUserCreated) {
    return (
      <div
        className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
        title="Step ini dipetakan dari script kustom yang terbukti sukses di sesi sebelumnya"
      >
        <IoSparklesSharp className="h-3 w-3 text-emerald-500" />
        <span>Step Kustom Memori Anda</span>
      </div>
    )
  }

  return (
    <div
      className="inline-flex items-center gap-1 rounded-full border border-[var(--color-sage-border,#3D7A5F44)] bg-[var(--color-sage-bg,#3D7A5F11)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-sage,#3D7A5F)] dark:text-emerald-400"
      title={`Menggunakan konteks ingatan historis: ${memoryUsed}`}
    >
      <LuBrain className="h-3 w-3" />
      <span>Dioptimasi Memori AI</span>
    </div>
  )
}
