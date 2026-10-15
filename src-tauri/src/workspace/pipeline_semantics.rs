// filepath: src-tauri/src/workspace/pipeline_semantics.rs
//! # Pipeline Semantics & Smart Placement Engine
//!
//! **Modul Utama Penentu Posisi Otomatis Step Card Machine Learning.**
//!
//! Modul ini bertugas menganalisis urutan langkah pipeline MLFlow Studio secara cerdas.
//! Mencegah kesalahan fatal (seperti menyisipkan langkah sebelum memuat data atau
//! melakukan transformasi stateful sebelum pemisahan data) dan
//! secara otomatis menentukan lokasi terbaik untuk *Custom Step* atau *Standard Step*
//! berdasarkan konteks instruksi pengguna (misal: "setelah drop_irrelevant", "print dataset").
//!
//! ### Hirarki Urutan Standar ML (Two-Zone Precedence, Prioritas 0 s/d 12):
//! - **0: DataIngestion** -> `load_data`, `merge_data` (Harus selalu langkah pertama)
//! - **1: StatelessCleaning** -> Pembersihan data stateless, drop kolom ID/konstan (`drop_columns`, `clean_text`)
//! - **2: DataSplitting** -> Pemisahan label index data latih & uji (`split_data`, `data_splitting`)
//! - **3: StatefulCleaning** -> Imputasi `missing_values`, `outlier_handling` (fit HANYA pada baris train)
//! - **4: FeatureTransformation** -> `encoding` kategorikal, pengolahan `datetime_text` (fit HANYA pada baris train)
//! - **5: FeatureEngineering** -> Rekayasa fitur baru, reduksi dimensi `dimensionality_reduction` (PCA)
//! - **6: Scaling** -> Normalisasi & standardisasi angka (`scaling`, `scaling_normalization`) (fit HANYA pada baris train)
//! - **7: ClassBalancing** -> Penanganan data tidak seimbang (`class_balancing`, SMOTE pada baris train)
//! - **8: TrainTestData** -> Ekstraksi variabel subset X & y (`train_test_data`, `train_test_split`)
//! - **9: CustomProcessing** -> Langkah kustom pengguna, inspeksi data, cetak (`custom`, `print df`)
//! - **10: ModelTraining** -> Pelatihan algoritma (`model_training`, `training`)
//! - **11: ModelEvaluation** -> Evaluasi dan visualisasi hasil (`evaluation`, `model_evaluation`, `plot_*`)
//! - **12: ModelExport** -> Ekspor & Unduh Model ML (`download_model`)

use crate::models::PlannedStep;

/// Kategori prioritas langkah pipeline Machine Learning.
/// Angka lebih kecil menandakan langkah yang harus dieksekusi lebih awal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum StepCategoryRank {
    /// Rank 0: Pemuatan Dataset Utama (`load_data`, `merge_data`)
    DataIngestion = 0,
    /// Rank 1: Pembersihan Data Stateless / Drop Kolom (`drop_columns`, `clean_text`)
    StatelessCleaning = 1,
    /// Rank 2: Data Splitting (`split_data`, `data_splitting`)
    DataSplitting = 2,
    /// Rank 3: Pembersihan Stateful / Imputasi / Outlier (`imputation`, `missing_values`, `outlier_handling`)
    StatefulCleaning = 3,
    /// Rank 4: Transformasi Fitur & Encoding (`encoding`, `categorical_encoding`, `datetime_text`)
    FeatureTransformation = 4,
    /// Rank 5: Rekayasa Fitur & Reduksi Dimensi (`feature_engineering`, `dimensionality_reduction`)
    FeatureEngineering = 5,
    /// Rank 6: Skaling & Normalisasi (`scaling`, `scaling_normalization`)
    Scaling = 6,
    /// Rank 7: Penyeimbangan Kelas (`class_balancing`)
    ClassBalancing = 7,
    /// Rank 8: TrainTestData (`train_test_data`, `train_test_split`)
    TrainTestData = 8,
    /// Rank 9: Eksekusi Kustom / Inspeksi Data (`custom`, `print df`)
    CustomProcessing = 9,
    /// Rank 10: Pelatihan Model ML (`model_training`, `training`)
    ModelTraining = 10,
    /// Rank 11: Evaluasi & Metrik Model (`evaluation`, `model_evaluation`, `plot_*`)
    ModelEvaluation = 11,
    /// Rank 12: Ekspor & Unduh Model ML (`download_model`)
    ModelExport = 12,
}

impl StepCategoryRank {
    /// Menentukan Rank berdasarkan kata kunci `step_type` bawaan.
    pub(crate) fn from_step_type(step_type: &str) -> Self {
        match step_type.trim().to_lowercase().as_str() {
            "load_data" | "merge_data" => Self::DataIngestion,
            "drop_columns" | "drop_irrelevant" | "clean_text" => Self::StatelessCleaning,
            "split_data" | "data_splitting" => Self::DataSplitting,
            "imputation" | "outlier_handling" | "missing_values" => Self::StatefulCleaning,
            "encoding" | "categorical_encoding" | "datetime_text" => Self::FeatureTransformation,
            "feature_engineering" | "dimensionality_reduction" => Self::FeatureEngineering,
            "scaling" | "scaling_normalization" => Self::Scaling,
            "class_balancing" => Self::ClassBalancing,
            "train_test_data" | "train_test_split" | "data_splitting_leakage" => Self::TrainTestData,
            "model_training" | "training" | "model_comparison" => Self::ModelTraining,
            "evaluation" | "model_evaluation" => Self::ModelEvaluation,
            s if s.starts_with("plot_") => Self::ModelEvaluation,
            "download_model" => Self::ModelExport,
            _ => Self::CustomProcessing,
        }
    }

    /// Menentukan Rank secara cerdas dengan menganalisis instruksi & nama langkah custom.
    ///
    /// Contoh:
    /// - `step_type: "custom"`, `instruction: "hapus kolom ID yang tidak relevan"` -> Dikategorikan sebagai `StatelessCleaning` (Rank 1).
    /// - `step_type: "custom"`, `instruction: "buat fitur baru rasio harga"` -> Dikategorikan sebagai `FeatureEngineering` (Rank 5).
    pub(crate) fn infer_rank_from_context(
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

        // 1. Deteksi Operasi Pembersihan Stateless / Drop Kolom (Rank 1)
        if combined_text.contains("drop")
            || combined_text.contains("buang")
            || combined_text.contains("hapus")
            || combined_text.contains("remove")
        {
            return Self::StatelessCleaning;
        }

        // 2. Deteksi Operasi Pemisahan Index Data (Rank 2)
        if combined_text.contains("split_data")
            || combined_text.contains("bagi dataset")
            || combined_text.contains("train_test_split")
        {
            return Self::DataSplitting;
        }

        // 3. Deteksi Operasi Imputasi / Outlier Stateful (Rank 3)
        if combined_text.contains("impute")
            || combined_text.contains("missing")
            || combined_text.contains("outlier")
            || combined_text.contains("isi kosong")
        {
            return Self::StatefulCleaning;
        }

        // 4. Deteksi Operasi Transformasi / Encoding (Rank 4)
        if combined_text.contains("encode")
            || combined_text.contains("kategori")
            || combined_text.contains("onehot")
            || combined_text.contains("label")
            || combined_text.contains("convert")
        {
            return Self::FeatureTransformation;
        }

        // 5. Deteksi Operasi Rekayasa Fitur / Dimensi (Rank 5)
        if combined_text.contains("pca")
            || combined_text.contains("fitur baru")
            || combined_text.contains("feature")
            || combined_text.contains("reduksi")
        {
            return Self::FeatureEngineering;
        }

        // 6. Deteksi Operasi Scaling / Normalisasi (Rank 6)
        if combined_text.contains("scale")
            || combined_text.contains("normalize")
            || combined_text.contains("standard")
        {
            return Self::Scaling;
        }

        // 7. Deteksi Operasi Ekstraksi Train/Test Subset (Rank 8)
        if combined_text.contains("train_test_data") || combined_text.contains("siapkan x_train") {
            return Self::TrainTestData;
        }

        // Jika hanya inspeksi/print data tanpa mengubah struktur (e.g., "print df"), tetap CustomProcessing (Rank 9)
        Self::CustomProcessing
    }
}

/// Memeriksa apakah teks instruksi pengguna menyebutkan nama/jenis langkah tertentu sebagai acuan (*anchor*).
///
/// Contoh acuan:
/// - "setelah drop_irrelevant" -> Mencari step yang mengandung "drop_irrelevant", kembalikan indeks berikutnya.
/// - "sebelum scaling" -> Mencari step yang mengandung "scaling", kembalikan indeks step tersebut.
pub(crate) fn find_anchor_position(existing_steps: &[PlannedStep], text_context: &str) -> Option<usize> {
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
pub(crate) fn resolve_optimal_step_position(existing_steps: &[PlannedStep], new_step_type: &str) -> usize {
    resolve_optimal_step_position_with_context(existing_steps, new_step_type, None, None)
}

/// Penentu posisi otomatis lengkap dengan konteks nama dan instruksi pengguna.
pub(crate) fn resolve_optimal_step_position_with_context(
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

/// **Pipeline Order Validator**
///
/// Memeriksa daftar langkah pipeline yang telah dirancang untuk mendeteksi potensi anomali urutan:
/// 1. Memastikan langkah pemuatan data (`load_data`) berada di indeks 0.
/// 2. Memberi peringatan jika transformasi stateful (imputasi, encoding, scaling) berada sebelum `split_data`.
/// 3. Memberi peringatan jika pelatihan model dilakukan sebelum pemisahan train/test subset.
/// 4. Memberi peringatan jika evaluasi atau plot dijalankan sebelum pelatihan model.
#[allow(dead_code)]
pub(crate) fn validate_pipeline_order(steps: &[PlannedStep]) -> Vec<String> {
    let mut warnings = Vec::new();
    if steps.is_empty() {
        return warnings;
    }

    // 1. Verifikasi step pertama adalah data ingestion
    if let Some(first) = steps.first() {
        let first_rank = StepCategoryRank::from_step_type(&first.step_type);
        if first_rank != StepCategoryRank::DataIngestion {
            warnings.push("Langkah pertama sebaiknya memuat data (load_data).".to_string());
        }
    }

    let split_pos = steps.iter().position(|s| {
        let r = StepCategoryRank::from_step_type(&s.step_type);
        r == StepCategoryRank::DataSplitting
    });

    let train_test_pos = steps.iter().position(|s| {
        let r = StepCategoryRank::from_step_type(&s.step_type);
        r == StepCategoryRank::TrainTestData
    });

    let training_pos = steps.iter().position(|s| {
        let r = StepCategoryRank::from_step_type(&s.step_type);
        r == StepCategoryRank::ModelTraining
    });

    // 2. Deteksi stateful transformations yang mendahului split_data
    if let Some(split_idx) = split_pos {
        for (idx, step) in steps.iter().enumerate() {
            if idx < split_idx {
                let rank = StepCategoryRank::from_step_type(&step.step_type);
                if rank >= StepCategoryRank::StatefulCleaning && rank <= StepCategoryRank::Scaling {
                    warnings.push(format!(
                        "Langkah '{}' berada sebelum 'split_data' — risiko data leakage jika statistik data uji ikut terhitung.",
                        step.step_name
                    ));
                }
            }
        }
    }

    // 3. Verifikasi training tidak mendahului train_test_data atau split_data
    if let Some(train_idx) = training_pos {
        if let Some(tt_idx) = train_test_pos {
            if train_idx < tt_idx {
                warnings.push("Langkah pelatihan model mendahului penyiapan subset train/test data.".to_string());
            }
        } else if let Some(split_idx) = split_pos {
            if train_idx < split_idx {
                warnings.push("Langkah pelatihan model mendahului pemisahan data train/test (split_data).".to_string());
            }
        }
    }

    // 4. Verifikasi evaluasi tidak mendahului training
    if let Some(train_idx) = training_pos {
        for (idx, step) in steps.iter().enumerate() {
            let rank = StepCategoryRank::from_step_type(&step.step_type);
            if rank == StepCategoryRank::ModelEvaluation && idx < train_idx {
                warnings.push(format!(
                    "Langkah evaluasi/visualisasi '{}' berada sebelum pelatihan model.",
                    step.step_name
                ));
            }
        }
    }

    warnings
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
            columns_affected: None,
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
            make_step("drop_columns", "Drop ID Columns", 1),
            make_step("split_data", "Split Data", 2),
            make_step("encoding", "Categorical Encoding", 3),
            make_step("model_training", "Pelatihan Model", 4),
        ];

        // "imputation" rank (3) > "split_data" rank (2) dan < "encoding" rank (4), disisipkan di posisi 3
        assert_eq!(resolve_optimal_step_position(&steps, "imputation"), 3);

        // "scaling" rank (6) > "encoding" rank (4) dan < "model_training" rank (10), disisipkan di posisi 4
        assert_eq!(resolve_optimal_step_position(&steps, "scaling"), 4);
    }

    #[test]
    fn test_resolve_position_split_data_and_train_test_data() {
        let steps = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("drop_columns", "Drop ID Columns", 1),
            make_step("imputation", "Median Imputer", 2),
            make_step("scaling", "StandardScaler", 3),
            make_step("model_training", "Pelatihan Model", 4),
        ];

        // "split_data" rank (2) > "drop_columns" rank (1) & < "imputation" rank (3) -> disisipkan di posisi 2 (sebelum imputation)
        assert_eq!(resolve_optimal_step_position(&steps, "split_data"), 2);

        // "train_test_data" rank (8) > "scaling" rank (6) & < "model_training" rank (10) -> disisipkan di posisi 4 (setelah scaling, sebelum training)
        assert_eq!(resolve_optimal_step_position(&steps, "train_test_data"), 4);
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
            make_step("split_data", "Split Data", 1),
            make_step("model_training", "Pelatihan Model", 2),
        ];

        // Custom step dengan instruksi "drop kolom ID" harus dikenali sebagai StatelessCleaning (Rank 1)
        // Sehingga diletakkan di posisi 1 (sebelum split_data)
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

    #[test]
    fn test_validate_pipeline_order_clean() {
        let steps = vec![
            make_step("load_data", "Import Dataset", 0),
            make_step("drop_columns", "Drop ID Columns", 1),
            make_step("split_data", "Split Data", 2),
            make_step("imputation", "Median Imputer", 3),
            make_step("scaling", "StandardScaler", 4),
            make_step("train_test_data", "Train Test Data", 5),
            make_step("model_training", "Pelatihan Model", 6),
            make_step("evaluation", "Evaluasi Model", 7),
        ];

        let warnings = validate_pipeline_order(&steps);
        assert!(warnings.is_empty(), "Expected no warnings for valid pipeline sequence, got: {:?}", warnings);
    }

    #[test]
    fn test_validate_pipeline_order_warnings() {
        let steps = vec![
            make_step("scaling", "StandardScaler", 0), // Not load_data & scaling before split
            make_step("split_data", "Split Data", 1),
            make_step("evaluation", "Evaluasi Model", 2), // Evaluation before training
            make_step("model_training", "Pelatihan Model", 3),
        ];

        let warnings = validate_pipeline_order(&steps);
        assert!(warnings.len() >= 2);
        assert!(warnings.iter().any(|w| w.contains("load_data")));
        assert!(warnings.iter().any(|w| w.contains("sebelum pelatihan model")));
    }
}
