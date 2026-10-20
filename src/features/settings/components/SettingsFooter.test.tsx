// filepath: src/features/settings/components/SettingsFooter.test.tsx
// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { SettingsFooter } from './SettingsFooter'

describe('SettingsFooter (TASK-075 / TASK-076)', () => {
  const defaultProps = {
    isAnyDirty: true,
    isSaving: false,
    errorMessage: null,
    onSave: vi.fn(),
    onCancel: vi.fn(),
  }

  it('renders "Batal" and "Simpan" buttons', () => {
    render(<SettingsFooter {...defaultProps} />)
    expect(screen.getByRole('button', { name: /Batal/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Simpan/i })).toBeInTheDocument()
  })

  it('disables "Simpan" button when isAnyDirty is false', () => {
    render(<SettingsFooter {...defaultProps} isAnyDirty={false} />)
    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    expect(simpanBtn).toBeDisabled()
  })

  it('enables "Simpan" button when isAnyDirty is true and isSaving is false', () => {
    render(<SettingsFooter {...defaultProps} isAnyDirty={true} isSaving={false} />)
    const simpanBtn = screen.getByRole('button', { name: /Simpan/i })
    expect(simpanBtn).not.toBeDisabled()
  })

  it('disables both "Simpan" and "Batal" buttons when isSaving is true', () => {
    render(<SettingsFooter {...defaultProps} isAnyDirty={true} isSaving={true} />)
    expect(screen.getByRole('button', { name: /Simpan/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Batal/i })).toBeDisabled()
  })

  it('renders inline error indicator with role="alert" when errorMessage is provided', () => {
    render(<SettingsFooter {...defaultProps} errorMessage="Koneksi provider gagal" />)
    const alert = screen.getByRole('alert')
    expect(alert).toBeInTheDocument()
    expect(alert).toHaveTextContent('Koneksi provider gagal')
  })

  it('does not render alert element when errorMessage is null or empty', () => {
    render(<SettingsFooter {...defaultProps} errorMessage={null} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('triggers onSave when "Simpan" is clicked', () => {
    const onSave = vi.fn()
    render(<SettingsFooter {...defaultProps} onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: /Simpan/i }))
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('triggers onCancel when "Batal" is clicked', () => {
    const onCancel = vi.fn()
    render(<SettingsFooter {...defaultProps} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: /Batal/i }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
