import { LuLoaderCircle, LuSparkles } from 'react-icons/lu'

interface StepCardSkeletonProps {
  stepName: string
  techniqueName?: string | null
}

export function StepCardSkeleton({ stepName, techniqueName }: StepCardSkeletonProps) {
  return (
    <div
      style={{
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-primary)',
        borderRadius: '12px',
        overflow: 'hidden',
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.05)',
        position: 'relative',
      }}
    >
      {/* Header section with active spinner */}
      <div
        style={{
          padding: '14px 20px',
          borderBottom: '1px solid var(--color-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: 'var(--color-primary-subtle)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <LuLoaderCircle size={18} className="animate-spin" style={{ color: 'var(--color-primary)' }} />
          <div>
            <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              {stepName}
            </span>
            <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', marginLeft: '8px' }}>
              Meregenerasi kode dengan AI...
            </span>
          </div>
        </div>

        {techniqueName && (
          <span
            style={{
              fontSize: '12px',
              fontWeight: 500,
              padding: '3px 10px',
              borderRadius: '12px',
              backgroundColor: 'var(--color-surface)',
              color: 'var(--color-primary)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <LuSparkles size={13} /> {techniqueName}
          </span>
        )}
      </div>

      {/* Skeleton Body Content */}
      <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {/* Placeholder row 1 */}
        <div
          style={{
            height: '16px',
            width: '65%',
            borderRadius: '6px',
            backgroundColor: 'var(--color-border)',
            opacity: 0.5,
          }}
        />

        {/* Placeholder block (Code box skeleton) */}
        <div
          style={{
            height: '110px',
            width: '100%',
            borderRadius: '8px',
            backgroundColor: 'var(--color-ground)',
            border: '1px solid var(--color-border)',
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div
            style={{
              height: '14px',
              width: '40%',
              borderRadius: '4px',
              backgroundColor: 'var(--color-border)',
              opacity: 0.6,
            }}
          />
          <div
            style={{
              height: '14px',
              width: '80%',
              borderRadius: '4px',
              backgroundColor: 'var(--color-border)',
              opacity: 0.4,
            }}
          />
          <div
            style={{
              height: '14px',
              width: '55%',
              borderRadius: '4px',
              backgroundColor: 'var(--color-border)',
              opacity: 0.4,
            }}
          />
        </div>

        {/* Footer info text */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div
            style={{
              height: '12px',
              width: '180px',
              borderRadius: '4px',
              backgroundColor: 'var(--color-border)',
              opacity: 0.5,
            }}
          />
        </div>
      </div>
    </div>
  )
}
