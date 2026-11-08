import { useRef, useSyncExternalStore } from 'react'
import { LuFileChartLine, LuFileWarning, LuFolder, LuInfo, LuSave, LuTriangleAlert } from 'react-icons/lu'
import { Badge, Button, Card, Modal } from '../../../shared/components/ui'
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
  const displayPath = inspection?.displayPath ?? ''
  const lastSeparator = Math.max(displayPath.lastIndexOf('/'), displayPath.lastIndexOf('\\'))
  const fileName = displayPath.slice(lastSeparator + 1) || 'File proyek'
  const directory = lastSeparator < 0 ? '' : displayPath.slice(0, lastSeparator + 1)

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
        size="lg"
        className="[&]:max-w-[600px] [&]:border-[#DEE4DC] [&]:bg-white text-[#24332B] dark:[&]:border-[#354039] dark:[&]:bg-[#1D2620] dark:text-[#EDF2ED]"
        closeOnBackdropClick={false}
        initialFocusRef={targetActionRef}
      >
        <Modal.Header className="[&]:items-start gap-4 [&]:border-b-0 [&]:px-5 [&]:pt-6 [&]:pb-6 sm:[&]:px-7 sm:[&]:pt-7">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-[#EEDDBD] bg-[#FBF5E9] text-[#986229] dark:border-[#655234] dark:bg-[#372E20] dark:text-[#E4BF82]">
            <LuFileWarning aria-hidden="true" size={24} strokeWidth={1.6} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-[#738076] dark:text-[#A4B2A6]">Penyimpanan proyek</p>
            <Modal.Title className="[&]:text-xl leading-tight tracking-[-0.025em] [&]:text-[#24332B] sm:[&]:text-[23px] dark:[&]:text-[#EDF2ED]">
              {supportsOverwrite ? 'File proyek sudah ada' : 'File proyek tidak dapat diganti'}
            </Modal.Title>
            <Modal.Description className="mt-2 [&]:text-[13px] leading-relaxed [&]:text-[#657168] dark:[&]:text-[#B0BDB2]">
              {supportsOverwrite ? 'Ada file dengan nama yang sama di lokasi tujuan.' : 'File di lokasi tujuan tidak dapat ditimpa dengan aman.'}
            </Modal.Description>
          </div>
          <Modal.CloseButton aria-label="Tutup dialog" className="-mr-1 -mt-1 shrink-0" />
        </Modal.Header>
        <Modal.Body className="space-y-5 [&]:px-5 [&]:pt-0 [&]:pb-7 sm:[&]:px-7">
          <Card aria-label="File di lokasi tujuan" className="overflow-hidden [&]:rounded-xl [&]:border-[#E1E6DE] [&]:bg-[#F8FAF7] dark:[&]:border-[#3A463D] dark:[&]:bg-[#242F27]">
            <div className="flex flex-wrap items-center gap-3 px-4 py-4">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-[#DFE8DE] bg-white text-[#3D7A5F] dark:border-[#425348] dark:bg-[#2C3C31] dark:text-[#A2C5AE]">
                <LuFileChartLine aria-hidden="true" size={21} strokeWidth={1.5} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="break-all text-sm font-semibold tracking-[-0.01em] text-[#29392D] dark:text-[#ECF3EC]">{fileName}</p>
                <p className="mt-0.5 text-xs text-[#748075] dark:text-[#A8B6AB]">Proyek MLFlow Studio</p>
              </div>
              <Badge variant={supportsOverwrite ? 'warning' : 'error'} className="[&]:rounded-md [&]:py-1 [&]:text-[10px]">
                {supportsOverwrite ? 'File sudah ada' : 'Tidak dapat diganti'}
              </Badge>
            </div>
            <div className="flex items-start gap-2 border-t border-[#E5E9E1] px-4 py-3 dark:border-[#3A463D]">
              <LuFolder aria-hidden="true" className="mt-0.5 shrink-0 text-[#849080] dark:text-[#96A79A]" size={14} strokeWidth={1.6} />
              <p className="break-all font-mono text-[11px] leading-relaxed text-[#657263] dark:text-[#ABB9AD]">{directory || (displayPath ? 'Folder saat ini' : 'Lokasi file tidak tersedia')}</p>
            </div>
          </Card>
          <div className="flex items-start gap-2.5 rounded-lg bg-[#FBF6ED] px-3.5 py-3 dark:bg-[#342D22]">
            <LuInfo aria-hidden="true" className="mt-0.5 shrink-0 text-[#A57238] dark:text-[#DEB779]" size={17} strokeWidth={1.6} />
            <div className="text-xs leading-relaxed">
              <p className="font-medium text-[#78582E] dark:text-[#E2C293]">{supportsOverwrite ? 'Mengganti file akan menimpa isinya.' : 'Simpan proyek ke file baru untuk melanjutkan.'}</p>
              <p className="mt-0.5 text-[#8A7557] dark:text-[#BFA98B]">Pilih “Simpan sebagai” untuk membuat file baru.</p>
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer className="[&]:border-[#DEE4DC] [&]:bg-[#FCFDFB] [&]:px-5 [&]:py-5 sm:[&]:px-7 dark:[&]:border-[#354039] dark:[&]:bg-[#202A23]">
          <div className="grid w-full grid-cols-1 items-center gap-2.5 sm:grid-cols-[1fr_auto_auto]">
            <Button variant="ghost" className="order-3 min-h-10 [&]:px-3.5 [&]:text-[13px] sm:order-1 sm:justify-self-start" onClick={() => controller.resolveTarget('cancel')}>Batal</Button>
            {supportsOverwrite && (
              <Button variant="secondary" className="order-2 min-h-10 [&]:border-[#DDDFD7] [&]:bg-white [&]:px-4 [&]:text-[13px] [&]:text-[#9D4E3C] [&]:hover:border-[#D8B1A6] [&]:hover:bg-[#FBF2EE] dark:[&]:border-[#4C4B3F] dark:[&]:bg-[#27322A] dark:[&]:text-[#E2AD98] dark:[&]:hover:border-[#8A6452] dark:[&]:hover:bg-[#3D3028]" onClick={() => controller.resolveTarget('overwrite')}>Ganti file</Button>
            )}
            <Button ref={targetActionRef} leftIcon={<LuSave aria-hidden="true" size={16} strokeWidth={1.7} />} className="order-1 min-h-10 border border-[#3D7A5F] [&]:bg-[#3D7A5F] [&]:px-4 [&]:text-[13px] [&]:font-semibold shadow-sm [&]:hover:border-[#30644D] [&]:hover:bg-[#30644D] sm:order-3 sm:col-start-3 dark:border-[#A2C5AE] dark:[&]:bg-[#A2C5AE] dark:[&]:text-[#1A3023] dark:[&]:hover:border-[#B7D6C1] dark:[&]:hover:bg-[#B7D6C1]" onClick={() => controller.resolveTarget('save-as')}>Simpan sebagai…</Button>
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
