import { IoMdSettings } from 'react-icons/io'
import { LuCheck, LuFilePenLine, LuFilePlus, LuFolderOpen, LuRotateCcw, LuSave } from 'react-icons/lu'
import { Button } from '../../shared/components/ui/Button'
import { menuItemBase, fireAndClose } from './navbar.utils'

export interface FileDropdownProps {
  onNewFile?: () => void
  onOpenProject?: () => void
  onSaveProject?: () => void
  onSaveProjectAs?: () => void
  onResetWorkspace?: () => void
  autoSaveEnabled?: boolean
  autoSaveStatus?: string
  onAutoSaveChange?: (enabled: boolean) => void
  onOpenSettings: () => void
  onClose: () => void
}

function CheckMark({ visible }: { visible?: boolean }) {
  return (
    <span className="flex items-center justify-end w-4 h-4 shrink-0 ml-6" aria-hidden="true">
      {visible && <LuCheck size={14} className="text-primary" />}
    </span>
  )
}

export function FileDropdown({ onNewFile, onOpenProject, onSaveProject, onSaveProjectAs, onResetWorkspace, autoSaveEnabled = false, autoSaveStatus = 'Tidak aktif', onAutoSaveChange, onOpenSettings, onClose }: FileDropdownProps) {
  const fire = (fn: () => unknown) => fireAndClose(fn, onClose)

  return (
    <div id="file-actions" role="group" aria-label="Aksi File" className="absolute top-full left-0 mt-1 min-w-[200px] w-max bg-surface-raised border border-border rounded-sm shadow-[0_8px_24px_rgba(0,0,0,0.2)] py-1 flex flex-col z-[100] before:content-[''] before:absolute before:-top-1.5 before:left-0 before:right-0 before:h-1.5">
      {onNewFile && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onNewFile)}>
          <span className="flex items-center justify-center w-4 h-4 shrink-0 text-text-secondary">
            <LuFilePlus size={15} />
          </span>
          <span className="flex-1 text-left">File Baru (New File)</span>
          <CheckMark />
        </Button>
      )}

      {onOpenProject && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onOpenProject)}>
          <span className="flex items-center justify-center w-4 h-4 shrink-0 text-text-secondary">
            <LuFolderOpen size={15} />
          </span>
          <span className="flex-1 text-left">Buka Proyek...</span>
          <CheckMark />
        </Button>
      )}

      {onSaveProject && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onSaveProject)}>
          <span className="flex items-center justify-center w-4 h-4 shrink-0 text-text-secondary">
            <LuSave size={15} />
          </span>
          <span className="flex-1 text-left">Simpan Proyek</span>
          <CheckMark />
        </Button>
      )}

      {onSaveProjectAs && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onSaveProjectAs)}>
          <span className="flex items-center justify-center w-4 h-4 shrink-0 text-text-secondary">
            <LuFilePenLine size={15} />
          </span>
          <span className="flex-1 text-left">Simpan Proyek Sebagai...</span>
          <CheckMark />
        </Button>
      )}

      {onAutoSaveChange && (
        <Button
          variant="ghost"
          size="sm"
          className={menuItemBase}
          title={autoSaveStatus ? `Status: ${autoSaveStatus}` : undefined}
          onClick={() => fire(() => onAutoSaveChange(!autoSaveEnabled))}
        >
          <span className="flex items-center justify-center w-4 h-4 shrink-0 text-text-secondary">
            <LuSave size={15} />
          </span>
          <span className="flex-1 text-left">Simpan Otomatis</span>
          <CheckMark visible={autoSaveEnabled} />
        </Button>
      )}

      {onResetWorkspace && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onResetWorkspace)}>
          <span className="flex items-center justify-center w-4 h-4 shrink-0 text-text-secondary">
            <LuRotateCcw size={15} />
          </span>
          <span className="flex-1 text-left">Reset Workspace</span>
          <CheckMark />
        </Button>
      )}

      <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onOpenSettings)}>
        <span className="flex items-center justify-center w-4 h-4 shrink-0 text-text-secondary">
          <IoMdSettings size={15} />
        </span>
        <span className="flex-1 text-left">Pengaturan...</span>
        <CheckMark />
      </Button>
    </div>
  )
}
