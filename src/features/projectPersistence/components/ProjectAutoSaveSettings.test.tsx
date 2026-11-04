// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ProjectAutoSaveSettings } from './ProjectAutoSaveSettings'

describe('ProjectAutoSaveSettings', () => {
  it('reports runtime state and toggles the global preference', () => {
    const onEnabledChange = vi.fn()
    render(
      <ProjectAutoSaveSettings
        enabled={false}
        runtime={{ status: 'failed', failedAt: 1, cooldownUntil: 31_000, failureGeneration: 2 }}
        onEnabledChange={onEnabledChange}
        onRetry={vi.fn()}
      />,
    )

    expect(screen.getByText(/gagal menyimpan otomatis/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: /aktifkan simpan otomatis/i }))
    expect(onEnabledChange).toHaveBeenCalledWith(true)
  })
})
