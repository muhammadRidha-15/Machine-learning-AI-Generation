// filepath: src-tauri/src/workspace/pipeline_semantics.rs
//! # Pipeline Semantics & Smart Placement Engine
//!
//! **Modul Utama Penentu Posisi Otomatis Step Card Machine Learning.**
//!
//! Modul ini bertugas menganalisis urutan langkah pipeline MLFlow Studio secara cerdas.
//! Mencegah kesalahan fatal (seperti menyisipkan langkah sebelum memuat data) dan
//! secara otomatis menentukan lokasi terbaik untuk *Custom Step* atau *Standard Step*
//! berdasarkan konteks instruksi pengguna (misal: "setelah drop_irrelevant", "print dataset").
//!
//! ### Hirarki Urutan Standar ML (Prioritas 0 s/d 11):
//! - **0: DataIngestion** -> `load_data` (Harus selalu langkah pertama)
//! - **1: DataCleaning** -> Pembersihan data, buang kolom (`drop`), imputasi `missing_values`, `outlier_handling`
//! - **2: FeatureTransformation** -> `encoding` kategorikal, pengolahan `datetime_text`
//! - **3: FeatureEngineering** -> Rekayasa fitur baru, reduksi dimensi `dimensionality_reduction` (PCA)
//! - **4: DataSplitting** -> Pemisahan label index data latih & uji (`split_data`)
//! - **5: Scaling** -> Normalisasi & standardisasi angka (`scaling`, `scaling_normalization`)
//! - **6: ClassBalancing** -> Penanganan data tidak seimbang (`class_balancing`)
//! - **7: TrainTestData** -> Ekstraksi variabel subset X & y (`train_test_data`)
//! - **8: CustomProcessing** -> Langkah kustom pengguna, inspeksi data, cetak (`print df`)
//! - **9: ModelTraining** -> Pelatihan algoritma (`model_training`)
//! - **10: ModelEvaluation** -> Evaluasi dan visualisasi hasil (`evaluation`)
//! - **11: ModelExport** -> Ekspor & Unduh Model ML (`download_model`)

use crate::models::PlannedStep;

/// Kategori prioritas langkah pipeline Machine Learning.
/// Angka lebih kecil menandakan langkah yang harus dieksekusi lebih awal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum StepCategoryRank {
    /// Rank 0: Pemuatan Dataset Utama (`load_data`)
    DataIngestion = 0,
    /// Rank 1: Pembersihan Data, Imputasi, Drop Kolom (`imputation`, `outlier_handling`)
    DataCleaning = 1,
    /// Rank 2: Transformasi Fitur & Encoding (`encoding`, `datetime_text`)
    FeatureTransformation = 2,
    /// Rank 3: Rekayasa Fitur & Reduksi Dimensi (`feature_engineering`, `dimensionality_reduction`)
    FeatureEngineering = 3,
    /// Rank 4: Data Splitting (`split_data`)
    DataSplitting = 4,
    /// Rank 5: Skaling & Normalisasi (`scaling`)
    Scaling = 5,
    /// Rank 6: Penyeimbangan Kelas (`class_balancing`)
    ClassBalancing = 6,
    /// Rank 7: TrainTestData (train_test_data)
    TrainTestData = 7,
    /// Rank 8: Eksekusi Kustom / Inspeksi Data (`custom`, `print df`)
    CustomProcessing = 8,
    /// Rank 9: Pelatihan Model ML (`model_training`)
    ModelTraining = 9,
    /// Rank 10: Evaluasi & Metrik Model (`evaluation`)
    ModelEvaluation = 10,
    /// Rank 11: Ekspor & Unduh Model ML (`download_model`)
    ModelExport = 11,
}

impl StepCategoryRank {
    /// Menentukan Rank berdasarkan kata kunci `step_type` bawaan.
    pub fn from_step_type(step_type: &str) -> Self {
        match step_type.trim().to_lowercase().as_str() {
            "load_data" | "merge_data" => Self::DataIngestion,
            "imputation" | "outlier_handling" | "missing_values" | "drop_columns" => {
                Self::DataCleaning
            }
            "encoding" | "categorical_encoding" | "datetime_text" => Self::FeatureTransformation,
            "feature_engineering" | "dimensionality_reduction" => Self::FeatureEngineering,
            "split_data" | "data_splitting" => Self::DataSplitting,
            "scaling" | "scaling_normalization" => Self::Scaling,
            "class_balancing" => Self::ClassBalancing,
            "train_test_data" | "train_test_split" => Self::TrainTestData,
            "model_training" | "training" => Self::ModelTraining,
            "evaluation" | "model_evaluation" => Self::ModelEvaluation,
            "download_model" => Self::ModelExport,
            _ => Self::CustomProcessing,
        }
    }

    /// Menentukan Rank secara cerdas dengan menganalisis instruksi & nama langkah custom.
    ///
    /// Contoh:
    /// - `step_type: "custom"`, `instruction: "hapus kolom ID yang tidak relevan"` -> Dikategorikan sebagai `DataCleaning` (Rank 1).
    /// - `step_type: "custom"`, `instruction: "buat fitur baru rasio harga"` -> Dikategorikan sebagai `FeatureEngineering` (Rank 3).
    pub fn infer_rank_from_context(
        step_type: &str,
        step_name: Option<&str>,
        instruction: Option<&str>,
    ) -> Self {
        let base_rank = Self::from_step_type(step_type);

        // Jika bukan custom step, gunakan rank bawaannya
        if base_rank != Self::CustomProcessing {
            return base_rank;
        }

        // Gabungkan teks nama dan instruksi untuk analisis kata kunci (NLP sederhana)
        let combined_text =
            format!("{} {}", step_name.unwrap_or(""), instruction.unwrap_or("")).to_lowercase();

        // 1. Deteksi Operasi Pembersihan / Drop Kolom / Imputasi (Rank 1)
        if combined_text.contains("drop")
            || combined_text.contains("buang")
            || combined_text.contains("hapus")
            || combined_text.contains("remove")
            || combined_text.contains("clean")
            || combined_text.contains("impute")
            || combined_text.contains("missing")
        {
            return Self::DataCleaning;
        }

        // 2. Deteksi Operasi Transformasi / Encoding (Rank 2)
        if combined_text.contains("encode")
            || combined_text.contains("kategori")
            || combined_text.contains("onehot")
            || combined_text.contains("label")
            || combined_text.contains("convert")
        {
            return Self::FeatureTransformation;
        }

        // 3. Deteksi Operasi Rekayasa Fitur / Dimensi (Rank 3)
        if combined_text.contains("pca")
            || combined_text.contains("fitur baru")
            || combined_text.contains("feature")
            || combined_text.contains("reduksi")
        {
            return Self::FeatureEngineering;
        }

        // 4. Deteksi Operasi Pemisahan Index Data (Rank 4)
        if combined_text.contains("split_data") || combined_text.contains("bagi dataset") {
            return Self::DataSplitting;
        }

        // 5. Deteksi Operasi Scaling / Normalisasi (Rank 5)
        if combined_text.contains("scale")
            || combined_text.contains("normalize")
            || combined_text.contains("standard")
        {
            return Self::Scaling;
        }

        // 6. Deteksi Operasi Ekstraksi Train/Test Subset (Rank 7)
        if combined_text.contains("train_test_data") || combined_text.contains("siapkan x_train") {
            return Self::TrainTestData;
        }

        // Jika hanya inspeksi/print data tanpa mengubah struktur (e.g., "print df"), tetap CustomProcessing (Rank 8)
        Self::CustomProcessing
    }
}

/// Memeriksa apakah teks instruksi pengguna menyebutkan nama/jenis langkah tertentu sebagai acuan (*anchor*).
///
/// Contoh acuan:
/// - "setelah drop_irrelevant" -> Mencari step yang mengandung "drop_irrelevant", kembalikan indeks berikutnya.
/// - "sebelum scaling" -> Mencari step yang mengandung "scaling", kembalikan indeks step tersebut.
pub fn find_anchor_position(existing_steps: &[PlannedStep], text_context: &str) -> Option<usize> {
    let lower_text = text_context.to_lowercase();

    // Pola 1: "setelah <target>" atau "after <target>"
    if let Some(after_pos) = lower_text
        .find("setelah ")
        .or_else(|| lower_text.find("after "))
    {
        let keyword_start = after_pos
            + if lower_text.contains("setelah ") {
                8
            } else {
                6
            };
        let raw_target = lower_text[keyword_start..]
            .split_whitespace()
            .next()
            .unwrap_or("");
        let clean_target =
            raw_target.trim_matches(|c: char| !c.is_alphanumeric() && c != '_' && c != '-');

        if !clean_target.is_empty() {
            for (idx, step) in existing_steps.iter().enumerate() {
                let name_lower = step.step_name.to_lowercase();
                let type_lower = step.step_type.to_lowercase();

                let matches = name_lower.contains(clean_target)
                    || type_lower.contains(clean_target)
                    || (clean_target.contains("load")
                        && (type_lower == "load_data" || name_lower.contains("import")))
                    || (clean_target.contains("merge")
                        && (type_lower == "merge_data" || name_lower.contains("gabung")));

                if matches {
                    return Some(idx + 1); // Sisipkan tepat SETELAH step target
                }
            }
        }
    }

    // Pola 2: "sebelum <target>" atau "before <target>"
    if let Some(before_pos) = lower_text
        .find("sebelum ")
        .or_else(|| lower_text.find("before "))
    {
        let keyword_start = before_pos
            + if lower_text.contains("sebelum ") {
                8
            } else {
                7
            };
        let raw_target = lower_text[keyword_start..]
            .split_whitespace()
            .next()
            .unwrap_or("");
        let clean_target =
            raw_target.trim_matches(|c: char| !c.is_alphanumeric() && c != '_' && c != '-');

        if !clean_target.is_empty() {
            for (idx, step) in existing_steps.iter().enumerate() {
                let name_lower = step.step_name.to_lowercase();
                let type_lower = step.step_type.to_lowercase();

                let matches = name_lower.contains(clean_target)
                    || type_lower.contains(clean_target)
                    || (clean_target.contains("load")
                        && (type_lower == "load_data" || name_lower.contains("import")))
                    || (clean_target.contains("merge")
                        && (type_lower == "merge_data" || name_lower.contains("gabung")));

                if matches {
                    return Some(idx); // Sisipkan tepat SEBELUM step target
                }
            }
        }
    }

    None
}

/// **Fungsi Utama Penentu Posisi Otomatis (Smart Placement Resolver)**
///
/// Menghitung indeks posisi 0-based terbaik untuk menyisipkan `new_step_type` ke dalam daftar `existing_steps`.
///
/// **Keunggulan:**
/// 1. Menjamin langkah tidak pernah mendahului pemuatan data (`load_data` / `merge_data`).
/// 2. Mendukung deteksi acuan eksplisit (misal: "setelah drop_irrelevant").
/// 3. Otomatis menyesuaikan posisi custom step berbasis kata kunci konteks (misal: `drop` dimasukkan ke fase cleaning).
#[allow(dead_code)]
pub fn resolve_optimal_step_position(existing_steps: &[PlannedStep], new_step_type: &str) -> usize {
    resolve_optimal_step_position_with_context(existing_steps, new_step_type, None, None)
}

/// Penentu posisi otomatis lengkap dengan konteks nama dan instruksi pengguna.
pub fn resolve_optimal_step_position_with_context(
    existing_steps: &[PlannedStep],
    new_step_type: &str,
    step_name: Option<&str>,
    instruction: Option<&str>,
) -> usize {
    if existing_steps.is_empty() {
        return 0;
    }

    let target_rank =
        StepCategoryRank::infer_rank_from_context(new_step_type, step_name, instruction);

    // Langkah load_data selalu di posisi 0
    if target_rank == StepCategoryRank::DataIngestion {
        return 0;
    }

    // Batas minimum wajib: harus setelah seluruh langkah DataIngestion
    let min_position = existing_steps
        .iter()
        .enumerate()
        .filter(|(_, s)| {
            let rank = StepCategoryRank::from_step_type(&s.step_type);
            rank == StepCategoryRank::DataIngestion
        })
        .map(|(idx, _)| idx + 1)
        .max()
        .unwrap_or(0);

    // Cek 1: Apakah pengguna menyebutkan acuan eksplisit dalam instruksi/nama? (misal: "setelah drop_irrelevant")
    let combined_text = format!("{} {}", step_name.unwrap_or(""), instruction.unwrap_or(""));
    if let Some(anchor_pos) = find_anchor_position(existing_steps, &combined_text) {
        if anchor_pos >= min_position {
            return if anchor_pos > existing_steps.len() {
                existing_steps.len()
            } else {
                anchor_pos
            };
        }
    }

    // Cek 2: Tentukan posisi terbaik berbasis hirarki rank ML
    let mut optimal_pos = min_position;

    for (idx, step) in existing_steps.iter().enumerate() {
        let current_rank = StepCategoryRank::from_step_type(&step.step_type);

        if current_rank <= target_rank {
            optimal_pos = idx + 1;
        } else {
            // Menemukan langkah dengan rank lebih tinggi (misal: ModelTraining saat menyisipkan Scaling).
            // Hentikan ekspansi dan sisipkan tepat sebelum langkah ber-rank tinggi tersebut.
            if optimal_pos < min_position {
                optimal_pos = min_position;
            }
            break;
        }
    }

    if optimal_pos > existing_steps.len() {
        existing_steps.len()
    } else {
        optimal_pos
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_step(step_type: &str, step_name: &str, order: i32) -> PlannedStep {
        PlannedStep {
            id: format!("step-{}", order),
            step_type: step_type.to_string(),
            step_name: step_name.to_string(),
            step_order: order,
            reason: String::new(),
            user_decision: None,
            recommended_technique: None,
            technique_reason: None,
            generated_script: None,
            parameters: None,
            memory_used: None,
        }
    }

    #[test]
    fn test_resolve_position_empty_pipeline() {
        let steps: Vec<PlannedStep> = vec![];
        assert_eq!(resolve_optimal_step_position(&steps, "encoding"), 0);
    }

    #[test]
    fn test_resolve_position_after_load_data() {
        let steps = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("encoding", "Categorical Encoding", 1),
            make_step("model_training", "Pelatihan Model", 2),
        ];

        // "imputation" rank (1) < "encoding" rank (2), disisipkan di posisi 1
        assert_eq!(resolve_optimal_step_position(&steps, "imputation"), 1);

        // "scaling" rank (5) > "encoding" rank (2) dan < "model_training" rank (9), disisipkan di posisi 2
        assert_eq!(resolve_optimal_step_position(&steps, "scaling"), 2);
    }

    #[test]
    fn test_resolve_position_split_data_and_train_test_data() {
        let steps = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("encoding", "Categorical Encoding", 1),
            make_step("scaling", "StandardScaler", 2),
            make_step("model_training", "Pelatihan Model", 3),
        ];

        // "split_data" rank (4) > "encoding" rank (2) & < "scaling" rank (5) -> disisipkan di posisi 2 (sebelum scaling)
        assert_eq!(resolve_optimal_step_position(&steps, "split_data"), 2);

        // "train_test_data" rank (7) > "scaling" rank (5) & < "model_training" rank (9) -> disisipkan di posisi 3 (setelah scaling, sebelum training)
        assert_eq!(resolve_optimal_step_position(&steps, "train_test_data"), 3);
    }

    #[test]
    fn test_never_places_before_load_data() {
        let steps = vec![
            make_step("load_data", "Import Data Utama", 0),
            make_step("model_training", "Pelatihan Model", 1),
        ];

        // Langkah apapun tidak boleh ditempatkan di indeks 0
        assert_eq!(resolve_optimal_step_position(&steps, "imputation"), 1);
        assert_eq!(resolve_optimal_step_position(&steps, "scaling"), 1);
    }

    #[test]
    fn test_context_infer_custom_drop_step() {
        let steps = vec![
            make_step("load_data", "Import Data", 0),
            make_step("encoding", "Categorical Encoding", 1),
            make_step("model_training", "Pelatihan Model", 2),
        ];

        // Custom step dengan instruksi "drop kolom ID" harus dikenali sebagai DataCleaning (Rank 1)
        // Sehinga diletakkan di posisi 1 (sebelum encoding)
        let pos = resolve_optimal_step_position_with_context(
            &steps,
            "custom",
            Some("Drop ID"),
            Some("Hapus kolom student_id yang tidak relevan"),
        );
        assert_eq!(pos, 1);
    }

    #[test]
    fn test_explicit_anchor_after_step() {
        let steps = vec![
            make_step("load_data", "Import Data", 0),
            make_step("custom", "drop_irrelevant", 1),
            make_step("encoding", "Encoding Kolom", 2),
            make_step("model_training", "Pelatihan Model", 3),
        ];

        // Instruksi "tampilkan dataframe setelah drop_irrelevant" harus menyisipkan tepat di indeks 2
        let pos = resolve_optimal_step_position_with_context(
            &steps,
            "custom",
            Some("Print Data"),
            Some("Print df setelah drop_irrelevant"),
        );
        assert_eq!(pos, 2);
    }
}
