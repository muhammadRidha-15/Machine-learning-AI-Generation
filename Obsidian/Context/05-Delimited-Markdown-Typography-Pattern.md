# Delimited Markdown & Typography Pattern — Panduan Arsitektur & Referensi Masa Depan

> **Tipe Dokumen:** Panduan Desain Arsitektur & Pola Rekayasa (Design Pattern Reference)  
> **Lokasi:** `/mnt/D/Obsidian/Project1/SkripsiML/Context/05-Delimited-Markdown-Typography-Pattern.md`  
> **Status:** 📚 Dokumen Referensi Teknis  
> **Target Penggunaan:** AI Chat (Right Panel), Objective Interview, dan Masa Depan StepCard Explanation (`StepExplanation.tsx`)  
> **Last Updated:** 2026-11-05  

---

## 1. Latar Belakang & Filosofi Arsitektur

### Dilema Tradisional Output LLM pada Aplikasi Desktop
Dalam membangun antarmuka AI berbasis grafis (GUI) seperti MLFlow Studio, terdapat konflik mendasar antara dua kebutuhan:
1. **Kebutuhan UI/State Machine:** Frontend membutuhkan data terstruktur (JSON) untuk memperbarui state, menampilkan kartu ringkasan, tombol quick reply, atau parameter langkah pipeline.
2. **Kebutuhan Kualitas Penalaran AI (LLM Intelligence):** Model LLM bekerja paling optimal ketika menghasilkan bahasa alami dalam format **Markdown murni**. Ketika LLM dipaksa membungkus seluruh jawabannya ke dalam string JSON (`{"reply": "...", "data": ...}`):
   * Sebagian besar kapasitas perhatian (*attention window*) model terkuras untuk menjaga sintaksis JSON (menghindari error kutip `\"` dan karakter khusus).
   * Model secara instingtif memperpendek kalimat dan menghindari struktur paragraf mendalam agar string JSON tidak rawan rusak (*string truncation / escape corruption*).
   * Format visual kaya (heading `###`, numbered lists, badge backtick) hilang atau rusak saat dipaksa masuk ke dalam string JSON.

### Solusi: Pola Delimited Fenced Metadata
Pola ini memisahkan secara tegas antara **konten penjelasan untuk manusia** (Markdown murni) dan **metadata untuk mesin** (JSON terisolasi di blok penutup). 

```
┌────────────────────────────────────────────────────────────────────────┐
│                        RAW OUTPUT DARI LLM                             │
│                                                                        │
│  ### 1. Analisis Karakteristik Data                                    │
│  Dataset memiliki **1.599 baris** dan `alcohol` berkorelasi tinggi...  │
│                                                                        │
│  ### 2. Formulasi Masalah & Rekomendasi                                │
│  1. **Klasifikasi Biner (Threshold >= 7)**:                            │
│     * Risiko: Imbalance data butuh evaluasi F1-Score...                │
│                                                                        │
│  ```json:spec                                                          │
│  {                                                                     │
│    "is_complete": false,                                               │
│    "suggested_quick_reply": "Setuju, gunakan Threshold 7",             │
│    "spec": null                                                        │
│  }                                                                     │
│  ```                                                                   │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
                         Regex / String Splitter
                                    │
                 ┌──────────────────┴──────────────────┐
                 ▼                                     ▼
     [Teks Markdown Murni]                  [Blok JSON Terisolasi]
     Diparsing oleh markdown-it             Diparsing oleh serde_json
     ke HTML berkelas .chat-md-body         ke struct metadata Rust
                 │                                     │
                 ▼                                     ▼
         UI Konten Visual                      UI State / Controls
     (Bubble Chat / StepCard)               (Tombol Quick Reply / Spec)
```

---

## 2. Anatomi Pola (Spesifikasi Teknis)

### 2.1 Format Delimiter yang Direkomendasikan
Gunakan tag identifier khusus pada blok kode penutup agar tidak bentrok dengan blok kode biasa yang mungkin ditulis AI untuk user:
* Untuk Interview Chat: ```` ```json:spec ````
* Untuk StepCard Explanation: ```` ```json:step_meta ````
* Untuk Tool/Action Chat: ```` ```json:action ````

### 2.2 Template Prompt Sistem (System Prompt Guidelines)
Pada file prompt (misal `ai-reference/prompts/...`), terapkan aturan berikut:
1. **Bebaskan Gaya Markdown:** Izinkan AI menggunakan heading (`###`), numbered list bertingkat (`1. 2. 3.`), teks tebal (`**istilah**`), dan inline code (backtick).
2. **Kewajiban Analisis Ilmiah:** Wajibkan model mengutip data konkret (nama kolom, metrik statistik nyata) dan menguraikan *trade-offs*.
3. **Instruksi Penutup Fenced Metadata:**
   ```markdown
   OUTPUT FORMAT INSTRUCTION:
   Write your complete, in-depth explanation in standard Markdown format first.
   At the VERY END of your response, output a fenced JSON block tagged as ```json:<tag_name> containing the structured machine metadata.
   Do not add any text after the closing ``` of the JSON block.
   ```

---

## 3. Komponen Backend (Rust IPC Parser)

Parser di backend membelah string keluaran LLM menjadi 2 variabel independen sebelum dipetakan ke struct response.

### 3.1 Fungsi Parser Universal di Rust
```rust
use regex::Regex;
use serde::de::DeserializeOwned;

pub fn parse_delimited_metadata<T: DeserializeOwned>(
    raw_output: &str,
    tag: &str,
) -> (String, Option<T>) {
    // Regex mencari blok ```<tag>\s*({.*?})\s*``` di akhir string
    let pattern = format!(r"(?s)```{}\s*(\{.*?\})\s*```\s*$", regex::escape(tag));
    
    if let Ok(re) = Regex::new(&pattern) {
        if let Some(caps) = re.captures(raw_output) {
            let json_str = caps.get(1).map_or("", |m| m.as_str());
            let markdown_content = re.replace(raw_output, "").trim().to_string();

            if let Ok(metadata) = serde_json::from_str::<T>(json_str) {
                return (markdown_content, Some(metadata));
            }
        }
    }

    // Fallback jika blok tag tidak ditemukan atau JSON rusak:
    // Kembalikan seluruh teks sebagai Markdown agar informasi pengguna tidak hilang
    (raw_output.trim().to_string(), None)
}
```

### 3.2 Strategi Fallback Berlapis (Graceful Degradation)
1. **Tier 1 (Delimited Match):** Blok ditemukan dan valid → potong teks Markdown, deserialize JSON.
2. **Tier 2 (Legacy Fallback):** Jika model lama merespons berupa objek JSON utuh tanpa fenced block → parse JSON model lama untuk backward compatibility.
3. **Tier 3 (Plain Text Fallback):** Jika model gagal menghasilkan JSON sama sekali → gunakan seluruh output sebagai teks pesan, set field metadata dengan default/kosong. Aplikasi **tidak boleh crash**.

---

## 4. Komponen Frontend (React + CSS Typography)

### 4.1 Parser AST & LRU Caching (`src/shared/utils/markdown.ts`)
Parser frontend menggunakan `markdown-it` dengan opsi ketat anti-XSS:
```ts
import MarkdownIt from 'markdown-it'

const md = new MarkdownIt({
  html: false,        // Wajib FALSE untuk keamanan XSS
  linkify: true,      // Mengonversi URL menjadi link otomatis
  breaks: true,       // Konversi enter tunggal menjadi <br>
  typographer: false,
})

// LRU Cache untuk mencegah re-parsing saat render streaming / state update
const cache = new Map<string, string>()
const CACHE_LIMIT = 512

export function renderMarkdownToHtml(text: string): string {
  if (!text) return ''
  const cached = cache.get(text)
  if (cached) return cached

  const rendered = md.render(text)
  if (cache.size >= CACHE_LIMIT) {
    const oldestKey = cache.keys().next().value
    if (oldestKey) cache.delete(oldestKey)
  }
  cache.set(text, rendered)
  return rendered
}
```

### 4.2 Styling Kelas `.chat-md-body` (`src/App.css`)
Ciri khas visual:
1. **Base Sizing Rapat:** `font-size: 13px`, `line-height: 1.625`.
2. **Badge Pill Inline Code:**
   ```css
   .chat-md-body :not(pre) > code {
     font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
     font-size: 12px;
     padding: 1.5px 6px;
     border-radius: var(--radius-xs, 4px);
     background-color: var(--color-surface-raised);
     border: 1px solid var(--color-border);
     color: var(--color-text-primary);
     white-space: nowrap;
   }
   ```
3. **Pemberitahuan Penting untuk Kontainer:**
   * **HAPUS** `whiteSpace: 'pre-wrap'` pada elemen pembungkus pesan yang telah menggunakan `.chat-md-body`. Penggunaan `pre-wrap` bersamaan dengan HTML tag paragraf dan list akan memicu baris kosong ganda yang merusak layout.

---

## 5. Blueprint Penerapan di Masa Depan untuk StepCard (`StepExplanation.tsx`)

Fitur penjelasan langkah preprocessing/machine learning di StepCard saat ini (`src/features/pipeline/components/step-card/StepExplanation.tsx`) masih menampilkan teks polos via `<p style={{ whiteSpace: 'pre-wrap' }}>`. 

Jika ingin ditingkatkan menggunakan pola ini di masa depan, ikuti blueprint berikut:

### 5.1 Format Output AI pada Step Planning / Code Generation
Perbarui prompt `run-step.system.md` atau `plan-pipeline.system.md`:

````markdown
### Alasan & Metode
Langkah **StandardScaler** diterapkan untuk menyeragamkan rentang skala fitur numerik `age` dan `fare`. Karena algoritma yang digunakan sensitif terhadap magnitudo fitur, standardisasi dengan skor Z ($z = \frac{x - \mu}{\sigma}$) mencegah fitur berangka besar mendominasi proses optimasi gradien.

### Poin Penting Rekayasa Data
1. **Anti-Leakage**: Transformasi hanya di-fit pada data latih (`X_train`) dan di-transform pada data uji (`X_test`).
2. **Karakteristik Data**: Fitur target dikecualikan dari proses scaling.

```json:step_meta
{
  "leakage_risk": "low",
  "fitted_features_count": 2,
  "requires_inverse_transform": false
}
```
````

### 5.2 Refactor Komponen `StepExplanation.tsx`

```tsx
// src/features/pipeline/components/step-card/StepExplanation.tsx
import { LuSparkles, LuChevronDown, LuChevronUp } from 'react-icons/lu'
import { renderMarkdownToHtml } from '../../../../shared/utils/markdown'

interface StepExplanationProps {
  explanationText: string | null
  visible: boolean
  onToggle: () => void
}

export function StepExplanation({
  explanationText,
  visible,
  onToggle,
}: StepExplanationProps) {
  if (!explanationText) return null

  return (
    <div style={{
      padding: '12px 20px',
      borderBottom: '1px solid var(--color-border)',
      backgroundColor: 'var(--color-surface-raised)',
    }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          cursor: 'pointer',
          marginBottom: visible ? '8px' : 0,
        }}
        onClick={onToggle}
      >
        <span style={{
          fontSize: '13px',
          fontWeight: 600,
          color: 'var(--color-primary-text)',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
        }}>
          <LuSparkles size={15} />
          Penjelasan AI & Detail Olah Data
        </span>
        <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
          {visible ? <LuChevronUp size={16} /> : <LuChevronDown size={16} />}
        </span>
      </div>

      {visible && (
        <div
          className="chat-md-body"
          style={{
            color: 'var(--color-text-secondary)',
            fontSize: '12.5px',
            lineHeight: 1.6,
          }}
          dangerouslySetInnerHTML={{ __html: renderMarkdownToHtml(explanationText) }}
        />
      )}
    </div>
  )
}
```

---

## 6. Checklist Evaluasi & Standar Kualitas

Gunakan checklist ini setiap kali menerapkan pola ini pada fitur baru di MLFlow Studio:

| Aspek | Standar Kualitas | Verifikasi |
| :--- | :--- | :--- |
| **Keamanan XSS** | Seluruh tag HTML mentah (`<script>`, `<iframe>`, `<img onerror>`) di-escape menjadi entitas HTML aman. | Tes injeksi script di unit test. |
| **Bebas Error JSON** | Karakter kutip (`"`) dan enter (`\n`) di dalam teks Markdown manusia tidak menyebabkan parsing error. | Output panjang multiline tanpa escape quote manual. |
| **Performa Caching** | Re-render komponen yang sama tidak memicu parsing AST berulang. | Cek LRU cache hit rate. |
| **Dark Mode Harmony** | Badge pill inline code menggunakan semantic token (`--color-surface-raised` dan `--color-border`), bukan warna hex kaku. | Uji toggle tema Gelap/Terang. |
| **Mobile & Overflow** | Teks panjang memecah kata (`word-break: break-word`) dan pre/code blok memiliki horizontal scroll otomatis. | Uji pada string panjang tanpa spasi. |

---

## 7. Rujukan Terkait di Codebase & Vault

- **Master Ticket:** `/mnt/D/Obsidian/Project1/SkripsiML/Tickets/TICK-930-Master-Chat-Markdown-Typography.md`
- **Tiket Backend:** `/mnt/D/Obsidian/Project1/SkripsiML/Tickets/TICK-930-4-ML-Expert-Prompt-And-Backend-Parser.md`
- **Coding Patterns:** `/mnt/D/Obsidian/Project1/SkripsiML/Context/02-Coding-Patterns.md`
- **Visual Tokens:** `/mnt/D/Obsidian/Project1/SkripsiML/DESIGN.md`
