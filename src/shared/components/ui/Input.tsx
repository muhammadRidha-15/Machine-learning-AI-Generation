// ponytail: single-line input field. Upgrade with leading/trailing icon slots if needed.
import React, { forwardRef } from 'react'

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ hasError = false, disabled, className = '', ...props }, ref) => {
    return (
      <input
        ref={ref}
        disabled={disabled}
        className={`w-full bg-surface border rounded-md px-3 py-1.5 text-sm text-text-primary placeholder:text-text-tertiary transition-colors ${
          hasError
            ? 'border-error focus:border-error focus:ring-1 focus:ring-error focus:outline-none'
            : 'border-border focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`.trim()}
        {...props}
      />
    )
  }
)

Input.displayName = 'Input'
