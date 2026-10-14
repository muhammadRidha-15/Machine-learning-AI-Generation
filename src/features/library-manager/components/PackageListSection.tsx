import { LuCheck, LuX, LuDownload, LuTrash2, LuRefreshCw } from 'react-icons/lu'
import type { PackageItem } from '../library-manager.types'

export interface PackageListSectionProps {
  packages: PackageItem[]
  isLoading: boolean
  operatingPackage: string | null
  searchQuery: string
  activeTab: 'required' | 'optional'
  onInstall: (pkgName: string) => Promise<void>
  onUninstall: (pkgName: string) => Promise<void>
}

export function PackageListSection({
  packages,
  isLoading,
  operatingPackage,
  searchQuery,
  activeTab,
  onInstall,
  onUninstall,
}: PackageListSectionProps) {
  const query = searchQuery.trim().toLowerCase()
  const tabPackages = packages.filter((p) =>
    activeTab === 'required' ? p.is_required : p.is_optional
  )
  const filtered = tabPackages.filter((p) =>
    p.name.toLowerCase().includes(query)
  )

  if (isLoading && packages.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-10 text-sm text-text-tertiary">
        <LuRefreshCw size={20} className="animate-spin text-primary" />
        <span>Memeriksa paket Python...</span>
      </div>
    )
  }

  if (filtered.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-text-tertiary">
        {activeTab === 'required'
          ? 'Tidak ada paket required yang cocok dengan pencarian'
          : 'Tidak ada paket opsional ML yang cocok dengan pencarian'}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {filtered.map((pkg) => (
        <PackageRow
          key={pkg.name}
          pkg={pkg}
          isOperating={operatingPackage === pkg.name}
          onInstall={() => onInstall(pkg.name)}
          onUninstall={() => onUninstall(pkg.name)}
        />
      ))}
    </div>
  )
}

interface PackageRowProps {
  pkg: PackageItem
  isOperating: boolean
  onInstall: () => void
  onUninstall: () => void
}

export function PackageRow({
  pkg,
  isOperating,
  onInstall,
  onUninstall,
}: PackageRowProps) {
  const isInstalled = pkg.status === 'installed'

  return (
    <div className="flex items-center justify-between rounded-md border border-border bg-surface-raised p-3 transition-colors hover:border-border-subtle">
      <div className="flex items-center gap-3">
        <div
          className={`flex h-6 w-6 items-center justify-center rounded-full ${
            isInstalled ? 'bg-primary/15 text-primary' : 'bg-error/15 text-error'
          }`}
        >
          {isInstalled ? <LuCheck size={14} /> : <LuX size={14} />}
        </div>

        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-text-primary">
              {pkg.name}
            </span>
            {pkg.is_required && (
              <span className="rounded-xs bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                Required
              </span>
            )}
          </div>
          <span className="text-xs text-text-tertiary">
            {isInstalled ? `Versi ${pkg.version}` : 'Belum terinstall di environment'}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {isInstalled ? (
          <button
            type="button"
            onClick={onUninstall}
            disabled={isOperating}
            title={`Uninstall ${pkg.name}`}
            className="flex items-center gap-1 rounded-sm border border-error/30 bg-error/10 px-3 py-1 text-xs font-medium text-error transition-opacity hover:bg-error/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isOperating ? (
              <LuRefreshCw size={12} className="animate-spin" />
            ) : (
              <LuTrash2 size={12} />
            )}
            <span>Uninstall</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onInstall}
            disabled={isOperating}
            title={`Install ${pkg.name}`}
            className="flex items-center gap-1 rounded-sm bg-primary px-3 py-1 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isOperating ? (
              <LuRefreshCw size={12} className="animate-spin" />
            ) : (
              <LuDownload size={12} />
            )}
            <span>Install</span>
          </button>
        )}
      </div>
    </div>
  )
}
