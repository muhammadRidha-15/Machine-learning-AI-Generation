import { useRef } from 'react'
import { Button, Modal } from '../../../../shared/components/ui'

interface Props { isOpen: boolean; busy: boolean; onClose: () => void; onConfirm: () => void }

export function AlgorithmChangeModal({ isOpen, busy, onClose, onConfirm }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  return (
    <Modal isOpen={isOpen} onClose={onClose} role="alertdialog" initialFocusRef={cancelRef}
      closeOnEscape={!busy} closeOnBackdropClick={!busy}>
      <Modal.Header><Modal.Title>Ubah algoritma dan buat ulang training?</Modal.Title></Modal.Header>
      <Modal.Body>
        <Modal.Description>
          Hasil training, evaluasi, metrik, model, dan ekspor model sebelumnya menjadi tidak berlaku.
          Pipeline akan disiapkan ulang sesuai algoritma baru. Preprocessing perlu dijalankan ulang,
          kemudian jalankan training melalui tombol Jalankan. Training tidak berjalan otomatis.
        </Modal.Description>
      </Modal.Body>
      <Modal.Footer className="flex-wrap">
        <Button ref={cancelRef} variant="secondary" disabled={busy} onClick={onClose}>Batal</Button>
        <Button isLoading={busy} onClick={onConfirm}>Ubah &amp; Buat Ulang Training</Button>
      </Modal.Footer>
    </Modal>
  )
}
