// filepath: src/features/settings/components/library/LibrarySettingsSection.test.tsx

// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { LibrarySettingsSection } from './LibrarySettingsSection'
import { SettingsPanelHandle } from '../../settings.types'

const mockPackages = [
  {
    name: 'pandas',
    version: '2.2.0',
    status: 'installed' as const,
    is_required: true,
    is_optional: false,
    description: 'Data manipulation library',
  },
  {
    name: 'scikit-learn',
    version: undefined,
    status: 'not_installed' as const,
    is_required: true,
    is_optional: false,
    description: 'Machine learning library',
  },
  {
    name: 'xgboost',
    version: '1.7.0',
    status: 'installed' as const,
    is_required: true,
    is_optional: false,
    description: 'Gradient boosting library',
  },
  {
    name: 'shap',
    version: '0.46.0',
    status: 'installed' as const,
    is_required: false,
    is_optional: true,
    description: 'Model explanations library',
  },
]

const mockRefreshPackages = vi.fn().mockResolvedValue(undefined)
const mockInstallPackage = vi.fn().mockResolvedValue({ success: true, message: 'OK' })
const mockUninstallPackage = vi.fn().mockResolvedValue({ success: true, message: 'OK' })

let mockPackageManagerState = {
  packages: mockPackages,
  pythonVersion: '3.11.4',
  environmentPath: '/opt/venv',
  isLoading: false,
  operatingPackage: null as string | null,
  error: null as string | null,
  refreshPackages: mockRefreshPackages,
  installPackage: mockInstallPackage,
  uninstallPackage: mockUninstallPackage,
  requiredPackages: mockPackages.filter((p) => p.is_required),
  optionalPackages: mockPackages.filter((p) => p.is_optional),
  missingRequiredCount: 1,
  missingOptionalCount: 0,
}

vi.mock('../../../library-manager/usePackageManager', () => ({
  usePackageManager: () => mockPackageManagerState,
}))

describe('LibrarySettingsSection (TASK-110)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockPackageManagerState = {
      packages: mockPackages,
      pythonVersion: '3.11.4',
      environmentPath: '/opt/venv',
      isLoading: false,
      operatingPackage: null,
      error: null,
      refreshPackages: mockRefreshPackages,
      installPackage: mockInstallPackage,
      uninstallPackage: mockUninstallPackage,
      requiredPackages: mockPackages.filter((p) => p.is_required),
      optionalPackages: mockPackages.filter((p) => p.is_optional),
      missingRequiredCount: 1,
      missingOptionalCount: 0,
    }
  })

  it('renders environment info and package list', () => {
    render(<LibrarySettingsSection />)

    expect(screen.getByText(/Python v3.11.4/i)).toBeInTheDocument()
    expect(screen.getByText('pandas')).toBeInTheDocument()
    expect(screen.getByText('scikit-learn')).toBeInTheDocument()
    expect(screen.getByText('xgboost')).toBeInTheDocument()
    expect(screen.getByText('shap')).toBeInTheDocument()
  })

  it('exposes split validate and save methods via forwardRef returning success', async () => {
    const ref = createRef<SettingsPanelHandle>()
    render(<LibrarySettingsSection ref={ref} />)

    expect(ref.current).toBeDefined()
    expect(typeof ref.current?.validate).toBe('function')
    expect(typeof ref.current?.save).toBe('function')

    const valResult = await ref.current!.validate()
    expect(valResult).toEqual({ valid: true })

    const saveResult = await ref.current!.save()
    expect(saveResult).toEqual({ success: true })
  })

  it('calls onDirtyChange with false on mount', () => {
    const onDirtyChange = vi.fn()
    render(<LibrarySettingsSection onDirtyChange={onDirtyChange} />)

    expect(onDirtyChange).toHaveBeenCalledWith(false)
  })

  it('filters packages by tab', () => {
    render(<LibrarySettingsSection />)

    const requiredTab = screen.getByRole('tab', { name: /Required/i })
    fireEvent.click(requiredTab)

    expect(screen.getByText('pandas')).toBeInTheDocument()
    expect(screen.getByText('scikit-learn')).toBeInTheDocument()
    expect(screen.getByText('xgboost')).toBeInTheDocument()
    expect(screen.queryByText('shap')).not.toBeInTheDocument()

    const optionalTab = screen.getByRole('tab', { name: /Opsional/i })
    fireEvent.click(optionalTab)

    expect(screen.queryByText('pandas')).not.toBeInTheDocument()
    expect(screen.queryByText('scikit-learn')).not.toBeInTheDocument()
    expect(screen.queryByText('xgboost')).not.toBeInTheDocument()
    expect(screen.getByText('shap')).toBeInTheDocument()
  })

  it('filters packages by search query', () => {
    render(<LibrarySettingsSection />)

    const searchInput = screen.getByLabelText('Cari dependensi')
    fireEvent.change(searchInput, { target: { value: 'scikit' } })

    expect(screen.getByText('scikit-learn')).toBeInTheDocument()
    expect(screen.queryByText('pandas')).not.toBeInTheDocument()
    expect(screen.queryByText('xgboost')).not.toBeInTheDocument()
  })

  it('calls installPackage when install button clicked', async () => {
    render(<LibrarySettingsSection />)

    const installButton = screen.getByLabelText('Install scikit-learn')
    fireEvent.click(installButton)

    expect(mockInstallPackage).toHaveBeenCalledWith('scikit-learn')
    await waitFor(() => {
      expect(screen.getByText(/Berhasil menginstall scikit-learn/i)).toBeInTheDocument()
    })
  })

  it('does not offer uninstall for required packages', () => {
    render(<LibrarySettingsSection />)

    expect(screen.queryByLabelText('Uninstall pandas')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Uninstall xgboost')).not.toBeInTheDocument()
  })

  it('calls uninstallPackage when uninstall button clicked for an optional package', async () => {
    render(<LibrarySettingsSection />)

    const uninstallButton = screen.getByLabelText('Uninstall shap')
    fireEvent.click(uninstallButton)

    expect(mockUninstallPackage).toHaveBeenCalledWith('shap')
    await waitFor(() => {
      expect(screen.getByText(/Berhasil menghapus shap/i)).toBeInTheDocument()
    })
  })

  it('renders global error banner when error is present', () => {
    mockPackageManagerState.error = 'Gagal terhubung ke sidecar'
    render(<LibrarySettingsSection />)

    expect(screen.getByText('Gagal terhubung ke sidecar')).toBeInTheDocument()
  })
})
