# Design Decisions — Visual & UX

## Dark mode selector lock (DEC-038)

Tailwind v4 `dark:` dikunci ke selector class `.dark` di `src/App.css` dengan `@custom-variant dark (&:where(.dark, .dark *));`. Preferensi OS tidak mengaktifkan variant secara otomatis. Keputusan tercatat di [[00-Decision-Log]].


> Referensi lengkap: [[DESIGN]]
> Jangan ubah keputusan di sini tanpa diskusi dengan user.

---

## Identitas Visual

**Thesis:** Precision instrument for curious minds.
Bukan dark SaaS, bukan corporate, bukan playful/gamified, bukan template shadcn/MUI.

## Palette

| Token | Light | Dark | Fungsi |
|-------|-------|------|--------|
| Primary | `#3D7A5F` | `#52A47E` | Tombol utama, progress, approve |
| Accent | `#C17D3C` | `#D4944A` | Edit, warning sekunder, CTA alt |
| Ground | `#FFFFFF` | `#111211` | Background utama |
| Surface | `#F7F7F8` | `#1A1D1B` | Card, panel |
| Text Primary | `#111211` | `#F0F2F1` | Teks utama |

## Typography

- **Font:** Geist Variable (`@fontsource-variable/geist`)
- **Satu typeface** untuk seluruh UI
- **Monospace hanya** untuk blok kode Python dan log eksekusi
- Scale: display 40px → caption 12px (9 level)

## Component Rules

- Card radius: `12px`
- Button radius: `8px`
- Badge/pill radius: `9999px` (hanya untuk badge kecil)
- Elevation: border ATAU shadow, tidak keduanya
- Shadow: `0 4px 16px -2px rgba(0,0,0,0.08)` (light)

## Motion

- Micro (hover/toggle): `150ms ease-out`
- Standard (panel open): `250ms cubic-bezier(0.16,1,0.3,1)`
- Enter (step appear): `350ms cubic-bezier(0.16,1,0.3,1)`
- Exit: `200ms ease-in`

## Anti-Pattern (JANGAN)

- Gradient text
- Glassmorphism sebagai dekorasi
- Border-left tebal pada card
- Hard offset shadow (neobrutalist) kecuali memang intentional
- Monospace untuk label UI
- Warna merah untuk non-error
- `#000000` murni — selalu pakai `#111211`

---

## Layout System (diputuskan 2026-08-13)

**Model: 3-Kolom Fixed Full-Screen**

```
Header 56px (sticky)
┌──────────────┬─────────────────────┬──────────────┐
│ LEFT  30%    │ CENTER  40%         │ RIGHT  30%   │
│              │                     │              │
│ CSV Upload   │ Tipe Masalah        │ AI Chat      │
│ Dataset      │ Kolom Target        │ (selalu      │
│ Profile      │ Pipeline Steps      │  terbuka)    │
│              │ (tumbuh ke bawah)   │              │
│ scroll       │ scroll              │ scroll msg   │
└──────────────┴─────────────────────┴──────────────┘
```

**Keputusan locked:**
- Chat panel TIDAK bisa ditutup — selalu visible di kanan
- Tidak ada toggle AI Chat di header
- Tipe Masalah + Kolom Target = bagian atas CENTER (bukan di LEFT)
- DatasetProfile (stats grid, missing values, sample table) = LEFT panel
- Center panel tampilkan placeholder jika belum ada CSV
- Layout: CSS Grid `30% 1fr 30%`, height `calc(100vh - 56px)`, masing-masing `overflow-y: auto`

**Alasan:** Professional desktop app feel, semua info visible sekaligus, chat kontekstual selalu accessible.
