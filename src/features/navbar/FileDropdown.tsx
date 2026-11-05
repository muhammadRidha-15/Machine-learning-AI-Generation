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
    <span className="ml-auto flex w-3.5 shrink-0 justify-end">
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
          <div className="flex items-center gap-2">
            <LuFilePlus size={15} className="text-text-secondary" />
            <span>File Baru (New File)</span>
          </div>
        </Button>
      )}

      {onOpenProject && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onOpenProject)}>
          <LuFolderOpen size={15} className="text-text-secondary" />
          Buka Proyek...
        </Button>
      )}

      {onSaveProject && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onSaveProject)}>
          <LuSave size={15} className="text-text-secondary" />
          Simpan Proyek
        </Button>
      )}

      {onSaveProjectAs && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onSaveProjectAs)}>
          <LuFilePenLine size={15} className="text-text-secondary" />
          Simpan Proyek Sebagai...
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
          <div className="flex items-center gap-2">
            <LuSave size={15} className="text-text-secondary" />
            <span>Simpan Otomatis</span>
          </div>
          <CheckMark visible={autoSaveEnabled} />
        </Button>
      )}

      {onResetWorkspace && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onResetWorkspace)}>
          <div className="flex items-center gap-2">
            <LuRotateCcw size={14} className="text-text-secondary" />
            <span>Reset Workspace</span>
          </div>
        </Button>
      )}

      <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onOpenSettings)}>
        <div className="flex items-center gap-2">
          <IoMdSettings size={15} className="text-text-tertiary" />
          <span>Pengaturan...</span>
        </div>
      </Button>
    </div>
  )
}
