# User Prompt — Step A: Pipeline Structure Planning

Tentukan urutan `step_type` pipeline preprocessing berdasarkan profil dataset, katalog step tersedia, dan objective berikut:

---

## Katalog Step Tersedia (Reuse-First)

Format: `step_type | phase | deskripsi`

```text
{{step_catalog_index}}
```

WAJIB pilih `step_type` dari katalog di atas apabila semantiknya sudah tercakup. Hanya buat `step_type` baru (`snake_case`) bila benar-benar belum ada di katalog, dengan menyertakan `phase` (`pre_split` | `post_split_feature` | `post_training`) dan `catalog_description` (1 kalimat).

---

## Dataset Profile Summary

```json
{{dataset_profile_summary}}
```

---

## User Objective

{{objective}}

---

## Target Column(s)

{{target_columns}}

---

## Transformasi Label Target

{{label_transform_instruction}}

---

## Training Mode

{{training_mode}}

Algoritma single: {{algorithm}}
Kandidat multi: {{multi_model_candidates}}

Strategi di atas adalah pilihan terbaru pengguna dan mengesampingkan strategi/model yang disebut dalam narasi objective. Mode single wajib memakai algoritma single; mode multi wajib memakai kandidat multi tersebut.

---

## Instruksi

Analisis profil dataset di atas dan hasilkan JSON array berisi daftar `step_type` yang relevan dan urut. Setiap entry object HARUS memiliki field:
- `step_type` (string): Jenis step kanonik dari katalog di atas (misal: `"drop_columns"`, `"split_data"`, `"imputation"`, `"encoding"`, `"scaling"`, `"train_test_data"`, `"training"`, `"evaluation"`) atau slug `snake_case` baru bila benar-benar diperlukan
- `step_name` (string): Nama deskriptif step dalam Bahasa Indonesia
- `reason` (string): Alasan umum kenapa step ini perlu (JANGAN sebutkan kolom spesifik atau teknik detail)
- `phase` (string, WAJIB hanya jika membuat `step_type` baru di luar katalog): `"pre_split"` | `"post_split_feature"` | `"post_training"`
- `catalog_description` (string, WAJIB hanya jika membuat `step_type` baru di luar katalog): Deskripsi ringkas 1 kalimat

WAJIB sertakan jangkar: `split_data`, `train_test_data`, `training` (atau `model_comparison` jika mode multi), `evaluation`. Pastikan seluruh step `post_split_feature` (termasuk `imputation`, `encoding`, `scaling`, `outlier_removal`) ditempatkan **setelah** `split_data`.

Output HANYA JSON array, tanpa teks tambahan.
