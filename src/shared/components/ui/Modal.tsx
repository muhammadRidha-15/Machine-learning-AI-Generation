// ponytail: compound modal via document.body portal with native focus trapping and accessible ARIA attributes.
import React, { createContext, useContext, useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { LuX } from 'react-icons/lu'
import { useFocusTrap } from '../../hooks/useFocusTrap'

export { useFocusTrap }
export type { UseFocusTrapOptions } from '../../hooks/useFocusTrap'

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full'

const activeModalStack: HTMLElement[] = []
const modalStackListeners = new Set<() => void>()

export function registerActiveModal(element: HTMLElement): () => void {
  activeModalStack.push(element)
  modalStackListeners.forEach((fn) => fn())
  return () => {
    const idx = activeModalStack.lastIndexOf(element)
    if (idx !== -1) {
      activeModalStack.splice(idx, 1)
      modalStackListeners.forEach((fn) => fn())
    }
  }
}

export function getActiveModalDialog(): HTMLElement | null {
  return activeModalStack.length > 0 ? activeModalStack[activeModalStack.length - 1] : null
}

export function useActiveModalDialog(): HTMLElement | null {
  const [activeElement, setActiveElement] = useState<HTMLElement | null>(getActiveModalDialog)

  useEffect(() => {
    const update = () => setActiveElement(getActiveModalDialog())
    modalStackListeners.add(update)
    update()
    return () => {
      modalStackListeners.delete(update)
    }
  }, [])

  return activeElement
}

interface ModalContextValue {
  onClose: () => void
  titleId: string
  descriptionId?: string
  setDescriptionId: React.Dispatch<React.SetStateAction<string | undefined>>
}

const ModalContext = createContext<ModalContextValue | null>(null)

export const useModalContext = () => {
  const context = useContext(ModalContext)
  if (!context) {
    throw new Error('Modal compound components must be used within a Modal or Modal.Root')
  }
  return context
}

export interface ModalProps {
  isOpen: boolean
  onClose: () => void
  size?: ModalSize
  closeOnBackdropClick?: boolean
  closeOnEscape?: boolean
  className?: string
  backdropClassName?: string
  containerClassName?: string
  ariaLabel?: string
  descriptionId?: string
  /** Override the auto-generated titleId for aria-labelledby. */
  titleId?: string
  initialFocusRef?: React.RefObject<HTMLElement | null>
  restoreFocus?: boolean
  paused?: boolean
  role?: 'dialog' | 'alertdialog'
  children: React.ReactNode
}

const sizeClasses: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-6xl',
}

export function ModalRoot({
  isOpen,
  onClose,
  size = 'md',
  closeOnBackdropClick = true,
  closeOnEscape = true,
  className = '',
  backdropClassName = '',
  containerClassName = '',
  ariaLabel,
  descriptionId: initialDescriptionId,
  titleId: customTitleId,
  initialFocusRef,
  restoreFocus = true,
  paused = false,
  role = 'dialog',
  children,
}: ModalProps) {
  const autoTitleId = useId()
  const titleId = customTitleId || autoTitleId
  const [descriptionId, setDescriptionId] = useState<string | undefined>(initialDescriptionId)

  // Focus trap, focus restoration & Escape handler
  const dialogRef = useFocusTrap<HTMLDivElement>({
    isOpen,
    onClose,
    closeOnEscape,
    initialFocusRef,
    restoreFocus,
    paused,
  })

  // Body Scroll Lock
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return

    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = originalOverflow
    }
  }, [isOpen])

  // Active dialog registration for nested stacked toasts and focus isolation
  useEffect(() => {
    if (!isOpen || !dialogRef.current) return
    return registerActiveModal(dialogRef.current)
  }, [isOpen])

  if (!isOpen || typeof document === 'undefined') return null

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (closeOnBackdropClick && e.target === e.currentTarget) {
      onClose()
    }
  }

  const hasCustomZIndex = containerClassName && /\bz(?:-\[\w+\]|-\d+)\b/.test(containerClassName)
  const containerZIndexClass = hasCustomZIndex ? '' : 'z-50'
  const finalContainerClassName = `fixed inset-0 ${containerZIndexClass} flex items-center justify-center p-4 ${containerClassName}`.trim().replace(/\s+/g, ' ')

  return createPortal(
    <ModalContext.Provider value={{ onClose, titleId, descriptionId, setDescriptionId }}>
      <div className={finalContainerClassName}>
        {/* Backdrop overlay */}
        <div
          aria-hidden="true"
          className={`fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity ${backdropClassName}`.trim()}
          onClick={handleBackdropClick}
        />
        {/* Dialog container */}
        <div
          ref={dialogRef}
          role={role}
          aria-modal="true"
          aria-labelledby={ariaLabel ? undefined : titleId}
          aria-label={ariaLabel}
          aria-describedby={descriptionId}
          tabIndex={-1}
          className={`relative z-10 flex w-full flex-col rounded-2xl bg-surface border border-border shadow-2xl overflow-hidden outline-none transition-all ${sizeClasses[size]} ${className}`.trim()}
          onClick={(e) => e.stopPropagation()}
        >
          {children}
        </div>
      </div>
    </ModalContext.Provider>,
    document.body
  )
}

export interface ModalHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode
}

export function ModalHeader({ className = '', children, ...props }: ModalHeaderProps) {
  return (
    <div
      className={`flex items-center justify-between border-b border-border px-6 py-4 ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  )
}

export interface ModalTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
  children: React.ReactNode
}

export function ModalTitle({ className = '', children, ...props }: ModalTitleProps) {
  const { titleId } = useModalContext()
  return (
    <h3
      id={titleId}
      className={`text-base font-semibold text-text-primary ${className}`.trim()}
      {...props}
    >
      {children}
    </h3>
  )
}

export interface ModalDescriptionProps extends React.HTMLAttributes<HTMLParagraphElement> {
  children: React.ReactNode
}

export function ModalDescription({ className = '', children, id, ...props }: ModalDescriptionProps) {
  const { descriptionId, setDescriptionId } = useModalContext()
  const autoId = useId()
  const finalId = id || descriptionId || autoId

  useEffect(() => {
    setDescriptionId(finalId)
    return () => setDescriptionId(undefined)
  }, [finalId, setDescriptionId])

  return (
    <p
      id={finalId}
      className={`text-sm text-text-secondary ${className}`.trim()}
      {...props}
    >
      {children}
    </p>
  )
}

export interface ModalBodyProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode
}

export function ModalBody({ className = '', children, ...props }: ModalBodyProps) {
  return (
    <div
      className={`flex-1 p-6 overflow-y-auto max-h-[75vh] ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  )
}

export interface ModalFooterProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode
}

export function ModalFooter({ className = '', children, ...props }: ModalFooterProps) {
  return (
    <div
      className={`flex items-center justify-end gap-3 border-t border-border px-6 py-4 bg-surface-subtle/50 ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  )
}

export interface ModalCloseButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void
}

export function ModalCloseButton({
  onClick,
  className = '',
  'aria-label': ariaLabel = 'Tutup modal',
  disabled,
  ...props
}: ModalCloseButtonProps) {
  const { onClose } = useModalContext()

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={disabled ? undefined : (onClick || onClose)}
      aria-label={ariaLabel}
      className={`rounded-lg p-1.5 text-text-tertiary hover:bg-surface-hover hover:text-text-primary transition-colors cursor-pointer ${
        disabled ? 'opacity-50 cursor-not-allowed pointer-events-none' : ''
      } ${className}`.trim()}
      {...props}
    >
      <LuX className="h-5 w-5" />
    </button>
  )
}

export const Modal = Object.assign(ModalRoot, {
  Root: ModalRoot,
  Header: ModalHeader,
  Title: ModalTitle,
  Description: ModalDescription,
  Body: ModalBody,
  Footer: ModalFooter,
  CloseButton: ModalCloseButton,
})
