import { Component, type ReactNode } from 'react'
import { Button, Card } from '../../../shared/components/ui'
import { reportFrontendFailure } from '../services/ipcBridge'

export class DiagnosticsErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { reportFrontendFailure() }
  render() {
    if (!this.state.failed) return this.props.children
    return <div className="flex min-h-screen items-center justify-center p-6">
      <Card className="max-w-md p-6" role="alert">
        <h1 className="text-lg font-semibold text-text-primary">Komponen tidak dapat ditampilkan</h1>
        <p className="mt-2 text-sm text-text-secondary">Coba muat ulang komponen untuk melanjutkan.</p>
        <Button className="mt-4" onClick={() => this.setState({ failed: false })}>Muat Ulang Komponen</Button>
      </Card>
    </div>
  }
}
