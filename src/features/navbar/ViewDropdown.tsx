import { LuPanelLeft, LuPanelRight, LuMaximize2, LuCheck } from 'react-icons/lu'
import { BiSolidZap } from 'react-icons/bi'
import { Button } from '../../shared/components/ui/Button'
import { menuItemBase, fireAndClose } from './navbar.utils'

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

function CheckMark({ visible }: { visible?: boolean }) {
  return (
    <span className="ml-auto flex w-3.5 shrink-0 justify-end">
      {visible && <LuCheck size={14} className="text-primary" />}
    </span>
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
  const fire = (fn: () => void) => fireAndClose(fn, onClose)

  return (
    <div className="absolute top-full left-0 mt-1 min-w-[200px] w-max bg-surface-raised border border-border rounded-sm shadow-[0_8px_24px_rgba(0,0,0,0.2)] py-1 flex flex-col z-[100] before:content-[''] before:absolute before:-top-1.5 before:left-0 before:right-0 before:h-1.5">
      {onToggleLeftPanel && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onToggleLeftPanel)}>
          <div className="flex items-center gap-2">
            <LuPanelLeft size={14} className="text-text-secondary" />
            <span>Panel Data</span>
          </div>
          <CheckMark visible={isLeftPanelVisible} />
        </Button>
      )}

      {onToggleRightPanel && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onToggleRightPanel)}>
          <div className="flex items-center gap-2">
            <LuPanelRight size={14} className="text-text-secondary" />
            <span>Panel AI Chat</span>
          </div>
          <CheckMark visible={isRightPanelVisible} />
        </Button>
      )}

      {onToggleTokenBadge && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onToggleTokenBadge)}>
          <div className="flex items-center gap-2">
            <BiSolidZap size={14} className="text-warning" />
            <span>Penggunaan Token</span>
          </div>
          <CheckMark visible={isTokenBadgeVisible} />
        </Button>
      )}

      {onResetPanels && (
        <Button variant="ghost" size="sm" className={menuItemBase} onClick={() => fire(onResetPanels)}>
          <div className="flex items-center gap-2">
            <LuMaximize2 size={14} className="text-text-secondary" />
            <span>Reset Ukuran Panel</span>
          </div>
        </Button>
      )}
    </div>
  )
}
