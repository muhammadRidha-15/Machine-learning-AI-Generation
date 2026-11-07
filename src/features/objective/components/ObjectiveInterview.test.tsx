// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectiveInterview } from './ObjectiveInterview'
import { sendInterviewMessage } from '../interview.service'

vi.mock('../interview.service', () => ({
  sendInterviewMessage: vi.fn(),
  finalizeObjectiveSpec: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('./ObjectiveSpecCard', () => ({
  ObjectiveSpecCard: () => <div>Spec card</div>,
}))
vi.mock('../../../stores/pipeline', () => {
  const state = {
    datasetProfile: null, previewPlan: [], isLoading: false, isPlanningPreview: false,
    setObjective: vi.fn(), setTargetColumn: vi.fn(), setObjectiveSpec: vi.fn(),
    setSelectedAlgorithm: vi.fn(), setTrainingMode: vi.fn(), setMultiModelCandidates: vi.fn(),
    fetchDatasetAlgorithms: vi.fn().mockResolvedValue(undefined),
    buildPreviewPlan: vi.fn(), confirmPreviewPlan: vi.fn(),
  }
  return { usePipelineStore: (selector: (value: typeof state) => unknown) => selector(state) }
})

describe('ObjectiveInterview', () => {
  const scroll = vi.fn()
  const scrollIntoView = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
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

  it('places the completed spec after an unshrunk response and scrolls to the end', async () => {
    vi.mocked(sendInterviewMessage).mockResolvedValue({
      reply: '### Hasil akhir', is_complete: true,
      spec: { objective_text: 'Prediksi', problem_type: 'regression', target_column: 'nilai' },
    })
    const { container } = render(<ObjectiveInterview />)
    fireEvent.click(screen.getByText('Saya ingin memprediksi sesuatu dari data ini'))
    const heading = await screen.findByRole('heading', { name: 'Hasil akhir' })
    const card = await screen.findByText('Spec card')
    expect(heading.closest('.shrink-0')).toBeInTheDocument()
    expect(card.parentElement).toHaveClass('shrink-0')
    expect(heading.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await waitFor(() => expect(scroll).toHaveBeenCalled())
    expect(container.querySelector('.chat-md-body')).toBeInTheDocument()
  })
})
