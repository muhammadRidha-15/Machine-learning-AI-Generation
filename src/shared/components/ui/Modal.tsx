// ponytail: compound modal via document.body portal. Upgrade with focus-trap-react if strict tab-trapping needed.
import React, { createContext, useContext, useEffect, useId } from 'react'
import { createPortal } from 'react-dom'
import { LuX } from 'react-icons/lu'

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full'

interface ModalContextValue {
  onClose: () => void
  titleId: string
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
  children,
}: ModalProps) {
  const titleId = useId()

  // Keyboard Escape Handler
  useEffect(() => {
    if (!isOpen || !closeOnEscape) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, closeOnEscape, onClose])

  // Body Scroll Lock
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return

    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = originalOverflow
    }
  }, [isOpen])

  if (!isOpen || typeof document === 'undefined') return null

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (closeOnBackdropClick && e.target === e.currentTarget) {
      onClose()
    }
  }

  return createPortal(
    <ModalContext.Provider value={{ onClose, titleId }}>
      <div
        className={`fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 ${backdropClassName}`.trim()}
        onClick={handleBackdropClick}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className={`relative flex w-full flex-col rounded-2xl bg-surface border border-border shadow-2xl overflow-hidden transition-all ${sizeClasses[size]} ${className}`.trim()}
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
  onClick?: () => void
}

export function ModalCloseButton({
  onClick,
  className = '',
  'aria-label': ariaLabel = 'Close modal',
  ...props
}: ModalCloseButtonProps) {
  const { onClose } = useModalContext()

  return (
    <button
      type="button"
      onClick={onClick || onClose}
      aria-label={ariaLabel}
      className={`rounded-lg p-1.5 text-text-tertiary hover:bg-surface-hover hover:text-text-primary transition-colors cursor-pointer ${className}`.trim()}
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
  Body: ModalBody,
  Footer: ModalFooter,
  CloseButton: ModalCloseButton,
})
