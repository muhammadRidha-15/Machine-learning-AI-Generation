import { useRef, useSyncExternalStore } from 'react'
import { LuFileWarning, LuInfo, LuTriangleAlert } from 'react-icons/lu'
import { Badge, Button, Input, Modal } from '../../../shared/components/ui'
import { ProjectFileDialogController } from '../projectFileDialogController'

export interface ProjectFileDialogsProps {
  controller: ProjectFileDialogController
  onSaveDirty?: () => Promise<boolean>
  onDiscardDirty?: () => Promise<boolean>
  onCancelDirty?: () => void
}

export function ProjectFileDialogs({ controller, onSaveDirty, onDiscardDirty, onCancelDirty }: ProjectFileDialogsProps) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const dirtyActionRef = useRef<HTMLButtonElement | null>(null)
  const targetActionRef = useRef<HTMLButtonElement | null>(null)

  const resolveDirty = async (action?: () => Promise<boolean>) => {
    if (!action || await action()) controller.closeDirtyDialog()
  }
  const cancelDirty = () => {
    onCancelDirty?.()
    controller.closeDirtyDialog()
  }
  const inspection = state.targetInspection
  const supportsOverwrite = inspection?.status === 'conflict'

  return (
    <>
      <Modal.Root
        isOpen={state.dirtyIntent !== null}
        onClose={cancelDirty}
        role="alertdialog"
        size="sm"
        closeOnBackdropClick={false}
        initialFocusRef={dirtyActionRef}
      >
        <Modal.Header>
          <div className="flex items-center gap-2">
            <LuTriangleAlert aria-hidden="true" className="text-warning" size={20} />
            <Modal.Title>Perubahan Belum Disimpan</Modal.Title>
          </div>
        </Modal.Header>
        <Modal.Body>
          <Modal.Description>
            Simpan perubahan sebelum melanjutkan agar proyek aktif tidak hilang.
          </Modal.Description>
          {state.closeError && <p role="alert" className="text-sm text-error">{state.closeError}</p>}
        </Modal.Body>
        <Modal.Footer>
          <div className="flex w-full justify-end gap-2">
            <Button variant="ghost" onClick={cancelDirty}>Batal</Button>
            <Button variant="danger" onClick={() => void resolveDirty(onDiscardDirty)}>Jangan Simpan</Button>
            <Button ref={dirtyActionRef} onClick={() => void resolveDirty(onSaveDirty)}>Simpan</Button>
          </div>
        </Modal.Footer>
      </Modal.Root>

      <Modal.Root
        isOpen={inspection !== null}
        onClose={() => controller.resolveTarget('cancel')}
        role="alertdialog"
        size="sm"
        closeOnBackdropClick={false}
        initialFocusRef={targetActionRef}
      >
        <Modal.Header>
          <div className="flex items-center gap-2">
            <LuFileWarning aria-hidden="true" className="text-warning" size={20} />
            <Modal.Title>Konflik File Proyek</Modal.Title>
          </div>
        </Modal.Header>
        <Modal.Body className="space-y-3">
          <Modal.Description>
            File di disk tidak dapat dipakai untuk simpan aman tanpa keputusan Anda.
          </Modal.Description>
          {inspection && <Input aria-label="Path file proyek" value={inspection.displayPath ?? ''} readOnly />}
          <Badge variant={supportsOverwrite ? 'warning' : 'error'}>
            {supportsOverwrite ? 'File sudah ada' : 'Overwrite tidak didukung aman'}
          </Badge>
        </Modal.Body>
        <Modal.Footer>
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => controller.resolveTarget('cancel')}>Batal</Button>
            <Button variant="secondary" onClick={() => controller.resolveTarget('reload')}>Reload From Disk</Button>
            <Button variant="secondary" onClick={() => controller.resolveTarget('save-as')}>Simpan Proyek Sebagai...</Button>
            {supportsOverwrite && <Button ref={targetActionRef} variant="danger" onClick={() => controller.resolveTarget('overwrite')}>Overwrite Anyway</Button>}
          </div>
        </Modal.Footer>
      </Modal.Root>

      <Modal.Root
        isOpen={state.openError !== null}
        onClose={() => controller.setOpenError(null)}
        role="alertdialog"
        size="sm"
        closeOnBackdropClick={true}
      >
        <Modal.Header>
          <div className="flex items-center gap-2">
            <LuTriangleAlert aria-hidden="true" className="text-error" size={20} />
            <Modal.Title>Gagal Membuka Proyek</Modal.Title>
          </div>
        </Modal.Header>
        <Modal.Body className="space-y-3">
          <Modal.Description>
            File proyek tidak dapat dimuat ke workspace.
          </Modal.Description>
          {state.openError && (
            <p role="alert" className="text-sm text-error bg-error/10 p-2.5 rounded border border-error/20 break-words">
              {state.openError}
            </p>
          )}
        </Modal.Body>
        <Modal.Footer>
          <div className="flex w-full justify-end">
            <Button onClick={() => controller.setOpenError(null)}>Tutup</Button>
          </div>
        </Modal.Footer>
      </Modal.Root>

      <Modal.Root
        isOpen={state.saveError !== null}
        onClose={() => controller.setSaveError(null)}
        role="alertdialog"
        size="sm"
        closeOnBackdropClick={true}
      >
        <Modal.Header>
          <div className="flex items-center gap-2">
            <LuTriangleAlert aria-hidden="true" className="text-error" size={20} />
            <Modal.Title>Gagal Menyimpan Proyek</Modal.Title>
          </div>
        </Modal.Header>
        <Modal.Body className="space-y-3">
          <Modal.Description>
            Proyek tidak dapat disimpan.
          </Modal.Description>
          {state.saveError && (
            <p role="alert" className="text-sm text-error bg-error/10 p-2.5 rounded border border-error/20 break-words">
              {state.saveError}
            </p>
          )}
        </Modal.Body>
        <Modal.Footer>
          <div className="flex w-full justify-end">
            <Button onClick={() => controller.setSaveError(null)}>Tutup</Button>
          </div>
        </Modal.Footer>
      </Modal.Root>

      <Modal.Root
        isOpen={state.saveInfo !== null}
        onClose={() => controller.setSaveInfo(null)}
        role="dialog"
        size="sm"
        closeOnBackdropClick={true}
      >
        <Modal.Header>
          <div className="flex items-center gap-2">
            <LuInfo aria-hidden="true" className="text-primary" size={20} />
            <Modal.Title>Simpan Proyek</Modal.Title>
          </div>
        </Modal.Header>
        <Modal.Body>
          <Modal.Description>{state.saveInfo}</Modal.Description>
        </Modal.Body>
        <Modal.Footer>
          <div className="flex w-full justify-end">
            <Button onClick={() => controller.setSaveInfo(null)}>OK</Button>
          </div>
        </Modal.Footer>
      </Modal.Root>
    </>
  )
}
