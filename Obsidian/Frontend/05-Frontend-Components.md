> Referensi visual lengkap → [[DESIGN]] (DESIGN.md)

**Ringkasan Design System:**
- **Palette**: Primary Sage Green (`#3D7A5F`), Accent Sienna (`#C17D3C`), neutral crisp ground.
- **Typography**: Geist Sans (single typeface, variasi weight dan tracking).
- **Mode**: Light mode default (`#FFFFFF`), Dark mode support (`#111211`).

---

# 🖥️ Frontend — React + TypeScript + Tauri

## Layout Aplikasi

```
┌────────────────────────────────────────────────────────────────────────────┐
│  [Logo]  MLFlow Studio       File  |  View  |  Library      [Token Usage] │
├────┬────────────────────────┬──────────────────────────┬───────────────────┤
│    │  PRIMARY SIDEBAR       │  CENTER PANEL            │  RIGHT PANEL      │
│ Act│  (Files / Preview /    │  (Objective Bar,         │  (AI Chat &       │
│ Bar│   Graphic View)        │   PlanModeSelector,      │   Actions)        │
│48px│  300px Resizable       │   Pipeline Steps)        │  Resizable        │
└────┴────────────────────────┴──────────────────────────┴───────────────────┘
```

---

## Komponen Utama

### 1. `<CSVUploader />`
```tsx
// Drag & drop atau file picker
// Setelah upload → trigger profiling otomatis
// Tampilkan loading spinner selama profiling

interface CSVUploaderProps {
  onFileReady: (filePath: string) => void
}
```

### 2. `<DatasetProfile />`
```tsx
// Tampilkan hasil profiling dalam card yang readable
// Sections: Shape, Missing Values, Column Types, Sample Data

interface DatasetProfileProps {
  profile: DatasetProfile
  onTargetSelected: (targetCol: string) => void
}
```

### 3. `<AlgorithmSelector />`
```tsx
// Mode: Auto (AI pilih) atau Manual (user pilih)
// Auto mode: tampilkan rekomendasi AI dengan alasan
// Manual mode: tree pilihan algoritma

interface AlgorithmSelectorProps {
  problemType: 'classification' | 'regression' | 'clustering'
  onSelect: (algorithm: string, mode: 'auto' | 'manual') => void
}
```

### 4. `<PipelinePanel />`
```tsx
// List semua steps yang akan / sudah dijalankan
// Tiap step punya status: pending | running | success | skipped | failed

interface Step {
  id: string
  name: string
  type: StepType
  status: StepStatus
  script?: string
  result?: StepResult
  userDecision?: 'approved' | 'skipped' | 'rejected'
}
```

### 5. `<StepCard />` — Komponen terpenting
```tsx
// Ditampilkan saat satu step sedang berjalan
// Layout:

/*
┌──────────────────────────────────────────────────┐
│ Step 2: Handle Missing Values (Numeric)          │
│ Status: ✅ Completed                             │
├──────────────────────────────────────────────────┤
│ 📝 Generated Script:           [Show/Hide]       │
│ ┌────────────────────────────────────────────┐   │
│ │ from sklearn.impute import SimpleImputer   │   │
│ │ imputer = SimpleImputer(strategy='median') │   │
│ │ df[numeric_cols] = imputer.fit_transform.. │   │
│ └────────────────────────────────────────────┘   │
├──────────────────────────────────────────────────┤
│ 📊 Result:                                       │
│ • Age: 177 missing → 0 missing                   │
│ • Fare: 0 missing (unchanged)                    │
│ [Preview DataFrame] [Show Chart]                 │
├──────────────────────────────────────────────────┤
│  [❌ Skip Step]  [✏️ Edit Script]  [✅ Lanjutkan]  │
└──────────────────────────────────────────────────┘
*/

interface StepCardProps {
  step: Step
  onApprove: (stepId: string) => void
  onSkip: (stepId: string) => void
  onEditScript: (stepId: string, newScript: string) => void
}
```

### 6. `<ChatPanel />`
```tsx
// Chat dengan AI tentang proses yang sedang berjalan
// AI punya konteks: dataset, langkah yang sudah diambil, hasil

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
  relatedStep?: string  // link ke step tertentu
}
```

### 7. `<ResultView />`
```tsx
// Tampil setelah training selesai
// Metrics, charts, confusion matrix

// Download button → generate full script
```

---

## Arsitektur Komponen

```text
src/
├── features/
│   ├── workspace/   # Shell, sidebar, navigasi, dan panel workspace
│   ├── editor/      # Editor Python dan integrasi editor
│   ├── settings/    # SettingsModal, panel provider/memory/library, hook, service, tipe
│   ├── pipeline/    # PipelinePanel, step cards, dan manipulasi langkah
│   ├── objective/  # Interview objektif dan preview spesifikasi
│   ├── chat/        # Panel chat AI
│   ├── training/    # Hasil training dan visualisasi
│   ├── upload/      # Upload dataset
│   └── ...          # Fitur UI lain, tetap dimiliki folder fitur
└── shared/
    └── components/
        ├── ui/      # Atomic primitives: Button, Card, Badge, Input, Select, Modal
        └── ...      # Widget bersama non-layout, misalnya CodeBlock dan TokenBadge
```

Layout/sidebar merupakan milik `features/workspace/`, bukan `shared/components/`. Letakkan komponen yang hanya dipakai satu fitur di fitur tersebut; `shared/` untuk consumer lintas fitur yang sudah nyata.

### UI Primitives dan perilaku DOM

- Import primitive dari `src/shared/components/ui` atau modul primitifnya; gunakan `Modal` compound untuk dialog.
- Komposisikan primitive, jangan membuat button/card/badge/input/select/modal paralel.
- Hover ditulis dengan utility Tailwind `hover:`. Jangan ubah `element.style` dari event handler untuk efek hover; style inline hanya untuk nilai runtime yang benar-benar dinamis.

### State Management (Zustand)

Pipeline store dipecah menjadi slice di `src/stores/pipeline/`. Import API publik melalui barrel `src/stores/pipeline`, bukan path store lama atau slice internal kecuali konsumsi slice memang diperlukan.

```typescript
import { usePipelineStore } from '@/stores/pipeline'
```

Ikuti selector dan tipe yang diekspor barrel; definisi store/slice aktual menjadi sumber kebenaran, bukan interface duplikat di dokumen.

---

## Tailwind Theme

```css
/* Tailwind v4 — di src/index.css */
@theme {
  --color-ground: var(--color-ground);
  --color-surface: var(--color-surface);
  --color-surface-raised: var(--color-surface-raised);
  --color-border: var(--color-border);
  --color-border-subtle: var(--color-border-subtle);

  --color-text-primary: var(--color-text-primary);
  --color-text-secondary: var(--color-text-secondary);
  --color-text-tertiary: var(--color-text-tertiary);
  --color-text-inverse: var(--color-text-inverse);

  --color-primary: var(--color-primary);
  --color-primary-hover: var(--color-primary-hover);
  --color-primary-subtle: var(--color-primary-subtle);
  --color-primary-text: var(--color-primary-text);

  --color-accent: var(--color-accent);
  --color-accent-hover: var(--color-accent-hover);
  --color-accent-subtle: var(--color-accent-subtle);

  --color-success: var(--color-success);
  --color-success-subtle: var(--color-success-subtle);
  --color-warning: var(--color-warning);
  --color-warning-subtle: var(--color-warning-subtle);
  --color-error: var(--color-error);
  --color-error-subtle: var(--color-error-subtle);
  --color-info: var(--color-info);
  --color-info-subtle: var(--color-info-subtle);
}
```

---

## Routing (Tauri Pages)

```
/              → Home (upload CSV)
/pipeline      → Pipeline aktif
/settings      → AI provider settings + memory stats
/history       → Riwayat sesi sebelumnya
```
