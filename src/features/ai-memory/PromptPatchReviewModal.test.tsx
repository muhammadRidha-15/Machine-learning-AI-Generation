// filepath: src/features/ai-memory/PromptPatchReviewModal.test.tsx
// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { PromptPatchReviewModal } from './PromptPatchReviewModal'
import { usePipelineStore } from '../../stores/pipeline'

const mockPatches = [
  {
    id: 1,
    target_file: 'ai-reference/prompts/run-step-scaling.system.md',
    patch_type: 'rule_addition',
    reasoning: "Eror 'ProfilingError' pada step 'scaling' telah terjadi 2x. Diusulkan penambahan aturan pencegahan.",
    original_snippet: '',
    proposed_snippet: 'Wajib pertahankan index DataFrame dan tipe data float konsisten saat scaling numerik, serta gunakan `.clip()` untuk cegah overflow profiler.',
    status: 'pending',
    created_at: '2026-11-06T10:00:00Z',
  },
  {
    id: 2,
    target_file: 'ai-reference/prompts/run-step-encoding.system.md',
    patch_type: 'rule_modification',
    reasoning: 'Gunakan OneHotEncoder dengan handle_unknown="ignore".',
    original_snippet: 'OneHotEncoder()',
    proposed_snippet: 'OneHotEncoder(handle_unknown="ignore")',
    status: 'pending',
    created_at: '2026-11-06T11:00:00Z',
  },
]

describe('PromptPatchReviewModal', () => {
  const setPatchModalOpen = vi.fn()
  const reviewPromptPatch = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    usePipelineStore.setState({
      pendingPatches: mockPatches,
      isPatchModalOpen: true,
      setPatchModalOpen,
      reviewPromptPatch,
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('does not render when isPatchModalOpen is false', () => {
    usePipelineStore.setState({ isPatchModalOpen: false })
    render(<PromptPatchReviewModal />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does not render when pendingPatches is empty', () => {
    usePipelineStore.setState({ pendingPatches: [] })
    render(<PromptPatchReviewModal />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('renders modal with role="dialog", aria-modal="true", and elevated z-[60] layer above Settings', () => {
    render(<PromptPatchReviewModal />)

    const dialog = screen.getByRole('dialog')
    expect(dialog).toBeInTheDocument()
    expect(dialog).toHaveAttribute('aria-modal', 'true')

    // Verify outer container is elevated to z-[60] so it sits above SettingsModal (z-50)
    const portalContainer = dialog.parentElement
    expect(portalContainer?.className).toContain('z-[60]')

    // Backdrop overlay must not have z-[60] so it stays behind dialog (z-10) without blurring dialog content
    const backdrop = portalContainer?.querySelector('[aria-hidden="true"]')
    expect(backdrop?.className).not.toContain('z-[60]')

    // Content headers & metadata
    expect(screen.getByText('Review Optimasi System Prompt (Human-in-the-Loop)')).toBeInTheDocument()
    expect(screen.getByText('ai-reference/prompts/run-step-scaling.system.md')).toBeInTheDocument()
    expect(screen.getByText('rule addition')).toBeInTheDocument()
    expect(screen.getByText(/Eror 'ProfilingError' pada step 'scaling'/)).toBeInTheDocument()
    expect(screen.getByText(/Aturan baru belum ada di prompt saat ini/)).toBeInTheDocument()
    expect(screen.getByText(/Wajib pertahankan index DataFrame/)).toBeInTheDocument()
  })

  it('handles patch approval via "Setujui & Simpan Prompt" button', async () => {
    reviewPromptPatch.mockResolvedValueOnce(undefined)
    render(<PromptPatchReviewModal />)

    const approveButton = screen.getByRole('button', { name: /setujui & simpan prompt/i })
    fireEvent.click(approveButton)

    await waitFor(() => {
      expect(reviewPromptPatch).toHaveBeenCalledWith(1, true)
    })
  })

  it('handles patch rejection via "Tolak Usulan" button', async () => {
    reviewPromptPatch.mockResolvedValueOnce(undefined)
    render(<PromptPatchReviewModal />)

    const rejectButton = screen.getByRole('button', { name: /tolak usulan/i })
    fireEvent.click(rejectButton)

    await waitFor(() => {
      expect(reviewPromptPatch).toHaveBeenCalledWith(1, false)
    })
  })

  it('paginates across multiple proposed patches', () => {
    render(<PromptPatchReviewModal />)

    expect(screen.getByText('1 dari 2 Usulan')).toBeInTheDocument()

    const nextButton = screen.getByRole('button', { name: /usulan selanjutnya/i })
    fireEvent.click(nextButton)

    expect(screen.getByText('2 dari 2 Usulan')).toBeInTheDocument()
    expect(screen.getByText('ai-reference/prompts/run-step-encoding.system.md')).toBeInTheDocument()

    const prevButton = screen.getByRole('button', { name: /usulan sebelumnya/i })
    fireEvent.click(prevButton)

    expect(screen.getByText('1 dari 2 Usulan')).toBeInTheDocument()
  })

  it('closes modal when close button is clicked', () => {
    render(<PromptPatchReviewModal />)

    const closeButton = screen.getByRole('button', { name: /tutup review patch/i })
    fireEvent.click(closeButton)

    expect(setPatchModalOpen).toHaveBeenCalledWith(false)
  })
})
