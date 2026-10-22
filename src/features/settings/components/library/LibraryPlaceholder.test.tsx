// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { LibraryPlaceholder } from './LibraryPlaceholder'
import { SettingsPanelHandle } from '../../settings.types'

describe('LibraryPlaceholder (TASK-071 / TASK-074)', () => {
  it('renders placeholder description', () => {
    render(<LibraryPlaceholder />)
    expect(
      screen.getByText('Manajemen pustaka lokal dan dependensi paket.')
    ).toBeInTheDocument()
  })

  it('exposes split validate and save methods via forwardRef returning success', async () => {
    const ref = createRef<SettingsPanelHandle>()
    render(<LibraryPlaceholder ref={ref} />)

    expect(ref.current).toBeDefined()
    expect(typeof ref.current?.validate).toBe('function')
    expect(typeof ref.current?.save).toBe('function')

    const valResult = await ref.current!.validate()
    expect(valResult).toEqual({ valid: true })

    const saveResult = await ref.current!.save()
    expect(saveResult).toEqual({ success: true })
  })
})
