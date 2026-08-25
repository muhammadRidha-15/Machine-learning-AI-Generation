import { useState, useCallback, useEffect } from 'react'
import { tauriInvoke } from '../../shared/utils/tauri'
import type { PackageItem, PackageListResponse, PackageActionResponse } from './library-manager.types'

export function usePackageManager(autoFetch = false) {
  const [packages, setPackages] = useState<PackageItem[]>([])
  const [pythonVersion, setPythonVersion] = useState<string>('')
  const [environmentPath, setEnvironmentPath] = useState<string>('')
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [operatingPackage, setOperatingPackage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refreshPackages = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const res = await tauriInvoke<PackageListResponse>('cmd_list_installed_packages')
      setPackages(res.packages || [])
      setPythonVersion(res.python_version || '')
      setEnvironmentPath(res.environment_path || '')
    } catch (err: unknown) {
      const errMsg = typeof err === 'string' ? err : err instanceof Error ? err.message : 'Gagal mengambil daftar package'
      setError(errMsg)
    } finally {
      setIsLoading(false)
    }
  }, [])

  const installPackage = useCallback(
    async (packageName: string): Promise<PackageActionResponse> => {
      const trimmed = packageName.trim()
      if (!trimmed) {
        throw new Error('Nama package tidak boleh kosong')
      }
      setOperatingPackage(trimmed)
      setError(null)
      try {
        const res = await tauriInvoke<PackageActionResponse>('cmd_install_package', {
          packageName: trimmed,
        })
        if (res.success) {
          await refreshPackages()
        }
        return res
      } catch (err: unknown) {
        const errMsg = typeof err === 'string' ? err : err instanceof Error ? err.message : `Gagal menginstall ${trimmed}`
        setError(errMsg)
        throw new Error(errMsg)
      } finally {
        setOperatingPackage(null)
      }
    },
    [refreshPackages]
  )

  const uninstallPackage = useCallback(
    async (packageName: string): Promise<PackageActionResponse> => {
      const trimmed = packageName.trim()
      if (!trimmed) {
        throw new Error('Nama package tidak boleh kosong')
      }
      setOperatingPackage(trimmed)
      setError(null)
      try {
        const res = await tauriInvoke<PackageActionResponse>('cmd_uninstall_package', {
          packageName: trimmed,
        })
        if (res.success) {
          await refreshPackages()
        }
        return res
      } catch (err: unknown) {
        const errMsg = typeof err === 'string' ? err : err instanceof Error ? err.message : `Gagal meng-uninstall ${trimmed}`
        setError(errMsg)
        throw new Error(errMsg)
      } finally {
        setOperatingPackage(null)
      }
    },
    [refreshPackages]
  )

  useEffect(() => {
    if (autoFetch) {
      refreshPackages()
    }
  }, [autoFetch, refreshPackages])

  const requiredPackages = packages.filter((p) => p.is_required)
  const optionalPackages = packages.filter((p) => p.is_optional)
  const missingRequiredCount = requiredPackages.filter((p) => p.status !== 'installed').length
  const missingOptionalCount = optionalPackages.filter((p) => p.status !== 'installed').length

  return {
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
    missingRequiredCount,
    missingOptionalCount,
  }
}
