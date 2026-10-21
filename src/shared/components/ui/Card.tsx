// ponytail: basic container card. Upgrade with Card.Header/Card.Body if complex nesting needed.
import React, { forwardRef } from 'react'

export type CardVariant = 'default' | 'interactive' | 'active'

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant
}

const variantClasses: Record<CardVariant, string> = {
  default: 'bg-surface border border-border rounded-lg',
  interactive: 'bg-surface border border-border rounded-lg hover:border-primary/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
  active: 'bg-surface rounded-lg border-2 border-primary ring-1 ring-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
}

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ variant = 'default', className = '', children, onKeyDown, onClick, ...props }, ref) => {
    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (props.role === 'button' && onClick && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault()
        onClick(event as unknown as React.MouseEvent<HTMLDivElement>)
      }
      onKeyDown?.(event)
    }

    return (
      <div
        ref={ref}
        className={`${variantClasses[variant]} ${className}`.trim()}
        onClick={onClick}
        onKeyDown={props.role === 'button' || onKeyDown ? handleKeyDown : undefined}
        {...props}
      >
        {children}
      </div>
    )
  }
)

Card.displayName = 'Card'
