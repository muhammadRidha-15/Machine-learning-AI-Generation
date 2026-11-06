import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { DiagnosticsErrorBoundary, useDiagnosticsBridge } from './features/diagnostics';

function DiagnosticsRoot() {
  const ready = useDiagnosticsBridge();
  return ready ? <DiagnosticsErrorBoundary><App /></DiagnosticsErrorBoundary> : null;
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <DiagnosticsRoot />
  </React.StrictMode>,
);
