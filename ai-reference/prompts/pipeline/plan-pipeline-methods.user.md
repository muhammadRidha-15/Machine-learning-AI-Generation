# User Prompt — Step B: Method & Column Alignment

Ambil daftar step type berikut dan tentukan teknik preprocessing spesifik, kolom terlibat, dan alasan berbasis statistik aktual dari `ColumnAdvisorResult`.

---

## Step List (dari Step A)

```json
{{step_list}}
```

---

## Column Advisor Results (Statistik Dataset)

```json
{{column_advisor_results}}
```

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

## Instruksi

Untuk setiap step di `step_list`, tentukan:
1. **`recommended_technique`**: Teknik konkret (misal: "Median Imputation untuk 'age', Mean Imputation untuk 'income'")
2. **`columns_affected`**: Array string kolom terlibat
3. **`reason`**: Justifikasi berbasis statistik, WAJIB mengutip nilai dari `ColumnAdvisorResult` (skewness, outlier_ratio, missing_ratio, cardinality)
4. **`technique_reason`**: Alasan kenapa teknik ini dipilih berdasarkan master guide

Rujuk Master Method Selection Guide yang sudah diinjeksi di system prompt.

Output HANYA JSON array tanpa teks tambahan.
