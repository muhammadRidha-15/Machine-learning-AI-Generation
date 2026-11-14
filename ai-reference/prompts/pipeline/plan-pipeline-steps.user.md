# User Prompt — Step A: Pipeline Structure Planning

Tentukan urutan `step_type` pipeline preprocessing berdasarkan profil dataset dan objective berikut:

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

## Training Mode

{{training_mode}}

Algoritma single: {{algorithm}}
Kandidat multi: {{multi_model_candidates}}

Strategi di atas adalah pilihan terbaru pengguna dan mengesampingkan strategi/model yang disebut dalam narasi objective. Mode single wajib memakai algoritma single; mode multi wajib memakai kandidat multi tersebut.

---

## Instruksi

Analisis profil dataset di atas dan hasilkan JSON array berisi daftar `step_type` yang relevan dan urut. Setiap entry object HARUS memiliki field:
- `step_type` (string): Jenis step (misal: "imputation", "encoding", "split_data")
- `step_name` (string): Nama deskriptif step dalam Bahasa Indonesia
- `reason` (string): Alasan umum kenapa step ini perlu (JANGAN sebutkan kolom spesifik atau teknik detail)

WAJIB sertakan step: `split_data`, `train_test_data`, `training` (atau `model_comparison` jika mode multi), `evaluation`.

Output HANYA JSON array, tanpa teks tambahan.
