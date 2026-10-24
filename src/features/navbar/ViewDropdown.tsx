import { LuPanelLeft, LuPanelRight, LuMaximize2, LuCheck } from 'react-icons/lu'
import { BiSolidZap } from 'react-icons/bi'

export interface ViewDropdownProps {
  onToggleLeftPanel?: () => void
  onToggleRightPanel?: () => void
  onToggleTokenBadge?: () => void
  onResetPanels?: () => void
  isLeftPanelVisible?: boolean
  isRightPanelVisible?: boolean
  isTokenBadgeVisible?: boolean
  onClose: () => void
}

const menuItemBase =
  'flex items-center justify-between gap-3 px-3 py-1.5 text-xs text-text-primary bg-transparent border-none w-full text-left whitespace-nowrap hover:bg-surface transition-colors duration-150 cursor-pointer'

function CheckMark({ visible }: { visible?: boolean }) {
  return visible ? (
    <LuCheck size={14} className="text-primary" />
  ) : (
    <span className="w-3.5" />
  )
}

export function ViewDropdown({
  onToggleLeftPanel,
  onToggleRightPanel,
  onToggleTokenBadge,
  onResetPanels,
  isLeftPanelVisible,
  isRightPanelVisible,
  isTokenBadgeVisible,
  onClose,
}: ViewDropdownProps) {
  const fire = (fn: () => void) => {
    fn()
    onClose()
  }

  return (
    <div className="absolute top-full left-0 mt-1 min-w-[200px] w-max bg-surface-raised border border-border rounded-sm shadow-[0_8px_24px_rgba(0,0,0,0.2)] py-1 flex flex-col z-[100]">
      {onToggleLeftPanel && (
        <button className={menuItemBase} onClick={() => fire(onToggleLeftPanel)}>
          <div className="flex items-center gap-2">
            <LuPanelLeft size={14} className="text-text-secondary" />
            <span>Panel Data</span>
          </div>
          <CheckMark visible={isLeftPanelVisible} />
        </button>
      )}

      {onToggleRightPanel && (
        <button className={menuItemBase} onClick={() => fire(onToggleRightPanel)}>
          <div className="flex items-center gap-2">
            <LuPanelRight size={14} className="text-text-secondary" />
            <span>Panel AI Chat</span>
          </div>
          <CheckMark visible={isRightPanelVisible} />
        </button>
      )}

      {onToggleTokenBadge && (
        <button className={menuItemBase} onClick={() => fire(onToggleTokenBadge)}>
          <div className="flex items-center gap-2">
            <BiSolidZap size={14} className="text-warning" />
            <span>Penggunaan Token</span>
          </div>
          <CheckMark visible={isTokenBadgeVisible} />
        </button>
      )}

      {onResetPanels && (
        <button className={menuItemBase} onClick={() => fire(onResetPanels)}>
          <div className="flex items-center gap-2">
            <LuMaximize2 size={14} className="text-text-secondary" />
            <span>Reset Ukuran Panel</span>
          </div>
        </button>
      )}
    </div>
  )
}
