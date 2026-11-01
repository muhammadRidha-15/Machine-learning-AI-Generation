// filepath: src/features/settings/components/library/LibrarySettingsSection.tsx

import {
  useState,
  useEffect,
  forwardRef,
  useImperativeHandle,
  useMemo,
  useCallback,
} from 'react'
import {
  LuPackage,
  LuRefreshCw,
  LuCheck,
  LuX,
  LuDownload,
  LuTrash2,
  LuCircleAlert,
  LuSearch,
} from 'react-icons/lu'
import { Button, Card, Badge, Input } from '../../../../shared/components/ui'
import { usePackageManager } from '../../../library-manager/usePackageManager'
import { SettingsPanelHandle } from '../../settings.types'

export interface LibrarySettingsSectionProps {
  onDirtyChange?: (isDirty: boolean) => void
}

type FilterTab = 'all' | 'required' | 'optional'

export const LibrarySettingsSection = forwardRef<
  SettingsPanelHandle,
  LibrarySettingsSectionProps
>(function LibrarySettingsSection({ onDirtyChange }: LibrarySettingsSectionProps, ref) {
  const [filterTab, setFilterTab] = useState<FilterTab>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [actionNotice, setActionNotice] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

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
  } = usePackageManager(true)

  useEffect(() => {
    onDirtyChange?.(false)
  }, [onDirtyChange])

  useImperativeHandle(
    ref,
    () => ({
      validate: async () => ({ valid: true }),
      save: async () => ({ success: true }),
    }),
    []
  )

  const showNotice = useCallback((type: 'success' | 'error', message: string) => {
    setActionNotice({ type, message })
    const timer = setTimeout(() => {
      setActionNotice((prev) => (prev?.message === message ? null : prev))
    }, 4000)
    return () => clearTimeout(timer)
  }, [])

  const handleInstall = async (pkgName: string) => {
    try {
      const res = await installPackage(pkgName)
      if (res.success) {
        showNotice('success', `Berhasil menginstall ${pkgName}`)
      } else {
        showNotice('error', res.message || `Gagal menginstall ${pkgName}`)
      }
    } catch (err: unknown) {
      showNotice(
        'error',
        err instanceof Error ? err.message : `Gagal menginstall ${pkgName}`
      )
    }
  }

  const handleUninstall = async (pkgName: string) => {
    try {
      const res = await uninstallPackage(pkgName)
      if (res.success) {
        showNotice('success', `Berhasil menghapus ${pkgName}`)
      } else {
        showNotice('error', res.message || `Gagal menghapus ${pkgName}`)
      }
    } catch (err: unknown) {
      showNotice(
        'error',
        err instanceof Error ? err.message : `Gagal menghapus ${pkgName}`
      )
    }
  }

  const reqInstalled = useMemo(
    () => requiredPackages.filter((p) => p.status === 'installed').length,
    [requiredPackages]
  )
  const optInstalled = useMemo(
    () => optionalPackages.filter((p) => p.status === 'installed').length,
    [optionalPackages]
  )

  const filteredPackages = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    let list = packages
    if (filterTab === 'required') {
      list = requiredPackages
    } else if (filterTab === 'optional') {
      list = optionalPackages
    }

    if (!query) return list

    return list.filter((p) => p.name.toLowerCase().includes(query))
  }, [packages, requiredPackages, optionalPackages, filterTab, searchQuery])

  return (
    <div className="flex flex-col gap-4 text-sm text-text-primary">
      {/* Environment & Overview Card */}
      <Card className="p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
              <LuPackage size={18} />
            </div>
            <div>
              <h3 className="font-semibold text-text-primary text-sm">
                Python Environment
              </h3>
              <p className="text-xs text-text-tertiary">
                {pythonVersion
                  ? `Python v${pythonVersion} • ${environmentPath || 'Active virtual environment'}`
                  : 'Memuat informasi environment...'}
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => refreshPackages()}
            disabled={isLoading || operatingPackage !== null}
            isLoading={isLoading}
            leftIcon={<LuRefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />}
            aria-label="Refresh packages"
          >
            Refresh
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border">
          <Badge variant={reqInstalled === requiredPackages.length && requiredPackages.length > 0 ? 'success' : 'neutral'}>
            Required: {reqInstalled}/{requiredPackages.length} Terpasang
          </Badge>
          <Badge variant="neutral">
            Opsional: {optInstalled}/{optionalPackages.length} Terpasang
          </Badge>
        </div>
      </Card>

      {/* Action Notification */}
      {actionNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center gap-2 rounded-md p-3 text-xs font-medium border ${
            actionNotice.type === 'success'
              ? 'bg-success/10 text-success border-success/20'
              : 'bg-error/10 text-error border-error/20'
          }`}
        >
          {actionNotice.type === 'success' ? <LuCheck size={14} /> : <LuCircleAlert size={14} />}
          <span>{actionNotice.message}</span>
        </div>
      )}

      {/* Global Error Banner */}
      {error && !actionNotice && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md bg-error/10 border border-error/20 p-3 text-xs text-error font-medium"
        >
          <LuCircleAlert size={14} />
          <span>{error}</span>
        </div>
      )}

      {/* Filter and Search Controls */}
      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Filter packages">
          <Button
            variant={filterTab === 'all' ? 'primary' : 'outline'}
            size="xs"
            onClick={() => setFilterTab('all')}
            role="tab"
            aria-selected={filterTab === 'all'}
          >
            Semua ({packages.length})
          </Button>
          <Button
            variant={filterTab === 'required' ? 'primary' : 'outline'}
            size="xs"
            onClick={() => setFilterTab('required')}
            role="tab"
            aria-selected={filterTab === 'required'}
          >
            Required ({requiredPackages.length})
          </Button>
          <Button
            variant={filterTab === 'optional' ? 'primary' : 'outline'}
            size="xs"
            onClick={() => setFilterTab('optional')}
            role="tab"
            aria-selected={filterTab === 'optional'}
          >
            Opsional ({optionalPackages.length})
          </Button>
        </div>

        <div className="relative w-full sm:w-64">
          <Input
            placeholder="Cari dependensi..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-8 text-xs"
            aria-label="Cari dependensi"
          />
          <LuSearch
            size={13}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-tertiary pointer-events-none"
          />
        </div>
      </div>

      {/* Package List */}
      <div className="flex flex-col gap-2 min-h-[160px]">
        {isLoading && packages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center text-text-tertiary gap-2">
            <LuRefreshCw size={20} className="animate-spin text-primary" />
            <span className="text-xs">Memeriksa paket Python terpasang...</span>
          </div>
        ) : filteredPackages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center text-text-tertiary">
            <p className="text-xs">
              {searchQuery
                ? `Tidak ada paket yang cocok dengan "${searchQuery}".`
                : 'Tidak ada paket dependensi.'}
            </p>
          </div>
        ) : (
          filteredPackages.map((pkg) => {
            const isInstalled = pkg.status === 'installed'
            const isOperating = operatingPackage === pkg.name

            return (
              <Card
                key={pkg.name}
                className="p-3 flex items-center justify-between gap-3 bg-surface hover:border-border transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                      isInstalled
                        ? 'bg-success/15 text-success'
                        : 'bg-warning/15 text-warning'
                    }`}
                  >
                    {isInstalled ? <LuCheck size={13} /> : <LuX size={13} />}
                  </div>

                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-xs text-text-primary truncate">
                        {pkg.name}
                      </span>
                      {pkg.is_required && (
                        <Badge variant="primary" size="sm">
                          Required
                        </Badge>
                      )}
                      {pkg.is_optional && (
                        <Badge variant="neutral" size="sm">
                          Opsional
                        </Badge>
                      )}
                    </div>
                    <span className="text-[11px] text-text-tertiary truncate">
                      {isInstalled
                        ? `v${pkg.version || 'installed'}`
                        : 'Belum terinstall di environment'}
                    </span>
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-2">
                  {isInstalled && !pkg.is_required ? (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => handleUninstall(pkg.name)}
                      disabled={operatingPackage !== null}
                      isLoading={isOperating}
                      leftIcon={<LuTrash2 size={12} />}
                      aria-label={`Uninstall ${pkg.name}`}
                    >
                      Uninstall
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => handleInstall(pkg.name)}
                      disabled={operatingPackage !== null}
                      isLoading={isOperating}
                      leftIcon={<LuDownload size={12} />}
                      aria-label={`Install ${pkg.name}`}
                    >
                      Install
                    </Button>
                  )}
                </div>
              </Card>
            )
          })
        )}
      </div>
    </div>
  )
})
