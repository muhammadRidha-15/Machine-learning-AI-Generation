import { useState, useEffect } from 'react'
import { LuPackage, LuRefreshCw, LuCheck, LuInfo, LuCircleAlert, LuX } from 'react-icons/lu'
import { Modal } from '../../shared/components/ui'
import { usePackageManager } from './usePackageManager'
import { PackageListSection, PackageInstallSection, CustomStepLibrarySection } from './components'

interface LibraryManagerModalProps {
  isOpen: boolean
  onClose: () => void
}

type TabType = 'required' | 'optional' | 'custom-steps'

export function LibraryManagerModal({ isOpen, onClose }: LibraryManagerModalProps) {
  const [activeTab, setActiveTab] = useState<TabType>('required')
  const [searchQuery, setSearchQuery] = useState('')
  const [customPackageInput, setCustomPackageInput] = useState('')
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const {
    packages,
    pythonVersion,
    environmentPath,
    isLoading,
    operatingPackage,
    error,
    refreshPackages,
    installPackage,
    uninstallPackage,
    requiredPackages,
    optionalPackages,
  } = usePackageManager(false)

  useEffect(() => {
    if (isOpen) {
      refreshPackages()
      setNotice(null)
      setSearchQuery('')
      setCustomPackageInput('')
    }
  }, [isOpen, refreshPackages])

  const showNotice = (type: 'success' | 'error', message: string) => {
    setNotice({ type, message })
    setTimeout(() => setNotice((prev) => (prev?.message === message ? null : prev)), 5000)
  }

  const reqInstalled = requiredPackages.filter((p) => p.status === 'installed').length
  const optInstalled = optionalPackages.filter((p) => p.status === 'installed').length

  const handleInstall = async (pkgName: string) => {
    try {
      const res = await installPackage(pkgName)
      showNotice(res.success ? 'success' : 'error', res.success ? `Berhasil menginstall paket ${pkgName}` : `Gagal menginstall ${pkgName}: ${res.message}`)
      if (res.success && customPackageInput.toLowerCase() === pkgName.toLowerCase()) setCustomPackageInput('')
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleUninstall = async (pkgName: string) => {
    try {
      const res = await uninstallPackage(pkgName)
      showNotice(res.success ? 'success' : 'error', res.success ? `Berhasil menghapus paket ${pkgName}` : `Gagal menghapus ${pkgName}: ${res.message}`)
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <Modal.Root isOpen={isOpen} onClose={onClose} size="lg">
      <Modal.Header className="px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
            <LuPackage size={18} />
          </div>
          <div>
            <Modal.Title className="text-base font-semibold text-text-primary">Python Library & Package Manager</Modal.Title>
            {pythonVersion && (
              <span className="text-xs text-text-tertiary">Env: v{pythonVersion} ({environmentPath || 'active python'})</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={refreshPackages}
            disabled={isLoading || operatingPackage !== null}
            title="Refresh daftar package"
            aria-label="Refresh daftar package"
            className="flex items-center rounded-sm border border-border p-1.5 text-text-secondary hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            <LuRefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
          </button>
          <Modal.CloseButton aria-label="Tutup library manager" />
        </div>
      </Modal.Header>

      {notice && (
        <div className={`flex items-center justify-between border-b border-border px-5 py-2.5 text-xs font-medium ${notice.type === 'success' ? 'bg-primary/10 text-primary' : 'bg-error/10 text-error'}`}>
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? <LuCheck size={16} /> : <LuCircleAlert size={16} />}
            <span>{notice.message}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} aria-label="Tutup notifikasi" className="p-0.5 hover:opacity-80">
            <LuX size={14} />
          </button>
        </div>
      )}

      {error && !notice && (
        <div className="flex items-center gap-2 border-b border-border bg-error/10 px-5 py-2.5 text-xs text-error">
          <LuInfo size={16} />
          <span>{error}</span>
        </div>
      )}

      <div className="flex border-b border-border bg-surface px-5">
        {(['required', 'optional', 'custom-steps'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`flex items-center gap-2 border-b-2 px-3.5 py-2 text-sm font-medium transition-colors ${
              activeTab === tab ? 'border-primary text-primary' : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            <span>{tab === 'required' ? 'Required ML Dependencies' : tab === 'optional' ? 'Optional ML Packages' : 'Custom Step Library'}</span>
            {tab !== 'custom-steps' && (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${activeTab === tab ? 'bg-primary/15 text-primary' : 'bg-surface-raised text-text-secondary'}`}>
                {tab === 'required' ? requiredPackages.length : optionalPackages.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {activeTab !== 'custom-steps' && (
        <PackageInstallSection
          customPackageInput={customPackageInput}
          setCustomPackageInput={setCustomPackageInput}
          operatingPackage={operatingPackage}
          onInstall={handleInstall}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
        />
      )}

      <Modal.Body className="max-h-[55vh] flex-1 overflow-y-auto p-5">
        {activeTab === 'custom-steps' ? (
          <CustomStepLibrarySection searchQuery={searchQuery} />
        ) : (
          <PackageListSection
            packages={packages}
            isLoading={isLoading}
            operatingPackage={operatingPackage}
            searchQuery={searchQuery}
            activeTab={activeTab}
            onInstall={handleInstall}
            onUninstall={handleUninstall}
          />
        )}
      </Modal.Body>

      <Modal.Footer className="flex items-center justify-between border-t border-border px-5 py-3 text-xs text-text-tertiary">
        <span>{reqInstalled}/{requiredPackages.length} Required • {optInstalled}/{optionalPackages.length} Optional Installed</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-sm border border-border bg-surface-raised px-4 py-1.5 text-xs font-medium text-text-primary hover:bg-surface-hover"
        >
          Tutup
        </button>
      </Modal.Footer>
    </Modal.Root>
  )
}
