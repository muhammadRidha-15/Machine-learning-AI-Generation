// ponytail: basic container card. Upgrade with Card.Header/Card.Body if complex nesting needed.
import React, { forwardRef } from 'react'

export type CardVariant = 'default' | 'interactive' | 'active'

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant
}

const variantClasses: Record<CardVariant, string> = {
  default: 'bg-surface border border-border rounded-lg',
  interactive: 'bg-surface border border-border rounded-lg hover:border-primary/50 transition-colors cursor-pointer',
  active: 'bg-surface rounded-lg border-primary ring-1 ring-primary',
}

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ variant = 'default', className = '', children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={`${variantClasses[variant]} ${className}`.trim()}
        {...props}
      >
        {children}
      </div>
    )
  }
)

Card.displayName = 'Card'
