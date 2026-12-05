// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectiveInterview } from './ObjectiveInterview'
import { finalizeObjectiveSpec, sendInterviewMessage } from '../interview.service'

vi.mock('../interview.service', () => ({
  sendInterviewMessage: vi.fn(),
  finalizeObjectiveSpec: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('./ObjectiveSpecCard', () => ({
  ObjectiveSpecCard: ({ onEdit, onConfirm }: { onEdit: () => void, onConfirm: () => void }) => (
    <div>Spec card<button onClick={onEdit}>Ubah / Tanya Lagi</button><button onClick={onConfirm}>Konfirmasi</button></div>
  ),
}))
const mockSetChatHistory = vi.hoisted(() => vi.fn())
const mockBuildPreviewPlan = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockConfirmPreviewPlan = vi.hoisted(() => vi.fn())
const mockPlanningState = vi.hoisted(() => ({ projectGeneration: 0, previewPlan: [] as { id: string }[], planningPreviewError: null as string | null, confirmPreviewPlan: mockConfirmPreviewPlan }))

vi.mock('../../../stores/pipeline', () => {
  const state = {
    setChatHistory: mockSetChatHistory,
    datasetProfile: null, previewPlan: [] as { id: string }[], isLoading: false, isPlanningPreview: false,
    setObjective: vi.fn(), setTargetColumn: vi.fn(), setObjectiveSpec: vi.fn(),
    setSelectedAlgorithm: vi.fn(), setTrainingMode: vi.fn(), setMultiModelCandidates: vi.fn(),
    fetchDatasetAlgorithms: vi.fn().mockResolvedValue(undefined),
    buildPreviewPlan: mockBuildPreviewPlan, confirmPreviewPlan: mockConfirmPreviewPlan,
  }
  return { usePipelineStore: Object.assign((selector: (value: typeof state) => unknown) => selector({ ...state, ...mockPlanningState }), { getState: () => mockPlanningState }) }
})

describe('ObjectiveInterview', () => {
  const scroll = vi.fn()
  const scrollIntoView = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    mockPlanningState.projectGeneration = 0
    mockPlanningState.previewPlan = []
    mockPlanningState.planningPreviewError = null
    mockBuildPreviewPlan.mockImplementation(async () => { mockPlanningState.previewPlan = [{ id: 'preview' }] })
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scroll })
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
  })
  afterEach(cleanup)

  it('scrolls long replies inside the message list without moving ancestor panels', async () => {
    vi.mocked(sendInterviewMessage).mockResolvedValue({
      reply: 'Jawaban panjang\n\n'.repeat(100),
      is_complete: false,
      suggested_quick_reply: 'Lanjutkan',
    })
    const { container } = render(<ObjectiveInterview />)
    const messages = container.querySelector('.overflow-y-auto')!
    Object.defineProperty(messages, 'scrollHeight', { configurable: true, value: 2400 })
    scroll.mockClear()
    scrollIntoView.mockClear()

    fireEvent.click(screen.getByText('Saya ingin memprediksi sesuatu dari data ini'))
    await screen.findByText(/Lanjutkan:/)

    expect(scroll).toHaveBeenLastCalledWith({ top: 2400, behavior: 'smooth' })
    expect(scroll.mock.contexts.every((target) => target === messages)).toBe(true)
    expect(scrollIntoView).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText(/Ketik jawaban/)).toBeEnabled()
  })

  it('renders assistant markdown while preserving user text and quick reply', async () => {
    vi.mocked(sendInterviewMessage).mockResolvedValue({
      reply: '### Saran\n\n**Penting** dan `kode`\n\n- satu\n  - anak\n\n1. pertama\n\n> catatan',
      is_complete: false,
      suggested_quick_reply: 'Setuju',
    })
    const { container } = render(<ObjectiveInterview />)
    fireEvent.change(screen.getByPlaceholderText(/Ketik jawaban/), { target: { value: '**literal**' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))
    const heading = await screen.findByRole('heading', { name: 'Saran' })
    const body = heading.closest('.chat-md-body')!
    expect(body.querySelector('strong')).toHaveTextContent('Penting')
    expect(body.querySelector('code')).toHaveTextContent('kode')
    expect(body.querySelector('ul ul li')).toHaveTextContent('anak')
    expect(body.querySelector('ol li')).toHaveTextContent('pertama')
    expect(body.querySelector('blockquote')).toHaveTextContent('catatan')
    expect(screen.getByText('**literal**')).toHaveClass('whitespace-pre-wrap', 'bg-primary', 'text-white')
    expect(screen.getByText(/Lanjutkan:/)).toHaveTextContent('Setuju')
    expect(container.querySelector('.chat-md-body')).not.toHaveClass('whitespace-pre-wrap')
    expect(scroll).toHaveBeenCalled()
  })

  it('uses the shared copy controls for assistant code and user messages', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    vi.mocked(sendInterviewMessage).mockResolvedValue({
      reply: 'Gunakan kode ini:\n\n```python\n  print("雪")\n```',
      is_complete: false,
    })
    render(<ObjectiveInterview />)
    fireEvent.change(screen.getByPlaceholderText(/Ketik jawaban/), { target: { value: '**literal**' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))

    const codeButton = await screen.findByRole('button', { name: 'Salin blok kode 1' })
    fireEvent.click(codeButton)
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('  print("雪")\n'))
    expect(await screen.findByRole('button', { name: 'Salin blok kode 1 berhasil disalin' })).toBeInTheDocument()

    const messageButtons = screen.getAllByRole('button', { name: 'Salin pesan' })
    expect(messageButtons).toHaveLength(2)
    expect(messageButtons[0].parentElement).toHaveClass('items-end')
    expect(messageButtons[1].parentElement).toHaveClass('items-start')
  })

  it('sends text with Enter without sending during IME composition', async () => {
    vi.mocked(sendInterviewMessage).mockResolvedValue({ reply: 'Siap', is_complete: false })
    render(<ObjectiveInterview />)
    const input = screen.getByPlaceholderText(/Ketik jawaban/)
    fireEvent.change(input, { target: { value: 'Halo' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(sendInterviewMessage).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(sendInterviewMessage).toHaveBeenCalledWith('Halo', []))
  })

  it('does not finalize a late response after another workspace replaces the Interview', async () => {
    let finish!: (reply: Awaited<ReturnType<typeof sendInterviewMessage>>) => void
    vi.mocked(sendInterviewMessage).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const { unmount } = render(<ObjectiveInterview />)
    fireEvent.click(screen.getByText('Saya ingin memprediksi sesuatu dari data ini'))
    mockPlanningState.projectGeneration += 1
    unmount()

    await act(async () => finish({
      reply: 'Hasil akhir', is_complete: true,
      spec: { objective_text: 'Prediksi', problem_type: 'classification', target_column: 'nilai' },
    }))
    expect(finalizeObjectiveSpec).not.toHaveBeenCalled()
    expect(mockSetChatHistory).not.toHaveBeenCalled()
  })

  it('transfers all interview messages, shows only the spec, and restores interview on edit', async () => {
    vi.mocked(sendInterviewMessage)
      .mockResolvedValueOnce({ reply: 'Pertanyaan lanjutan', is_complete: false })
      .mockResolvedValueOnce({
        reply: 'Hasil akhir', is_complete: true,
        spec: { objective_text: 'Prediksi', problem_type: 'classification', target_column: 'nilai' },
      })
    render(<ObjectiveInterview />)
    const input = screen.getByPlaceholderText(/Ketik jawaban/)
    fireEvent.change(input, { target: { value: 'Pesan pertama' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))
    await screen.findByText('Pertanyaan lanjutan')
    fireEvent.change(input, { target: { value: 'Pesan kedua' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))
    await screen.findByText('Spec card')

    const transferred = mockSetChatHistory.mock.calls[0][0]
    expect(transferred.map(({ role, content }: { role: string, content: string }) => ({ role, content }))).toEqual([
      { role: 'user', content: 'Pesan pertama' },
      { role: 'assistant', content: 'Pertanyaan lanjutan' },
      { role: 'user', content: 'Pesan kedua' },
      { role: 'assistant', content: 'Hasil akhir' },
    ])
    expect(new Set(transferred.map((message: { id: string }) => message.id)).size).toBe(4)
    expect(transferred.every((message: { timestamp: Date }) => message.timestamp instanceof Date)).toBe(true)
    expect(screen.queryByText('Hasil akhir')).not.toBeInTheDocument()
    expect(screen.queryByText('Pesan pertama')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText(/Ketik jawaban/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('Konfirmasi'))
    await waitFor(() => expect(mockConfirmPreviewPlan).toHaveBeenCalledOnce())
    expect(mockBuildPreviewPlan).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByText('Ubah / Tanya Lagi'))
    expect(screen.getByText('Hasil akhir')).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/Ketik jawaban/)).toBeInTheDocument()
    expect(screen.queryByText('Spec card')).not.toBeInTheDocument()
  })

  it.each(['failed', 'switched'])('does not confirm a plan when planning %s', async (outcome) => {
    vi.mocked(sendInterviewMessage).mockResolvedValue({ reply: 'Ready', is_complete: true,
      spec: { objective_text: 'Predict', problem_type: 'classification', target_column: 'target' } })
    mockBuildPreviewPlan.mockImplementation(async () => {
      mockPlanningState.previewPlan = [{ id: 'preview' }]
      if (outcome === 'failed') mockPlanningState.planningPreviewError = 'Provider unavailable'
      else mockPlanningState.projectGeneration += 1
    })
    render(<ObjectiveInterview />)
    fireEvent.change(screen.getByPlaceholderText(/Ketik jawaban/), { target: { value: 'Start' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))
    await screen.findByText('Spec card')
    fireEvent.click(screen.getByText('Konfirmasi'))
    await waitFor(() => expect(mockBuildPreviewPlan).toHaveBeenCalledOnce())
    expect(mockConfirmPreviewPlan).not.toHaveBeenCalled()
  })
})
