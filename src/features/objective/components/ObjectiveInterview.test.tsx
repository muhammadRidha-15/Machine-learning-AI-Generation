// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectiveInterview } from './ObjectiveInterview'
import { cancelInterviewMessage, finalizeObjectiveSpec, sendInterviewMessage } from '../interview.service'

vi.mock('../interview.service', () => ({
  sendInterviewMessage: vi.fn(),
  cancelInterviewMessage: vi.fn().mockResolvedValue(undefined),
  finalizeObjectiveSpec: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('./ObjectiveSpecCard', () => ({
  ObjectiveSpecCard: ({ onEdit, onConfirm }: { onEdit: () => void, onConfirm: () => void }) => (
    <div>Spec card<button onClick={onEdit}>Ubah / Tanya Lagi</button><button onClick={onConfirm}>Konfirmasi</button></div>
  ),
}))
const mockSetChatHistory = vi.hoisted(() => vi.fn())
const mockSetObjective = vi.hoisted(() => vi.fn())
const mockSetObjectiveSpec = vi.hoisted(() => vi.fn())
const mockBuildPreviewPlan = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockConfirmPreviewPlan = vi.hoisted(() => vi.fn())
const mockPlanningState = vi.hoisted(() => ({ projectGeneration: 0, previewPlan: [] as { id: string }[], planningPreviewError: null as string | null, confirmPreviewPlan: mockConfirmPreviewPlan }))

vi.mock('../../../stores/pipeline', () => {
  const state = {
    setChatHistory: mockSetChatHistory,
    datasetProfile: null, previewPlan: [] as { id: string }[], isLoading: false, isPlanningPreview: false,
    setObjective: mockSetObjective, setTargetColumn: vi.fn(), setObjectiveSpec: mockSetObjectiveSpec,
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
    vi.mocked(cancelInterviewMessage).mockResolvedValue(undefined)
    mockBuildPreviewPlan.mockImplementation(async () => { mockPlanningState.previewPlan = [{ id: 'preview' }] })
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scroll })
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
  })
  afterEach(cleanup)

  it('shows classification-only starter prompts and explains new target labeling', async () => {
    vi.mocked(sendInterviewMessage).mockResolvedValue({ reply: 'Siap', is_complete: false })
    render(<ObjectiveInterview />)

    const labels = [
      'Apa saja yang bisa saya klasifikasikan dari dataset ini?',
      'Saya belum tahu targetnya, sarankan tujuan klasifikasi yang paling masuk akal.',
      'Saya ingin membuat target baru dari kolom yang ada.',
      'Saya sudah punya tujuan, bantu tentukan target dan kelasnya.',
      'Bantu saya menentukan kelas dan aturan pelabelan untuk target baru.',
    ]
    for (const label of labels) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
    const welcome = screen.getByText(/siap dianalisis/)
    expect(welcome).toHaveTextContent(/kolom target baru/i)
    expect(welcome).toHaveTextContent(/pelabelan lokal deterministik/i)
    expect(document.body.textContent).not.toMatch(/clustering|mengelompokkan|paling berpengaruh/i)

    fireEvent.click(screen.getByText(labels[2]))
    await waitFor(() => expect(sendInterviewMessage).toHaveBeenCalledWith(
      expect.stringContaining('target baru'),
      [],
      expect.any(String)
    ))
  })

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

    fireEvent.click(screen.getByText('Apa saja yang bisa saya klasifikasikan dari dataset ini?'))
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
    await waitFor(() => expect(sendInterviewMessage).toHaveBeenCalledWith('Halo', [], expect.any(String)))
  })

  it('does not finalize a late response after another workspace replaces the Interview', async () => {
    let finish!: (reply: Awaited<ReturnType<typeof sendInterviewMessage>>) => void
    vi.mocked(sendInterviewMessage).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const { unmount } = render(<ObjectiveInterview />)
    fireEvent.click(screen.getByText('Apa saja yang bisa saya klasifikasikan dari dataset ini?'))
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

  it('shows a Stop control while loading and cancels the active request immediately', async () => {
    let finish!: (response: Awaited<ReturnType<typeof sendInterviewMessage>>) => void
    vi.mocked(sendInterviewMessage).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<ObjectiveInterview />)
    fireEvent.change(screen.getByPlaceholderText(/Ketik jawaban/), { target: { value: 'Halo AI' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))

    const stop = await screen.findByRole('button', { name: 'Hentikan respons AI' })
    expect(screen.getByText(/AI sedang menganalisis dataset/)).toBeInTheDocument()
    const activeInterviewId = vi.mocked(sendInterviewMessage).mock.calls[0][2]
    expect(activeInterviewId).toEqual(expect.any(String))

    fireEvent.click(stop)

    expect(cancelInterviewMessage).toHaveBeenCalledWith(activeInterviewId)
    expect(screen.queryByText(/AI sedang menganalisis dataset/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hentikan respons AI' })).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText(/Ketik jawaban/)).toBeEnabled()

    await act(async () => { finish({ reply: 'Terlambat', is_complete: false }) })
  })

  it.each(['resolve', 'reject'] as const)('keeps cancelled history and ignores a late %s response', async (outcome) => {
    let resolveRequest!: (response: Awaited<ReturnType<typeof sendInterviewMessage>>) => void
    let rejectRequest!: (reason?: unknown) => void
    vi.mocked(sendInterviewMessage).mockImplementationOnce(() => new Promise((resolve, reject) => {
      resolveRequest = resolve
      rejectRequest = reject
    }))
    render(<ObjectiveInterview />)
    fireEvent.change(screen.getByPlaceholderText(/Ketik jawaban/), { target: { value: 'Tolong analisis' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))
    fireEvent.click(await screen.findByRole('button', { name: 'Hentikan respons AI' }))

    expect(screen.getByText('Tolong analisis')).toBeInTheDocument()
    const cancelledLabels = screen.getAllByText('Pesan dibatalkan')
    expect(cancelledLabels).toHaveLength(2)
    const caption = cancelledLabels.find((element) => element.classList.contains('italic'))
    expect(caption).toBeDefined()
    expect(caption).toHaveClass('italic', 'opacity-70')
    expect(cancelledLabels.some((element) => element.closest('.chat-md-body'))).toBe(true)
    expect(screen.getAllByRole('button', { name: 'Salin pesan' })).toHaveLength(1)
    expect(screen.queryByText(/Maaf, terjadi kesalahan/)).not.toBeInTheDocument()

    await act(async () => {
      if (outcome === 'resolve') {
        resolveRequest({
          reply: 'Terlambat',
          is_complete: true,
          spec: { objective_text: 'Prediksi', problem_type: 'classification', target_column: 'nilai' },
          suggested_quick_reply: 'Lanjut',
        })
      } else {
        rejectRequest(new Error('EXECUTION_CANCELLED'))
      }
      await Promise.resolve()
    })

    expect(screen.queryByText('Terlambat')).not.toBeInTheDocument()
    expect(screen.queryByText(/Maaf, terjadi kesalahan/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Lanjutkan:/)).not.toBeInTheDocument()
    expect(finalizeObjectiveSpec).not.toHaveBeenCalled()
    expect(mockSetChatHistory).not.toHaveBeenCalled()
    expect(mockSetObjective).not.toHaveBeenCalled()
    expect(mockSetObjectiveSpec).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText(/Ketik jawaban/)).toBeEnabled()
  })

  it('sends the next message with cancelled messages still in local history', async () => {
    let resolveFirst!: (response: Awaited<ReturnType<typeof sendInterviewMessage>>) => void
    vi.mocked(sendInterviewMessage)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ reply: 'Balasan berikutnya', is_complete: false })
    render(<ObjectiveInterview />)
    const input = screen.getByPlaceholderText(/Ketik jawaban/)
    fireEvent.change(input, { target: { value: 'Tolong analisis' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))
    fireEvent.click(await screen.findByRole('button', { name: 'Hentikan respons AI' }))
    const firstInterviewId = vi.mocked(sendInterviewMessage).mock.calls[0][2]

    fireEvent.change(input, { target: { value: 'Pesan baru' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))
    expect(await screen.findByText('Balasan berikutnya')).toBeInTheDocument()

    expect(sendInterviewMessage).toHaveBeenCalledTimes(2)
    const secondCall = vi.mocked(sendInterviewMessage).mock.calls[1]
    expect(secondCall[0]).toBe('Pesan baru')
    expect(secondCall[1].map(({ role, content }) => ({ role, content }))).toEqual([
      { role: 'user', content: 'Tolong analisis' },
      { role: 'assistant', content: 'Pesan dibatalkan' },
    ])
    expect(secondCall[2]).toEqual(expect.any(String))
    expect(secondCall[2]).not.toBe(firstInterviewId)
    expect(screen.getByText('Pesan baru')).toBeInTheDocument()

    await act(async () => { resolveFirst({ reply: 'Terlambat', is_complete: false }) })
  })

  it('cancels the active request and clears state when Reset Chat is clicked while loading', async () => {
    let resolveRequest!: (response: Awaited<ReturnType<typeof sendInterviewMessage>>) => void
    vi.mocked(sendInterviewMessage).mockImplementationOnce(() => new Promise((resolve) => { resolveRequest = resolve }))
    render(<ObjectiveInterview />)
    fireEvent.change(screen.getByPlaceholderText(/Ketik jawaban/), { target: { value: 'Tolong analisis' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))
    const activeInterviewId = vi.mocked(sendInterviewMessage).mock.calls[0][2]

    fireEvent.click(screen.getByText('Reset Chat'))

    expect(cancelInterviewMessage).toHaveBeenCalledWith(activeInterviewId)
    expect(screen.queryByText('Tolong analisis')).not.toBeInTheDocument()
    expect(screen.queryByText(/AI sedang menganalisis dataset/)).not.toBeInTheDocument()
    expect(screen.getByText('Mulai dari mana kita hari ini?')).toBeInTheDocument()

    await act(async () => {
      resolveRequest({
        reply: 'Terlambat',
        is_complete: true,
        spec: { objective_text: 'Prediksi', problem_type: 'classification', target_column: 'nilai' },
      })
      await Promise.resolve()
    })

    expect(screen.queryByText('Terlambat')).not.toBeInTheDocument()
    expect(screen.queryByText('Spec card')).not.toBeInTheDocument()
    expect(finalizeObjectiveSpec).not.toHaveBeenCalled()
    expect(mockSetChatHistory).not.toHaveBeenCalled()
  })

  it('cancels the active request on unmount', async () => {
    let resolveRequest!: (response: Awaited<ReturnType<typeof sendInterviewMessage>>) => void
    vi.mocked(sendInterviewMessage).mockImplementationOnce(() => new Promise((resolve) => { resolveRequest = resolve }))
    const { unmount } = render(<ObjectiveInterview />)
    fireEvent.change(screen.getByPlaceholderText(/Ketik jawaban/), { target: { value: 'Tolong analisis' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))
    const activeInterviewId = vi.mocked(sendInterviewMessage).mock.calls[0][2]

    unmount()

    expect(cancelInterviewMessage).toHaveBeenCalledWith(activeInterviewId)
    await act(async () => {
      resolveRequest({
        reply: 'Terlambat',
        is_complete: true,
        spec: { objective_text: 'Prediksi', problem_type: 'classification', target_column: 'nilai' },
      })
      await Promise.resolve()
    })
    expect(finalizeObjectiveSpec).not.toHaveBeenCalled()
    expect(mockSetChatHistory).not.toHaveBeenCalled()
  })

  it('cancels the active request when projectGeneration changes while mounted', async () => {
    let resolveRequest!: (response: Awaited<ReturnType<typeof sendInterviewMessage>>) => void
    vi.mocked(sendInterviewMessage).mockImplementationOnce(() => new Promise((resolve) => { resolveRequest = resolve }))
    const { rerender } = render(<ObjectiveInterview />)
    fireEvent.change(screen.getByPlaceholderText(/Ketik jawaban/), { target: { value: 'Tolong analisis' } })
    fireEvent.click(screen.getByTitle('Kirim Pesan'))
    const activeInterviewId = vi.mocked(sendInterviewMessage).mock.calls[0][2]

    mockPlanningState.projectGeneration += 1
    rerender(<ObjectiveInterview />)

    expect(cancelInterviewMessage).toHaveBeenCalledWith(activeInterviewId)
    expect(screen.queryByText(/AI sedang menganalisis dataset/)).not.toBeInTheDocument()
    await act(async () => {
      resolveRequest({
        reply: 'Terlambat',
        is_complete: true,
        spec: { objective_text: 'Prediksi', problem_type: 'classification', target_column: 'nilai' },
      })
      await Promise.resolve()
    })
    expect(finalizeObjectiveSpec).not.toHaveBeenCalled()
    expect(mockSetChatHistory).not.toHaveBeenCalled()
  })
})
