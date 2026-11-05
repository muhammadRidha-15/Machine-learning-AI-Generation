// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { Navbar, NavbarProps } from './Navbar'

const mockRefreshPackages = vi.fn()
const mockUsePackageManager = vi.fn()
const mockUsePipelineStore = vi.fn()

vi.mock('../library-manager/usePackageManager', () => ({
  usePackageManager: (autoFetch?: boolean) => mockUsePackageManager(autoFetch),
}))

vi.mock('../../stores/pipeline', () => ({
  usePipelineStore: () => mockUsePipelineStore(),
}))

vi.mock('../ai-memory', () => ({
  AiMemoryModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? (
      <div data-testid="ai-memory-modal">
        <div data-testid="ai-memory-backdrop" onClick={onClose} aria-hidden="true" />
        <span>AI Memory & Step Library</span>
        <button onClick={onClose} aria-label="Close Modal">
          Tutup
        </button>
      </div>
    ) : null,
}))

describe('Navbar Component (TASK-111)', () => {
  const defaultProps: NavbarProps = {
    onOpenSettings: vi.fn(),
    onOpenLibraryManager: vi.fn(),
    onNewFile: vi.fn(),
    onResetWorkspace: vi.fn(),
    onToggleLeftPanel: vi.fn(),
    onToggleRightPanel: vi.fn(),
    onResetPanels: vi.fn(),
    onToggleTokenBadge: vi.fn(),
    isLeftPanelVisible: true,
    isRightPanelVisible: true,
    isTokenBadgeVisible: true,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockUsePackageManager.mockReturnValue({
      requiredPackages: [
        { name: 'scikit-learn', status: 'installed', version: '1.4.0', is_required: true },
        { name: 'xgboost', status: 'missing', is_required: true },
      ],
      isLoading: false,
      refreshPackages: mockRefreshPackages,
    })
    mockUsePipelineStore.mockReturnValue({
      librarySteps: [
        { id: 1, name: 'Custom Scaler' },
        { id: 2, name: 'OneHot Encoder' },
      ],
    })
  })

  afterEach(() => {
    cleanup()
  })

  // Test 1: Render all menu items
  describe('Test 1: Render menu bar triggers and visual elements', () => {
    it('renders all menu triggers: File, View, Library, Memory', () => {
      render(<Navbar {...defaultProps} />)

      expect(screen.getByRole('button', { name: /^File$/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /^View$/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /^Library$/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Memory/i })).toBeInTheDocument()
    })

    it('renders memory badge count when librarySteps > 0', () => {
      render(<Navbar {...defaultProps} />)

      const memoryButton = screen.getByRole('button', { name: /Memory/i })
      expect(memoryButton).toHaveTextContent('2')
    })

    it('hides memory badge count when librarySteps is empty', () => {
      mockUsePipelineStore.mockReturnValue({ librarySteps: [] })
      render(<Navbar {...defaultProps} />)

      const memoryButton = screen.getByRole('button', { name: /Memory/i })
      expect(memoryButton).toHaveTextContent('Memory')
      expect(memoryButton.querySelector('span:nth-child(2)')).toBeNull()
    })

    it('dropdown menus are closed by default', () => {
      render(<Navbar {...defaultProps} />)

      expect(screen.queryByText('Pengaturan...')).not.toBeInTheDocument()
      expect(screen.queryByText('Panel Data')).not.toBeInTheDocument()
      expect(screen.queryByText('REQUIRED ML PACKAGES')).not.toBeInTheDocument()
      expect(screen.queryByTestId('ai-memory-modal')).not.toBeInTheDocument()
    })
  })

  // Test 2: File dropdown interactions
  describe('Test 2: File dropdown menu interactions and callbacks', () => {
    it('opens File menu and displays all options', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /^File$/i }))

      expect(screen.getByRole('button', { name: /File Baru \(New File\)/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Reset Workspace/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Pengaturan\.\.\./i })).toBeInTheDocument()
    })

    it('triggers onNewFile callback and closes dropdown', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /^File$/i }))
      fireEvent.click(screen.getByRole('button', { name: /File Baru \(New File\)/i }))

      expect(defaultProps.onNewFile).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('button', { name: /File Baru \(New File\)/i })).not.toBeInTheDocument()
    })

    it('triggers project persistence actions and closes the dropdown', () => {
      const onOpenProject = vi.fn()
      const onSaveProject = vi.fn()
      const onSaveProjectAs = vi.fn()
      render(<Navbar {...defaultProps} {...{ onOpenProject, onSaveProject, onSaveProjectAs }} />)

      fireEvent.click(screen.getByRole('button', { name: /^File$/i }))
      fireEvent.click(screen.getByRole('button', { name: /Buka Proyek/i }))
      expect(onOpenProject).toHaveBeenCalledOnce()

      fireEvent.click(screen.getByRole('button', { name: /^File$/i }))
      fireEvent.click(screen.getByRole('button', { name: /^Simpan Proyek$/i }))
      expect(onSaveProject).toHaveBeenCalledOnce()

      fireEvent.click(screen.getByRole('button', { name: /^File$/i }))
      fireEvent.click(screen.getByRole('button', { name: /Simpan Proyek Sebagai/i }))
      expect(onSaveProjectAs).toHaveBeenCalledOnce()
      expect(screen.queryByRole('button', { name: /Simpan Proyek Sebagai/i })).not.toBeInTheDocument()
    })

    it('displays Auto Save with checklist state and toggles it', () => {
      const onAutoSaveChange = vi.fn()
      const { rerender } = render(<Navbar {...defaultProps} autoSaveEnabled={true} autoSaveStatus="scheduled" onAutoSaveChange={onAutoSaveChange} />)

      fireEvent.click(screen.getByRole('button', { name: /^File$/i }))
      const autoSaveBtn = screen.getByRole('button', { name: /Simpan Otomatis/i })
      expect(autoSaveBtn).toBeInTheDocument()
      expect(autoSaveBtn.querySelector('svg.text-primary')).toBeInTheDocument()

      fireEvent.click(autoSaveBtn)
      expect(onAutoSaveChange).toHaveBeenCalledWith(false)
      expect(screen.queryByRole('button', { name: /Simpan Otomatis/i })).not.toBeInTheDocument()

      rerender(<Navbar {...defaultProps} autoSaveEnabled={false} onAutoSaveChange={onAutoSaveChange} />)
      fireEvent.click(screen.getByRole('button', { name: /^File$/i }))
      const autoSaveBtnOff = screen.getByRole('button', { name: /Simpan Otomatis/i })
      expect(autoSaveBtnOff.querySelector('svg.text-primary')).toBeNull()
    })

    it('uses disclosure semantics and restores focus to the File trigger on Escape', () => {
      render(<Navbar {...defaultProps} />)
      const trigger = screen.getByRole('button', { name: /^File$/i })
      fireEvent.click(trigger)

      expect(trigger).toHaveAttribute('aria-expanded', 'true')
      expect(trigger).toHaveAttribute('aria-controls', 'file-actions')
      expect(screen.getByRole('group', { name: /aksi file/i })).toBeInTheDocument()
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()

      const firstAction = screen.getByRole('button', { name: /File Baru/i })
      firstAction.focus()
      fireEvent.keyDown(firstAction, { key: 'Escape' })

      expect(trigger).toHaveAttribute('aria-expanded', 'false')
      expect(trigger).not.toHaveAttribute('aria-controls')
      expect(screen.queryByRole('group', { name: /aksi file/i })).not.toBeInTheDocument()
      expect(trigger).toHaveFocus()
    })

    it('triggers onResetWorkspace callback and closes dropdown', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /^File$/i }))
      fireEvent.click(screen.getByRole('button', { name: /Reset Workspace/i }))

      expect(defaultProps.onResetWorkspace).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('button', { name: /Reset Workspace/i })).not.toBeInTheDocument()
    })

    it('triggers onOpenSettings callback and closes dropdown', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /^File$/i }))
      fireEvent.click(screen.getByRole('button', { name: /Pengaturan\.\.\./i }))

      expect(defaultProps.onOpenSettings).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('button', { name: /Pengaturan\.\.\./i })).not.toBeInTheDocument()
    })

    it('toggles File dropdown closed when clicking trigger button again', () => {
      render(<Navbar {...defaultProps} />)

      const fileBtn = screen.getByRole('button', { name: /^File$/i })
      fireEvent.click(fileBtn)
      expect(screen.getByText('Pengaturan...')).toBeInTheDocument()

      fireEvent.click(fileBtn)
      expect(screen.queryByText('Pengaturan...')).not.toBeInTheDocument()
    })

    it('only renders available options when optional props are omitted', () => {
      render(<Navbar onOpenSettings={defaultProps.onOpenSettings} />)

      fireEvent.click(screen.getByRole('button', { name: /^File$/i }))

      expect(screen.queryByText(/File Baru/i)).not.toBeInTheDocument()
      expect(screen.queryByText(/Reset Workspace/i)).not.toBeInTheDocument()
      expect(screen.getByText('Pengaturan...')).toBeInTheDocument()
    })
  })

  // Test 3: View dropdown interactions
  describe('Test 3: View dropdown menu toggle status and triggers', () => {
    it('opens View menu and displays toggle options with correct checklist state', () => {
      render(
        <Navbar
          {...defaultProps}
          isLeftPanelVisible={true}
          isRightPanelVisible={false}
          isTokenBadgeVisible={true}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: /^View$/i }))

      const panelDataBtn = screen.getByRole('button', { name: /Panel Data/i })
      const panelChatBtn = screen.getByRole('button', { name: /Panel AI Chat/i })
      const tokenBadgeBtn = screen.getByRole('button', { name: /Penggunaan Token/i })
      const resetPanelsBtn = screen.getByRole('button', { name: /Reset Ukuran Panel/i })

      expect(panelDataBtn).toBeInTheDocument()
      expect(panelChatBtn).toBeInTheDocument()
      expect(tokenBadgeBtn).toBeInTheDocument()
      expect(resetPanelsBtn).toBeInTheDocument()

      // Active toggles show check icon with text-primary class
      expect(panelDataBtn.querySelector('svg.text-primary')).toBeInTheDocument()
      expect(tokenBadgeBtn.querySelector('svg.text-primary')).toBeInTheDocument()
      expect(panelChatBtn.querySelector('svg.text-primary')).toBeNull()
    })

    it('triggers onToggleLeftPanel and closes menu', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /^View$/i }))
      fireEvent.click(screen.getByRole('button', { name: /Panel Data/i }))

      expect(defaultProps.onToggleLeftPanel).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('button', { name: /Panel Data/i })).not.toBeInTheDocument()
    })

    it('triggers onToggleRightPanel and closes menu', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /^View$/i }))
      fireEvent.click(screen.getByRole('button', { name: /Panel AI Chat/i }))

      expect(defaultProps.onToggleRightPanel).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('button', { name: /Panel AI Chat/i })).not.toBeInTheDocument()
    })

    it('triggers onToggleTokenBadge and closes menu', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /^View$/i }))
      fireEvent.click(screen.getByRole('button', { name: /Penggunaan Token/i }))

      expect(defaultProps.onToggleTokenBadge).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('button', { name: /Penggunaan Token/i })).not.toBeInTheDocument()
    })

    it('triggers onResetPanels and closes menu', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /^View$/i }))
      fireEvent.click(screen.getByRole('button', { name: /Reset Ukuran Panel/i }))

      expect(defaultProps.onResetPanels).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('button', { name: /Reset Ukuran Panel/i })).not.toBeInTheDocument()
    })
  })

  // Test 4: Click outside and hover menu transitions
  describe('Test 4: Click outside and menu transition behavior', () => {
    it('closes active File menu when clicking outside', () => {
      render(
        <div>
          <div data-testid="outside-element">Outside</div>
          <Navbar {...defaultProps} />
        </div>
      )

      fireEvent.click(screen.getByRole('button', { name: /^File$/i }))
      expect(screen.getByText('Pengaturan...')).toBeInTheDocument()

      fireEvent.mouseDown(screen.getByTestId('outside-element'))
      expect(screen.queryByText('Pengaturan...')).not.toBeInTheDocument()
    })

    it('closes active View menu when clicking outside', () => {
      render(
        <div>
          <div data-testid="outside-element">Outside</div>
          <Navbar {...defaultProps} />
        </div>
      )

      fireEvent.click(screen.getByRole('button', { name: /^View$/i }))
      expect(screen.getByRole('button', { name: /Panel Data/i })).toBeInTheDocument()

      fireEvent.mouseDown(screen.getByTestId('outside-element'))
      expect(screen.queryByRole('button', { name: /Panel Data/i })).not.toBeInTheDocument()
    })

    it('closes active Library menu when clicking outside', () => {
      render(
        <div>
          <div data-testid="outside-element">Outside</div>
          <Navbar {...defaultProps} />
        </div>
      )

      fireEvent.click(screen.getByRole('button', { name: /^Library$/i }))
      expect(screen.getByText('REQUIRED ML PACKAGES')).toBeInTheDocument()

      fireEvent.mouseDown(screen.getByTestId('outside-element'))
      expect(screen.queryByText('REQUIRED ML PACKAGES')).not.toBeInTheDocument()
    })

    it('closes Memory modal when clicking backdrop outside dialog content', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /Memory/i }))
      expect(screen.getByTestId('ai-memory-modal')).toBeInTheDocument()

      fireEvent.click(screen.getByTestId('ai-memory-backdrop'))
      expect(screen.queryByTestId('ai-memory-modal')).not.toBeInTheDocument()
    })

    it('opens File and View menus on hover from closed state and switches between them', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.mouseEnter(screen.getByRole('button', { name: /^File$/i }))
      expect(screen.getByText('Pengaturan...')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Panel Data/i })).not.toBeInTheDocument()

      fireEvent.mouseEnter(screen.getByRole('button', { name: /^View$/i }))
      expect(screen.queryByText('Pengaturan...')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Panel Data/i })).toBeInTheDocument()

      fireEvent.mouseEnter(screen.getByRole('button', { name: /^File$/i }))
      expect(screen.getByText('Pengaturan...')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Panel Data/i })).not.toBeInTheDocument()
    })

    it('closes active File menu when mouse leaves menu area', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.mouseEnter(screen.getByRole('button', { name: /^File$/i }))
      expect(screen.getByText('Pengaturan...')).toBeInTheDocument()

      fireEvent.mouseLeave(screen.getByTestId('navbar-file-menu'))
      expect(screen.queryByText('Pengaturan...')).not.toBeInTheDocument()
    })

    it('closes active View menu when mouse leaves menu area', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.mouseEnter(screen.getByRole('button', { name: /^View$/i }))
      expect(screen.getByRole('button', { name: /Panel Data/i })).toBeInTheDocument()

      fireEvent.mouseLeave(screen.getByTestId('navbar-view-menu'))
      expect(screen.queryByRole('button', { name: /Panel Data/i })).not.toBeInTheDocument()
    })
  })

  // Test 5: Library and Memory dropdown interactions
  describe('Test 5: Library and Memory dropdown interactions', () => {
    it('opens Library dropdown on hover, refreshes packages, and displays packages', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.mouseEnter(screen.getByRole('button', { name: /^Library$/i }))

      expect(mockRefreshPackages).toHaveBeenCalledTimes(1)
      expect(screen.getByText('REQUIRED ML PACKAGES')).toBeInTheDocument()
      expect(screen.getByText('scikit-learn')).toBeInTheDocument()
      expect(screen.getByText('v1.4.0')).toBeInTheDocument()
      expect(screen.getByText('xgboost')).toBeInTheDocument()
      expect(screen.getByText('Missing')).toBeInTheDocument()
    })

    it('closes Library dropdown when mouse leaves menu area', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.mouseEnter(screen.getByRole('button', { name: /^Library$/i }))
      expect(screen.getByText('REQUIRED ML PACKAGES')).toBeInTheDocument()

      fireEvent.mouseLeave(screen.getByTestId('navbar-library-menu'))
      expect(screen.queryByText('REQUIRED ML PACKAGES')).not.toBeInTheDocument()
    })

    it('calls refreshPackages when clicking the refresh button in Library dropdown', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /^Library$/i }))
      mockRefreshPackages.mockClear()

      const refreshBtn = screen.getByRole('button', { name: /Refresh package status/i })
      fireEvent.click(refreshBtn)

      expect(mockRefreshPackages).toHaveBeenCalledTimes(1)
    })

    it('displays loading state when isLoading is true and packages are empty', () => {
      mockUsePackageManager.mockReturnValue({
        requiredPackages: [],
        isLoading: true,
        refreshPackages: mockRefreshPackages,
      })

      render(<Navbar {...defaultProps} />)
      fireEvent.click(screen.getByRole('button', { name: /^Library$/i }))

      expect(screen.getByText('Memeriksa package...')).toBeInTheDocument()
    })

    it('triggers onOpenLibraryManager and closes dropdown when clicking Kelola Semua Package', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /^Library$/i }))
      const manageBtn = screen.getByRole('button', { name: /Kelola Semua Package\.\.\./i })
      fireEvent.click(manageBtn)

      expect(defaultProps.onOpenLibraryManager).toHaveBeenCalledTimes(1)
      expect(screen.queryByText('REQUIRED ML PACKAGES')).not.toBeInTheDocument()
    })

    it('closes Library dropdown when clicking outside', () => {
      render(
        <div>
          <div data-testid="outside-element">Outside</div>
          <Navbar {...defaultProps} />
        </div>
      )

      fireEvent.click(screen.getByRole('button', { name: /^Library$/i }))
      expect(screen.getByText('REQUIRED ML PACKAGES')).toBeInTheDocument()

      fireEvent.mouseDown(screen.getByTestId('outside-element'))
      expect(screen.queryByText('REQUIRED ML PACKAGES')).not.toBeInTheDocument()
    })

    it('opens AiMemoryModal when clicking Memory button and closes on request', () => {
      render(<Navbar {...defaultProps} />)

      expect(screen.queryByTestId('ai-memory-modal')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Memory/i }))
      expect(screen.getByTestId('ai-memory-modal')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Close Modal/i }))
      expect(screen.queryByTestId('ai-memory-modal')).not.toBeInTheDocument()
    })

    it('closes AiMemoryModal when clicking backdrop overlay', () => {
      render(<Navbar {...defaultProps} />)

      fireEvent.click(screen.getByRole('button', { name: /Memory/i }))
      expect(screen.getByTestId('ai-memory-modal')).toBeInTheDocument()

      fireEvent.click(screen.getByTestId('ai-memory-backdrop'))
      expect(screen.queryByTestId('ai-memory-modal')).not.toBeInTheDocument()
    })
  })
})
