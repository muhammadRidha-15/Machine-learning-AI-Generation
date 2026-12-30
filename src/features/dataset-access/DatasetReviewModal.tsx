import { useRef, useState } from 'react'
import { LuShieldCheck, LuTriangleAlert } from 'react-icons/lu'
import { usePipelineStore } from '../../stores/pipeline'
import { Badge, Button, Modal } from '../../shared/components/ui'
import { privacyCategories, scanDatasetColumns } from './datasetReview'
import type { DatasetReview, PrivacyFinding } from './datasetReview'

const actionSize = 'min-h-11'

export function DatasetReviewModal() {
  const review = usePipelineStore((s) => s.pendingDatasetReview)
  return review ? <ReviewDialog key={review.path + review.header.fingerprint} review={review} /> : null
}

function ReviewDialog({ review }: { review: DatasetReview }) {
  const confirm = usePipelineStore((s) => s.confirmDatasetReview)
  const cancel = usePipelineStore((s) => s.cancelDatasetReview)
  const [phase, setPhase] = useState<'entry' | 'checking' | 'review' | 'saving'>('entry')
  const [findings, setFindings] = useState<PrivacyFinding[] | null>(null)
  const [excluded, setExcluded] = useState<Set<number>>(() => new Set())
  const [scanFailed, setScanFailed] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const request = useRef(0)
  const headerRef = useRef<HTMLDivElement>(null)
  const { columns } = review.header
  const filename = review.path.split(/[\\/]/).pop()
  const flags = new Map(findings?.map((finding) => [finding.index, finding]))
  const keptCount = columns.length - excluded.size
  const matchesAdvice = findings !== null && excluded.size === flags.size
    && [...flags.keys()].every((index) => excluded.has(index))

  const show = (next: typeof phase) => {
    setPhase(next)
    headerRef.current?.focus()
  }

  const manual = () => {
    request.current += 1
    show('review')
  }

  const scan = async () => {
    const id = ++request.current
    setScanFailed(false)
    show('checking')
    try {
      const items = await scanDatasetColumns(review)
      if (id !== request.current) return
      setFindings(items)
      setExcluded(new Set(items.map((finding) => finding.index)))
    } catch {
      if (id !== request.current) return
      setScanFailed(true)
    }
    show('review')
  }

  const close = () => {
    if (phase === 'saving') return
    request.current += 1
    cancel()
  }

  const save = async () => {
    if (phase !== 'review' || !keptCount) return
    const kept = columns.flatMap((_, index) => excluded.has(index) ? [] : [index])
    setSaveFailed(false)
    show('saving')
    try {
      await confirm(kept)
    } catch {
      setSaveFailed(true)
      show('review')
    }
  }

  const title = { entry: 'Tinjau kolom untuk privasi', checking: 'Memeriksa nama kolom…', review: 'Pilih kolom yang akan dihapus', saving: 'Menyiapkan dataset…' }[phase]
  return (
    <Modal.Root isOpen onClose={close} closeOnBackdropClick={false} closeOnEscape={phase !== 'saving'}
      initialFocusRef={headerRef} size={phase === 'review' ? 'xl' : 'lg'}>
      <Modal.Header>
        <div ref={headerRef} tabIndex={-1} className="flex min-w-0 items-center gap-3">
          <span className="shrink-0 rounded-xl bg-primary-subtle p-3 text-primary-text"><LuShieldCheck size={22} aria-hidden /></span>
          <div className="min-w-0">
            <Modal.Title className="text-xl tracking-tight">{title}</Modal.Title>
            <Modal.Description className="wrap-anywhere">{filename} · {columns.length} kolom</Modal.Description>
          </div>
        </div>
      </Modal.Header>
      {phase !== 'review' ? (
        <>
          <Modal.Body>
            <div className="space-y-1.5 rounded-lg border border-border bg-surface-subtle p-4 text-sm" role={phase === 'entry' ? undefined : 'status'}>
              <p className="font-semibold">{phase === 'entry' ? 'Apa yang dibagikan ke AI?' : phase === 'checking' ? 'Hanya nama kolom yang dikirim' : 'Kolom yang dipertahankan sedang disalin'}</p>
              <p className="text-text-secondary">
                {phase === 'entry'
                  ? 'Jika memilih Periksa dengan AI, hanya nama kolom yang dikirim ke AI. AI meninjau nama kolom untuk mendeteksi kolom yang berpotensi mengidentifikasi seseorang. Jika memilih Tinjau manual, nama kolom tidak dikirim ke AI untuk pemeriksaan ini.'
                  : phase === 'checking' ? 'AI sedang mencari kolom yang mungkin sensitif. Anda dapat beralih ke tinjauan manual.'
                  : 'File CSV asli tetap utuh.'}
              </p>
            </div>
          </Modal.Body>
          <Modal.Footer className="flex-wrap">
            <Button className={'mr-auto ' + actionSize} variant="secondary" onClick={close} disabled={phase === 'saving'}>Batalkan impor</Button>
            {phase !== 'saving' && <Button className={actionSize} variant="secondary" onClick={manual}>Tinjau manual</Button>}
            <Button className={actionSize} isLoading={phase !== 'entry'} onClick={() => void scan()}>
              {phase === 'checking' ? 'Memeriksa…' : phase === 'saving' ? 'Menyiapkan…' : 'Periksa dengan AI'}
            </Button>
          </Modal.Footer>
        </>
      ) : (
        <>
          <Modal.Body className="space-y-4">
            {saveFailed && <p role="alert" className="rounded-lg bg-error-subtle p-3 text-sm text-error">Dataset kerja belum dibuat. Pilihan dipertahankan. Jika CSV berubah, batalkan lalu impor ulang.</p>}
            <div className={'flex items-start gap-2 rounded-lg p-3 text-sm ' + (scanFailed || findings?.length ? 'bg-warning-subtle' : 'bg-surface-subtle')} role="status">
              {(scanFailed || Boolean(findings?.length)) && <LuTriangleAlert className="mt-0.5 shrink-0 text-warning" size={16} aria-hidden />}
              <div>
                <p className="font-semibold">{scanFailed ? 'Pemeriksaan AI gagal' : findings ? (findings.length ? findings.length + ' kolom mungkin sensitif' : 'AI tidak menandai kolom') : 'Tinjauan manual'}</p>
                <p className="text-text-secondary">
                  Centang kolom yang ingin dihapus dari dataset kerja.
                  {findings && ' AI hanya menilai nama kolom. Tinjau juga kolom yang tidak ditandai.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <h3 className="text-base font-semibold">Kolom dataset</h3>
              <div className="flex flex-wrap">
                {scanFailed && <Button variant="ghost" className={actionSize} onClick={() => void scan()}>Coba pemeriksaan lagi</Button>}
                {findings && (
                  <Button variant="ghost" className={actionSize} disabled={matchesAdvice} onClick={() => setExcluded(new Set(flags.keys()))}>
                    {matchesAdvice ? 'Saran AI diterapkan' : 'Pakai saran AI'}
                  </Button>
                )}
                <Button variant="ghost" className={actionSize} disabled={!excluded.size} onClick={() => setExcluded(new Set())}>Bersihkan centang</Button>
              </div>
            </div>
            <div role="region" aria-label="Daftar kolom dataset" tabIndex={0}
              className="max-h-[42vh] overflow-auto rounded-lg border border-border focus-visible:outline-2 focus-visible:outline-primary">
              <table className="w-full min-w-[34rem] table-fixed text-left text-sm">
                <thead className="sticky top-0 bg-surface-raised text-text-secondary">
                  <tr>
                    <th scope="col" className="w-16 px-3 py-2 text-center">Hapus</th>
                    <th scope="col" className="w-[30%] px-3 py-2">Nama kolom</th>
                    <th scope="col" className="w-32 px-3 py-2">Label</th>
                    <th scope="col" className="px-3 py-2">Tinjau Privasi</th>
                  </tr>
                </thead>
                <tbody>
                  {columns.map((name, index) => {
                    const flag = flags.get(index)
                    return (
                      <tr key={index} className="border-t border-border even:bg-surface-subtle">
                        <td className="px-3 py-1">
                          <label className="flex min-h-11 cursor-pointer items-center justify-center">
                            <input type="checkbox" className="size-5 accent-error focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                              aria-label={'Hapus ' + (name || 'kolom tanpa nama') + ' (kolom ' + (index + 1) + ')'} checked={excluded.has(index)}
                              onChange={({ target }) => {
                                const checked = target.checked
                                setExcluded((current) => {
                                  const next = new Set(current)
                                  if (checked) next.add(index)
                                  else next.delete(index)
                                  return next
                                })
                              }} />
                          </label>
                        </td>
                        <td className="wrap-anywhere px-3 py-2 font-medium">{name || '(tanpa nama)'}</td>
                        <td className="px-3 py-2">
                          {flag ? <Badge variant="error">{privacyCategories[flag.category]}</Badge> : <span aria-hidden>—</span>}
                        </td>
                        <td className="wrap-anywhere px-3 py-2 text-text-secondary">
                          {flag ? flag.reason : findings ? 'Tidak ditandai' : 'Belum diperiksa'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="rounded-lg bg-primary-subtle p-3 text-sm text-primary-text">
              Kolom yang dipertahankan digunakan untuk pipeline dan dapat dibaca oleh AI. Provider cadangan juga dapat menerima konteks ini. File CSV asli tetap utuh.
            </p>
          </Modal.Body>
          <Modal.Footer className="flex-wrap">
            <div className="mr-auto text-sm" aria-live="polite">
              <p className="font-medium">{excluded.size} dihapus · {keptCount} dipertahankan</p>
              {!keptCount && <p className="text-error">Pertahankan minimal satu kolom.</p>}
            </div>
            <Button className={actionSize} variant="secondary" onClick={close}>Batalkan impor</Button>
            <Button className={actionSize} disabled={!keptCount} onClick={() => void save()}>
              {saveFailed ? 'Coba simpan lagi' : 'Gunakan ' + keptCount + ' kolom'}
            </Button>
          </Modal.Footer>
        </>
      )}
    </Modal.Root>
  )
}
