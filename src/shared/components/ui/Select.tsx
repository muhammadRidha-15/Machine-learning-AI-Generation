// ponytail: native select wrapper. Upgrade to custom floating menu if rich options needed.
import React, { forwardRef } from 'react'

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ hasError = false, disabled, className = '', children, ...props }, ref) => {
    return (
      <select
        ref={ref}
        disabled={disabled}
        className={`w-full bg-surface border rounded-md px-3 py-1.5 text-sm text-text-primary transition-colors cursor-pointer ${
          hasError
            ? 'border-error focus:border-error focus:ring-1 focus:ring-error focus:outline-none'
            : 'border-border focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`.trim()}
        {...props}
      >
        {children}
      </select>
    )
  }
)

Select.displayName = 'Select'
