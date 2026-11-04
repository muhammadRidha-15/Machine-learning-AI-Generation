export const menuItemBase =
  'flex items-center justify-start gap-3 px-3 py-1.5 text-xs text-text-primary bg-transparent border-none w-full text-left whitespace-nowrap hover:bg-surface transition-colors duration-150 cursor-pointer'

export const fireAndClose = (fn: () => unknown, onClose: () => void) => {
  fn()
  onClose()
}
