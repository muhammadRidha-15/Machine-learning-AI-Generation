import type React from 'react'
import { LuSearch, LuDownload, LuRefreshCw } from 'react-icons/lu'

export interface PackageInstallSectionProps {
  customPackageInput: string
  setCustomPackageInput: (val: string) => void
  operatingPackage: string | null
  onInstall: (pkgName: string) => Promise<void>
  searchQuery: string
  setSearchQuery: (val: string) => void
}

export function PackageInstallSection({
  customPackageInput,
  setCustomPackageInput,
  operatingPackage,
  onInstall,
  searchQuery,
  setSearchQuery,
}: PackageInstallSectionProps) {
  const isOperating = operatingPackage !== null
  const isInputEmpty = !customPackageInput.trim()

  const handleSubmit = (e: React.SubmitEvent) => {
    e.preventDefault()
    if (!isInputEmpty && !isOperating) {
      onInstall(customPackageInput.trim())
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border bg-surface px-5 py-3">
      {/* Search Input */}
      <div className="relative min-w-[200px] flex-1">
        <LuSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary" size={14} />
        <input
          type="text"
          placeholder="Cari package..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full rounded-sm border border-border bg-surface-raised py-1.5 pl-8 pr-3 text-xs text-text-primary placeholder:text-text-tertiary outline-none transition-colors focus:border-primary"
        />
      </div>

      {/* Install Custom Package Form */}
      <form onSubmit={handleSubmit} className="flex min-w-[240px] flex-1 gap-2">
        <input
          type="text"
          placeholder="Install paket pip kustom (mis: xgboost)..."
          value={customPackageInput}
          onChange={(e) => setCustomPackageInput(e.target.value)}
          disabled={isOperating}
          className="flex-1 rounded-sm border border-border bg-surface-raised px-3 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary outline-none transition-colors focus:border-primary disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={isInputEmpty || isOperating}
          className="flex items-center gap-1.5 rounded-sm bg-primary px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {operatingPackage === customPackageInput.trim() ? (
            <LuRefreshCw size={13} className="animate-spin" />
          ) : (
            <LuDownload size={13} />
          )}
          <span>Install</span>
        </button>
      </form>
    </div>
  )
}
