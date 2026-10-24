import { IoMdSettings } from 'react-icons/io'
import { LuRotateCcw, LuFilePlus } from 'react-icons/lu'

export interface FileDropdownProps {
  onNewFile?: () => void
  onResetWorkspace?: () => void
  onOpenSettings: () => void
  onClose: () => void
}

const menuItemBase =
  'flex items-center justify-between gap-3 px-3 py-1.5 text-xs text-text-primary bg-transparent border-none w-full text-left whitespace-nowrap hover:bg-surface transition-colors duration-150 cursor-pointer'

export function FileDropdown({ onNewFile, onResetWorkspace, onOpenSettings, onClose }: FileDropdownProps) {
  const fire = (fn: () => void) => {
    fn()
    onClose()
  }

  return (
    <div className="absolute top-full left-0 mt-1 min-w-[200px] w-max bg-surface-raised border border-border rounded-sm shadow-[0_8px_24px_rgba(0,0,0,0.2)] py-1 flex flex-col z-[100]">
      {onNewFile && (
        <button className={menuItemBase} onClick={() => fire(onNewFile)}>
          <div className="flex items-center gap-2">
            <LuFilePlus size={15} className="text-text-secondary" />
            <span>File Baru (New File)</span>
          </div>
        </button>
      )}

      {onResetWorkspace && (
        <button className={menuItemBase} onClick={() => fire(onResetWorkspace)}>
          <div className="flex items-center gap-2">
            <LuRotateCcw size={14} className="text-text-secondary" />
            <span>Reset Workspace</span>
          </div>
        </button>
      )}

      <button className={menuItemBase} onClick={() => fire(onOpenSettings)}>
        <div className="flex items-center gap-2">
          <IoMdSettings size={15} className="text-text-tertiary" />
          <span>Pengaturan...</span>
        </div>
      </button>
    </div>
  )
}
