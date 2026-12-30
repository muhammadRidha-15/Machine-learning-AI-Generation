# DESIGN.md — MLFlow Studio Visual System

## Color System

### Light Mode Tokens
| CSS Variable | Value | Usage |
|---|---|---|
| `--color-ground` | `#FFFFFF` | Latar belakang aplikasi utama |
| `--color-surface` | `#F7F7F8` | Latar panel, card, container |
| `--color-surface-raised` | `#EFEFEF` | Card terangkat, dropdown, modal, hover container |
| `--color-border` | `#E2E2E4` | Border komponen, pemisah section |
| `--color-border-subtle` | `#EBEBED` | Garis grid, pemisah tabel subtle |
| `--color-text-primary` | `#111211` | Teks utama, heading, konten penting |
| `--color-text-secondary` | `#4A4D4B` | Deskripsi, label, instruksi |
| `--color-text-tertiary` | `#8A8D8B` | Timestamp, metadata, placeholder |
| `--color-text-inverse` | `#FFFFFF` | Teks di atas warna primary/dark background |
| `--color-primary` | `#3D7A5F` | Primary Action (Sage Green), tombol utama |
| `--color-primary-hover` | `#336650` | Hover state tombol primary |
| `--color-primary-subtle` | `#EBF5F0` | Highlight aktif, background step terpilih |
| `--color-primary-text` | `#2A5441` | Teks highlight primary di latar terang |
| `--color-accent` | `#C17D3C` | CTA sekunder (Sienna/Amber), warning highlight |
| `--color-accent-hover` | `#A36830` | Hover state aksen |
| `--color-accent-subtle` | `#FDF3E7` | Background highlight aksen |
| `--color-success` | `#2E7D52` | Status sukses, step berhasil |
| `--color-success-subtle` | `#E8F5EE` | Background badge/alert sukses |
| `--color-warning` | `#B45309` | Peringatan, perlu perhatian user |
| `--color-warning-subtle` | `#FEF3C7` | Background badge/alert warning |
| `--color-error` | `#DC2626` | Error, step gagal, destruktif |
| `--color-error-subtle` | `#FDECEA` | Background badge/alert error |
| `--color-error-bg` | `rgba(220, 38, 38, 0.08)` | Background subtle container error |
| `--color-info` | `#1D6FA3` | Informasi, status netral/proses |
| `--color-info-subtle` | `#E8F2FA` | Background badge/alert info |
| `--color-sage` | `#3D7A5F` | Sage Green base token |
| `--color-sage-bg` | `rgba(61, 122, 95, 0.08)` | Background badge/pill sage |
| `--color-sage-border` | `rgba(61, 122, 95, 0.27)` | Border badge/pill sage |
| `--color-success-bg` | `rgba(46, 125, 82, 0.08)` | Background subtle container sukses |
| `--color-warning-bg` | `rgba(193, 125, 60, 0.08)` | Background subtle container warning |
| `--color-surface-hover` | `#ECECED` | Hover state container surface |
| `--color-surface-subtle` | `#F0F0F2` | Background surface kontras rendah |

### Radius Tokens
| Token | Value | Usage |
|---|---|---|
| `--radius-xs` | `4px` | Micro badge, inline tag |
| `--radius-sm` | `6px` | Compact button, tooltip |
| `--radius-md` | `8px` | Default button, input, select control |
| `--radius-lg` | `12px` | Card, modal container |
| `--radius-full` | `9999px` | Pill badge, status indicator |

### Dark Mode Tokens
| CSS Variable | Value | Usage |
|---|---|---|
| `--color-ground` | `#111211` | Latar aplikasi utama (dengan subtle green undertone) |
| `--color-surface` | `#1A1D1B` | Latar panel, card |
| `--color-surface-raised` | `#232623` | Card terangkat, dropdown, modal |
| `--color-border` | `#2E322F` | Border komponen dark mode |
| `--color-border-subtle` | `#262A27` | Garis subtle dark mode |
| `--color-text-primary` | `#F0F2F1` | Teks utama |
| `--color-text-secondary` | `#A8ADA9` | Teks sekunder |
| `--color-text-tertiary` | `#6B706C` | Metadata, timestamp |
| `--color-text-inverse` | `#111211` | Teks di atas button terang |
| `--color-primary` | `#52A47E` | Primary Action (penyesuaian kontras dark) |
| `--color-primary-hover` | `#60B58C` | Hover state primary dark mode |
| `--color-primary-subtle` | `#1A2E25` | Background highlight primary dark mode |
| `--color-primary-text` | `#A8D4BC` | Teks highlight primary dark mode |
| `--color-accent` | `#D4944A` | CTA sekunder dark mode |
| `--color-accent-hover` | `#E0A55A` | Hover state aksen dark mode |
| `--color-accent-subtle` | `#2E2015` | Background highlight aksen dark mode |
| `--color-success` | `#4CAF82` | Status sukses |
| `--color-success-subtle` | `#1A2E22` | Background badge sukses |
| `--color-warning` | `#F59E0B` | Status peringatan |
| `--color-warning-subtle` | `#2E2408` | Background badge warning |
| `--color-error` | `#EF4444` | Status error |
| `--color-error-subtle` | `#2E1512` | Background badge error |
| `--color-error-bg` | `rgba(239, 68, 68, 0.15)` | Background subtle container error dark |
| `--color-info` | `#4BA8D4` | Status info |
| `--color-info-subtle` | `#0F2030` | Background badge info |
| `--color-sage` | `#52A47E` | Sage Green dark mode primary |
| `--color-sage-bg` | `rgba(82, 164, 126, 0.15)` | Background badge/pill sage dark |
| `--color-sage-border` | `rgba(82, 164, 126, 0.35)` | Border badge/pill sage dark |
| `--color-success-bg` | `rgba(74, 222, 128, 0.15)` | Background subtle container sukses dark |
| `--color-warning-bg` | `rgba(217, 119, 6, 0.15)` | Background subtle container warning dark |

### Palette Reference
| Name | Hex | Usage |
|---|---|---|
| Sage Green | `#3D7A5F` | Warna identitas utama: tombol approve/run, indikator progress, status aktif |
| Sienna Amber | `#C17D3C` | Warna identitas sekunder: tombol edit, warning highlight, perhatian khusus |
| Crisp White | `#FFFFFF` | Base ground light mode |
| Deep Graphite | `#111211` | Base ground dark mode |
| Forest Subtle | `#EBF5F0` | Highlighting active step/panel di light mode |

## Typography

### Typeface
Geist Sans digunakan sebagai typeface tunggal untuk seluruh antarmuka (kecuali blok kode Python).

**Install via npm/fontsource:**
```bash
npm install @fontsource-variable/geist
```
**Import & paksa di CSS:**
```css
import '@fontsource-variable/geist';

body {
  font-family: 'Geist Variable', -apple-system, BlinkMacSystemFont, sans-serif;
}
```

### Scale
| Token | Size | Line Height | Tracking | Usage |
|---|---|---|---|---|
| `display` | 40px | 1.1 | `-0.03em` | App title, empty state hero |
| `heading-1` | 28px | 1.2 | `-0.025em` | Page section heading |
| `heading-2` | 20px | 1.3 | `-0.02em` | Card heading, step title |
| `heading-3` | 16px | 1.4 | `-0.01em` | Sub-section, label group |
| `body-lg` | 16px | 1.6 | `0em` | Primary content, step description |
| `body` | 14px | 1.6 | `0em` | Default UI text |
| `body-sm` | 13px | 1.5 | `0em` | Secondary info, metadata |
| `caption` | 12px | 1.4 | `0.01em` | Timestamps, hints, captions |
| `code` | 13px | 1.6 | `0em` | Monospace — hanya untuk kode, bukan label teknis |

### Chat Markdown Typography (`.chat-md-body`)
Utilitas kelas CSS untuk formatting markdown di bubble chat (ChatMessageItem dan ObjectiveInterview):
- **Base**: font-size `13px`, line-height `1.625`, color `var(--color-text-primary)`, word-break `break-word`.
- **Headings**: `h1` (1.15rem), `h2` (1.05rem), `h3` (0.95rem), `h4` (0.875rem), margin rapat dan proporsional di dalam bubble.
- **Inline code**: badge pill monospace 12px, padding 1.5px 6px, border radius 4px (`--radius-xs`), background `var(--color-surface-raised)`, border `1px solid var(--color-border)`.
- **Fenced code block**: `<pre>` rounded-md (8px), background `var(--color-surface-raised)`, border `var(--color-border)`, overflow-x auto. Tag `<code>` di dalamnya mewarisi style transparan.
- **Lists**: `<ol>` dan `<ul>` indentasi `1.25rem`, margin-top/bottom `0.375rem`.
- **Links & Quotes**: Link bergaris bawah `var(--color-primary)`, blockquote border-left 3px solid `var(--color-primary)`.

### Rules
1. **Single Typeface**: Dilarang menggunakan font heading berbeda. Gunakan variasi weight dan tracking dari Geist Sans.
2. **Monospace Restriction**: Font monospace (`code`) HANYA digunakan di dalam editor/preview kode Python dan log eksekusi, bukan untuk UI label.
3. **No Pure Black Text**: Selalu gunakan `--color-text-primary` (`#111211`), jangan gunakan `#000000`.
4. **Hierarki Tegas**: Kombinasi weight (400 untuk body, 500 untuk label, 600 untuk heading) dan tracking negatif pada heading.

## Spacing & Layout

### Scale
Base grid: **4px**

| Token | Size | Value | Usage |
|---|---|---|---|
| `t-1` | 4px | `0.25rem` | Micro gap, icon-text gap |
| `t-2` | 8px | `0.5rem` | Padding internal button kecil, compact gap |
| `t-3` | 12px | `0.75rem` | Form control padding, list gap |
| `t-4` | 16px | `1rem` | Standard card internal padding |
| `t-5` | 20px | `1.25rem` | Panel padding, group spacing |
| `t-6` | 24px | `1.5rem` | Section margin, card separation |
| `t-7` | 32px | `2rem` | Major section gap |
| `t-8` | 40px | `2.5rem` | Hero spacing |
| `t-9` | 48px | `3rem` | Page gutter |
| `t-10` | 64px | `4rem` | Empty state layout spacing |
| `t-11` | 80px | `5rem` | Outer page container gap |
| `t-12` | 96px | `6rem` | Maximum layout spacing |

### Layout Rules
- **Sidebar Width**: 280px fixed width untuk navigation & session history.
- **Chat Panel**: 360px fixed width di sisi kanan (collapsible).
- **Main Content Area**: Fluid flex width dengan `max-width: 1200px` untuk keterbacaan optimal.
- **Breakpoints**: Desktop-first app (Tauri):
  - `compact`: `< 1024px` (Chat panel otomatis ditutup/overlay)
  - `standard`: `>= 1024px` (Side-by-side main + chat panel)

## Component Vocabulary

### Surface Hierarchy
| Level | Purpose | Light Hex | Dark Hex |
|---|---|---|---|
| **Ground** | Latar utama window | `#FFFFFF` | `#111211` |
| **Surface** | Panel & card containers | `#F7F7F8` | `#1A1D1B` |
| **Elevated** | Floating controls, modal, popover | `#EFEFEF` | `#232623` |

### Elevation
Gunakan **Border ATAU Shadow**, bukan keduanya sekaligus:
- **Default State**: 1px solid `--color-border` tanpa shadow.
- **Elevated / Floating State**: Shadow halus tanpa border kasar: `box-shadow: 0 4px 16px -2px rgba(0, 0, 0, 0.08)` (Light) / `rgba(0, 0, 0, 0.3)` (Dark).

### Border Radius
- **Card & Large Containers**: `12px` (`rounded-xl`)
- **Controls & Buttons**: `8px` (`rounded-lg`)
- **Badges & Small Tags**: `9999px` (`rounded-full` / pill)

### Interactive States
| Component | Default | Hover | Active / Focus | Disabled |
|---|---|---|---|---|
| **Primary Button** | bg `--color-primary`, text white | bg `--color-primary-hover` | ring 2px `--color-primary-subtle` | opacity 0.5, cursor not-allowed |
| **Secondary Button** | bg `--color-surface`, border `--color-border` | bg `--color-surface-raised` | border `--color-primary` | opacity 0.5, cursor not-allowed |
| **Step Card** | bg `--color-surface`, border `--color-border` | border `--color-primary` | ring 1px `--color-primary` | opacity 0.6 |
| **Input / Select** | bg `--color-ground`, border `--color-border` | border `--color-text-tertiary` | border `--color-primary`, ring 2px `--color-primary-subtle` | bg `--color-surface`, opacity 0.5 |

### Color Usage Rules
- **Sage Green (`--color-primary`)**: Digunakan untuk tombol eksekusi utama, status pipeline berhasil, step aktif, dan primary CTA.
- **Sienna (`--color-accent`)**: Digunakan untuk tombol edit script, opsi alternative AI recommendation, dan highlight penting.
- **Red / Amber / Green**: HANYA untuk status validasi/eksekusi (Error, Warning, Success), bukan sebagai hiasan background.

## Motion

### Principles
- **Authored Moments**: Hanya buat gerakan pada momen penting (step selesai, panel terbuka). Jangan gunakan stagger/scatter animation berlebihan.
- **Functional**: Motion bertujuan memberi konfirmasi visual atas aksi user.

### Timing
| Jenis Transisi | Duration | Easing | Usage |
|---|---|---|---|
| `micro` | 150ms | `ease-out` | Hover state, toggle switch |
| `standard` | 250ms | `cubic-bezier(0.16, 1, 0.3, 1)` | Panel open, modal appearance |
| `enter` | 350ms | `cubic-bezier(0.16, 1, 0.3, 1)` | Page transition, step card appear |
| `exit` | 200ms | `ease-in` | Dismiss alert, close panel |

## Dark Mode

### Strategy & Tailwind v4 Variant Locking
- **Lock Selector `.dark`**: Tailwind v4 secara default mengaktifkan variant `dark:*` berdasarkan media query OS (`@media (prefers-color-scheme)`). Untuk mencegah bentrok saat tema aplikasi dan tema OS pengguna berbeda, varian dark dikunci secara eksplisit ke selector class `.dark` di `src/App.css`:
  ```css
  @custom-variant dark (&:where(.dark, .dark *));
  ```
- **Root Element Toggle**: Class `.dark` di-toggle pada elemen root `<html>` (bukan `<body>` atau kontainer lokal).
- **Tailwind `@theme` Mapping**: Variabel CSS di `:root` dan `.dark` dipetakan ke `@theme` Tailwind sehingga seluruh utility (`bg-ground`, `bg-surface`, `text-text-primary`, `border-border`, dll.) otomatis beradaptasi.

### Dark Token Values
- Semua teks utama (`--color-text-primary`) di dark mode diuji mencapai rasio kontras `≥ 4.5:1` terhadap background (`#111211` / `#1A1D1B`).
- Teks large / heading mencapai rasio kontras `≥ 3:1`.

## Frontend Implementation Rules

### 1. Declarative Hover via Tailwind Only (Larangan Imperative JS Hover)
- **Larangan Keras**: Dilarang menggunakan handler `onMouseEnter` / `onMouseLeave` dengan manipulasi DOM imperative (`e.currentTarget.style.*`) untuk efek visual hover.
- **Wajib Deklaratif**: Gunakan selalu Tailwind CSS hover utilities (`hover:bg-surface-raised`, `hover:text-text-primary`, `hover:border-primary`, `transition-colors duration-150`).
- **Alasan**: JS event hover menyebabkan *stuck state* saat mouse bergerak cepat, re-render race condition di React, dan membebani virtual DOM.

### 2. Standarisasi Atomic UI Primitives (`src/shared/components/ui/`)
- Setiap komponen atau modal baru/refactor **wajib** menggunakan shared primitive dari `src/shared/components/ui/`:
  - `Button`: button atomik dengan varian `primary`, `secondary`, `outline`, `ghost`, `danger`.
  - `Card`: kontainer surface (`bg-surface`, border, radius baku).
  - `Badge`: pill indicator status (`success`, `warning`, `error`, `info`, `neutral`, `primary`).
  - `Input` / `Select`: form control dengan focus ring dan font scale konsisten.
  - `Modal`: compound components (`Modal.Root`, `Modal.Header`, `Modal.Body`, `Modal.Footer`) dengan portal, backdrop blur, scroll locking, dan focus trap terpusat.
- Dilarang membuat tag `<button>` mentah, custom card wrapper tanpa token, atau manual portal backdrop.

## Do / Don't

| DO | DON'T |
|---|---|
| Gunakan border 1px subtle untuk struktur visual card | Jangan gunakan box-shadow tebal bersamaan dengan border tebal |
| Gunakan Geist Sans dengan tracking negatif pada heading | Jangan gunakan font display/serif terpisah untuk heading |
| Gunakan Sage Green untuk aksi utama dan progress | Jangan gunakan warna cyan/purple neon glow ala SaaS |
| Batasi pemakaian pill/rounded-full hanya untuk badge kecil | Jangan buat tombol utama atau card berbentuk pill |
| Tampilkan feedback langsung saat step dieksekusi | Jangan gunakan animasi berlebihan pada setiap hover item |
| Gunakan warna Sienna untuk tombol edit & warning sekunder | Jangan gunakan warna merah untuk aksen non-error |
| Gunakan background `#111211` dengan green hint untuk dark mode | Jangan gunakan `#000000` murni tanpa undertone |
| Gunakan monospace HANYA untuk blok kode Python | Jangan gunakan font monospace untuk label UI atau header |
| Gunakan Tailwind hover classes (`hover:bg-surface-raised`) | Jangan gunakan `e.currentTarget.style.backgroundColor` di JS event |
| Gunakan atomic primitive `Button`, `Card`, `Modal` dari `shared/ui` | Jangan buat elemen button atau dialog backdrop manual |

## Changelog
- 2026-10-21 — Sinkronisasi token CSS aktual (`src/App.css`), penguncian `@custom-variant dark`, standarisasi declarative hover Tailwind, dan mandat atomic UI primitives.
- 2026-08-12 — Initial design system defined
