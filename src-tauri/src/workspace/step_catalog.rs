// filepath: src/workspace/step_catalog.rs
//! # Centralized Dynamic Step Catalog (`step_catalog`)
//!
//! Single source of truth for canonical built-in step types, backward-compatibility
//! aliases, semantic phases (3 zones), 4 mandatory anchors, slug validation,
//! and frozen-benchmark catalog mode (`DEC-051`).

use std::collections::{HashMap, HashSet};
use std::fmt;

use serde::{Deserialize, Serialize};

use crate::models::{PlannedStep, ProjectSessionCatalogStep};

/// Tiga zona fase semantik pipeline (`DEC-051`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StepPhase {
    /// Transformasi stateless baris-per-baris: setelah `load_data`, sebelum `split_data`.
    PreSplit,
    /// Transformasi stateful (`fit` hanya pada `split_set == 'train'`): setelah `split_data`, sebelum `train_test_data`/`training`.
    PostSplitFeature,
    /// Evaluasi, diagnostik, dan visualisasi model: setelah `training`/`model_comparison`.
    PostTraining,
}

impl StepPhase {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::PreSplit => "pre_split",
            Self::PostSplitFeature => "post_split_feature",
            Self::PostTraining => "post_training",
        }
    }

    pub(crate) fn from_str(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "pre_split" => Some(Self::PreSplit),
            "post_split_feature" => Some(Self::PostSplitFeature),
            "post_training" => Some(Self::PostTraining),
            _ => None,
        }
    }
}

impl fmt::Display for StepPhase {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Mode operasional katalog: interaktif (normal) vs beku untuk benchmark LODO (`DEC-050`/`DEC-051`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CatalogMode {
    #[default]
    Interactive,
    FrozenBenchmark,
}

/// Asal entri katalog step.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CatalogOrigin {
    Builtin,
    Custom,
    Candidate,
    PromotedSnapshot,
}

impl CatalogOrigin {
    pub(crate) fn from_session_str(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "candidate" => Some(Self::Candidate),
            "promoted_snapshot" => Some(Self::PromotedSnapshot),
            _ => None,
        }
    }
}

/// Definisi statis satu entri built-in kanonik.
pub(crate) struct BuiltinStepDef {
    pub step_type: &'static str,
    pub display_name: &'static str,
    pub phase: StepPhase,
    pub description: &'static str,
    pub default_technique: Option<&'static str>,
    pub technique_reason: Option<&'static str>,
}

/// DTO gabungan katalog step (`builtin` + `custom_step_catalog` aktif + `session_step_catalog`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StepCatalogEntry {
    pub step_type: String,
    pub display_name: String,
    pub phase: StepPhase,
    pub description: String,
    pub default_technique: Option<String>,
    pub origin: CatalogOrigin,
    pub status: String,
    pub usage_count: i64,
}

/// Representasi baris `session_step_catalog` untuk sesi aktif.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionCatalogStep {
    pub step_type: String,
    pub display_name: String,
    pub phase: StepPhase,
    pub description: String,
    pub default_technique: Option<String>,
    pub origin: String, // "candidate" | "promoted_snapshot"
}

impl From<&SessionCatalogStep> for ProjectSessionCatalogStep {
    fn from(value: &SessionCatalogStep) -> Self {
        Self {
            step_type: value.step_type.clone(),
            display_name: value.display_name.clone(),
            phase: value.phase.as_str().to_string(),
            description: value.description.clone(),
            default_technique: value.default_technique.clone(),
            origin: value.origin.clone(),
        }
    }
}

impl SessionCatalogStep {
    pub(crate) fn from_project(item: &ProjectSessionCatalogStep) -> Option<Self> {
        let canonical = canonicalize_step_type(&item.step_type);
        if !is_valid_step_slug(&canonical) {
            return None;
        }
        let phase = StepPhase::from_str(&item.phase).unwrap_or(StepPhase::PostSplitFeature);
        let origin = match CatalogOrigin::from_session_str(&item.origin) {
            Some(CatalogOrigin::PromotedSnapshot) => "promoted_snapshot",
            _ => "candidate",
        };
        Some(Self {
            step_type: canonical,
            display_name: if item.display_name.trim().is_empty() {
                item.step_type.clone()
            } else {
                item.display_name.trim().to_string()
            },
            phase,
            description: if item.description.trim().is_empty() {
                "Langkah kustom sesi.".to_string()
            } else {
                item.description.trim().to_string()
            },
            default_technique: item
                .default_technique
                .as_deref()
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .map(str::to_string),
            origin: origin.to_string(),
        })
    }
}

/// Representasi baris `custom_step_catalog` global.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CustomCatalogStep {
    pub step_type: String,
    pub display_name: String,
    pub phase: StepPhase,
    pub description: String,
    pub default_technique: Option<String>,
    pub status: String, // "active" | "archived"
    pub usage_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

impl From<CustomCatalogStep> for StepCatalogEntry {
    fn from(value: CustomCatalogStep) -> Self {
        Self {
            step_type: value.step_type,
            display_name: value.display_name,
            phase: value.phase,
            description: value.description,
            default_technique: value.default_technique,
            origin: CatalogOrigin::Custom,
            status: value.status,
            usage_count: value.usage_count,
        }
    }
}

impl From<SessionCatalogStep> for StepCatalogEntry {
    fn from(value: SessionCatalogStep) -> Self {
        let origin = CatalogOrigin::from_session_str(&value.origin)
            .unwrap_or(CatalogOrigin::Candidate);
        Self {
            step_type: value.step_type,
            display_name: value.display_name,
            phase: value.phase,
            description: value.description,
            default_technique: value.default_technique,
            origin,
            status: "session".to_string(),
            usage_count: 1,
        }
    }
}

/// Daftar kanonik step built-in (satu sumber kebenaran).
pub(crate) const BUILTIN_STEPS: &[BuiltinStepDef] = &[
    BuiltinStepDef {
        step_type: "load_data",
        display_name: "Import & Load Data",
        phase: StepPhase::PreSplit,
        description: "Memuat file CSV utama ke DataFrame `df` (jangkar awal indeks 0).",
        default_technique: Some("pd.read_csv"),
        technique_reason: Some("Membaca file CSV awal ke DataFrame primary `df`."),
    },
    BuiltinStepDef {
        step_type: "drop_columns",
        display_name: "Buang Kolom ID & Irrelevant",
        phase: StepPhase::PreSplit,
        description: "Menghapus kolom ID, konstan, duplikat, atau leakage sebelum split.",
        default_technique: Some("drop ID columns"),
        technique_reason: Some("Menghapus kolom ID, konstan, duplikat, atau leakage membuat fitur lebih bersih."),
    },
    BuiltinStepDef {
        step_type: "text_cleaning",
        display_name: "Pembersihan Teks Bebas",
        phase: StepPhase::PreSplit,
        description: "Membersihkan teks bebas stateless: lowercase, HTML/URL/mention/hashtag, emoji, whitespace, duplikat; target tidak diubah.",
        default_technique: Some("text normalization & cleaning"),
        technique_reason: Some("Normalisasi teks stateless sebelum split membuat fitur teks konsisten tanpa menyentuh target."),
    },
    BuiltinStepDef {
        step_type: "split_data",
        display_name: "Pemisahan Label Index Data Latih & Uji (Split Data)",
        phase: StepPhase::PreSplit,
        description: "Menandai indeks data latih/uji (80/20) pada `df['split_set']` sebelum transformasi stateful.",
        default_technique: Some("train/test split index (80/20)"),
        technique_reason: Some("Menandai masker train/test di DataFrame sebelum transformasi untuk cegah data leakage."),
    },
    BuiltinStepDef {
        step_type: "imputation",
        display_name: "Imputasi Missing Values",
        phase: StepPhase::PostSplitFeature,
        description: "Mengisi nilai kosong menggunakan statistik yang di-fit hanya pada data latih.",
        default_technique: Some("median imputation"),
        technique_reason: Some("Median stabil untuk data numerik dan tidak terlalu terpengaruh outlier."),
    },
    BuiltinStepDef {
        step_type: "encoding",
        display_name: "Encoding Kategorikal",
        phase: StepPhase::PostSplitFeature,
        description: "Mengonversi fitur kategorikal menjadi representasi numerik (fit hanya pada train).",
        default_technique: Some("one-hot encoding"),
        technique_reason: Some("One-hot encoding menjaga kategori tanpa membuat urutan palsu."),
    },
    BuiltinStepDef {
        step_type: "outlier_removal",
        display_name: "Penanganan Outlier",
        phase: StepPhase::PostSplitFeature,
        description: "Mendeteksi dan menangani nilai ekstrem berdasarkan batas pada data latih.",
        default_technique: Some("IQR method"),
        technique_reason: Some("IQR method sederhana dan efektif untuk mendeteksi nilai ekstrem."),
    },
    BuiltinStepDef {
        step_type: "feature_engineering",
        display_name: "Rekayasa Fitur (Feature Engineering)",
        phase: StepPhase::PostSplitFeature,
        description: "Membuat fitur baru informatif dari kolom yang tersedia tanpa bocor ke target.",
        default_technique: Some("datetime features"),
        technique_reason: Some("Feature engineering membuat sinyal baru dari kolom yang sudah ada tanpa mengubah target."),
    },
    BuiltinStepDef {
        step_type: "text_vectorization",
        display_name: "Vektorisasi Teks (TF-IDF)",
        phase: StepPhase::PostSplitFeature,
        description: "Mengubah kolom teks menjadi fitur numerik TF-IDF/CountVectorizer, fit hanya pada `split_set == 'train'`, `max_features` default 2000 (maks 5000).",
        default_technique: Some("TF-IDF vectorization"),
        technique_reason: Some("TF-IDF menangkap kata informatif dengan vocabulary dari data latih saja; max_features membatasi dimensi fitur."),
    },
    BuiltinStepDef {
        step_type: "feature_selection",
        display_name: "Seleksi Fitur (Feature Selection)",
        phase: StepPhase::PostSplitFeature,
        description: "Memilih subset fitur paling informatif menggunakan data latih.",
        default_technique: Some("SelectKBest"),
        technique_reason: Some("SelectKBest membantu memilih fitur paling informatif untuk model."),
    },
    BuiltinStepDef {
        step_type: "dimensionality_reduction",
        display_name: "Reduksi Dimensi",
        phase: StepPhase::PostSplitFeature,
        description: "Mereduksi dimensi fitur numerik (mis. PCA) yang di-fit hanya pada data latih.",
        default_technique: Some("PCA"),
        technique_reason: Some("PCA membantu mengurangi fitur numerik berdimensi tinggi setelah scaling."),
    },
    BuiltinStepDef {
        step_type: "scaling",
        display_name: "Feature Scaling",
        phase: StepPhase::PostSplitFeature,
        description: "Menormalkan atau menstandardisasi skala fitur numerik (fit hanya pada data latih).",
        default_technique: Some("RobustScaler"),
        technique_reason: Some("RobustScaler lebih aman jika dataset mengandung outlier."),
    },
    BuiltinStepDef {
        step_type: "class_balancing",
        display_name: "Penyeimbangan Kelas Target",
        phase: StepPhase::PostSplitFeature,
        description: "Menangani ketidakseimbangan kelas target hanya pada data latih.",
        default_technique: Some("class_weight balanced"),
        technique_reason: Some("Class weight balanced aman sebagai langkah awal untuk target klasifikasi tidak seimbang."),
    },
    BuiltinStepDef {
        step_type: "train_test_data",
        display_name: "Ekstraksi Subset Fitur X & Target Y (Train Test Data)",
        phase: StepPhase::PostSplitFeature,
        description: "Mengekstrak X_train, X_test, y_train, y_test dari `df` berbasis `split_set`.",
        default_technique: Some("subset extraction"),
        technique_reason: Some("Split dan train-only fitting mencegah data leakage saat evaluasi model."),
    },
    BuiltinStepDef {
        step_type: "training",
        display_name: "Pelatihan Model Machine Learning",
        phase: StepPhase::PostTraining,
        description: "Melatih model klasifikasi tunggal terpilih pada subset data latih.",
        default_technique: Some("scikit-learn fit"),
        technique_reason: Some("Melatih model machine learning pada dataset fitur yang telah dipreproses."),
    },
    BuiltinStepDef {
        step_type: "model_comparison",
        display_name: "Perbandingan Model (Multi-Model)",
        phase: StepPhase::PostTraining,
        description: "Membandingkan kandidat model klasifikasi dengan 5-Fold Cross Validation.",
        default_technique: Some("5-Fold Cross Validation"),
        technique_reason: Some("Evaluasi empiris kandidat model pada data train."),
    },
    BuiltinStepDef {
        step_type: "evaluation",
        display_name: "Evaluasi Metrik & Visualisasi Performa Model",
        phase: StepPhase::PostTraining,
        description: "Menghitung metrik kuantitatif performa model pada data uji.",
        default_technique: Some("evaluation metrics & plots"),
        technique_reason: Some("Menghitung metrik kuantitatif dan membuat visualisasi plot evaluasi performa model."),
    },
    BuiltinStepDef {
        step_type: "plot_confusion_matrix",
        display_name: "Visualisasi Matriks Konfusi (Confusion Matrix)",
        phase: StepPhase::PostTraining,
        description: "Menampilkan matriks konfusi klasifikasi pada data uji.",
        default_technique: Some("confusion matrix heatmap"),
        technique_reason: Some("Heatmap matriks konfusi menunjukkan distribusi prediksi benar dan salah secara intuitif."),
    },
    BuiltinStepDef {
        step_type: "plot_roc_curve",
        display_name: "Visualisasi Kurva ROC (Receiver Operating Characteristic)",
        phase: StepPhase::PostTraining,
        description: "Menampilkan kurva ROC AUC untuk performa klasifikasi.",
        default_technique: Some("ROC AUC curve plot"),
        technique_reason: Some("ROC curve mengukur kemampuan model membedakan kelas positif dan negatif secara visual."),
    },
    BuiltinStepDef {
        step_type: "plot_feature_importance",
        display_name: "Visualisasi Feature Importance",
        phase: StepPhase::PostTraining,
        description: "Menampilkan kontribusi relatif setiap fitur terhadap model.",
        default_technique: Some("feature importance bar chart"),
        technique_reason: Some("Bar chart feature importance membantu interpretasi model dan seleksi fitur lebih lanjut."),
    },
];

/// Memetakan alias lama (kompatibilitas mundur `.mlflow` & template) ke satu slug kanonik.
pub(crate) fn canonicalize_step_type(raw: &str) -> String {
    let normalized = raw.trim().to_ascii_lowercase();
    match normalized.as_str() {
        "missing_values" | "missing_numeric" | "missing_categorical" => "imputation".to_string(),
        "drop_irrelevant" => "drop_columns".to_string(),
        "categorical_encoding" => "encoding".to_string(),
        "scaling_normalization" => "scaling".to_string(),
        "outlier" | "outlier_handling" => "outlier_removal".to_string(),
        "data_splitting" => "split_data".to_string(),
        "train_test_split" | "data_splitting_leakage" => "train_test_data".to_string(),
        "model_training" => "training".to_string(),
        "model_evaluation" => "evaluation".to_string(),
        "clean_text" => "text_cleaning".to_string(),
        _ => normalized,
    }
}

/// Daftar kunci pencarian template: slug kanonik + seluruh alias lamanya.
///
/// Dipakai `pipeline_templates`/`experience_evaluations` lookup agar baris lama yang masih
/// memakai alias (`missing_values`, `model_training`, ...) tetap ditemukan tanpa perlu
/// `UPDATE` baris yang dilindungi trigger immutable di DB desktop.
pub(crate) fn step_type_lookup_keys(step_type: &str) -> Vec<String> {
    let canonical = canonicalize_step_type(step_type);
    let mut keys = vec![canonical.clone()];
    let mut push = |alias: &str| {
        if !keys.iter().any(|k| k == alias) {
            keys.push(alias.to_string());
        }
    };
    for (alias, target) in [
        ("missing_values", "imputation"),
        ("missing_numeric", "imputation"),
        ("missing_categorical", "imputation"),
        ("drop_irrelevant", "drop_columns"),
        ("categorical_encoding", "encoding"),
        ("scaling_normalization", "scaling"),
        ("outlier", "outlier_removal"),
        ("outlier_handling", "outlier_removal"),
        ("data_splitting", "split_data"),
        ("train_test_split", "train_test_data"),
        ("data_splitting_leakage", "train_test_data"),
        ("model_training", "training"),
        ("model_evaluation", "evaluation"),
        ("clean_text", "text_cleaning"),
    ] {
        if target == canonical {
            push(alias);
        }
    }
    keys
}

/// Validasi format slug `snake_case`: `^[a-z][a-z0-9_]{1,48}$`.
pub(crate) fn is_valid_step_slug(slug: &str) -> bool {
    let bytes = slug.as_bytes();
    if bytes.len() < 2 || bytes.len() > 49 {
        return false;
    }
    if !bytes[0].is_ascii_lowercase() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'_')
}

/// Cari definisi built-in kanonik (menerima slug kanonik maupun alias lama).
pub(crate) fn lookup_builtin(step_type: &str) -> Option<&'static BuiltinStepDef> {
    let canonical = canonicalize_step_type(step_type);
    BUILTIN_STEPS
        .iter()
        .find(|def| def.step_type == canonical.as_str())
}

/// Cek apakah string input adalah built-in kanonik atau alias kompatibilitas mundur.
pub(crate) fn is_builtin_or_alias(raw: &str) -> bool {
    let normalized = raw.trim().to_ascii_lowercase();
    let canonical = canonicalize_step_type(&normalized);
    canonical != normalized
        || BUILTIN_STEPS
            .iter()
            .any(|def| def.step_type == canonical.as_str())
}

/// Daftar seluruh entri built-in dalam format DTO seragam.
pub(crate) fn builtin_catalog_entries() -> Vec<StepCatalogEntry> {
    BUILTIN_STEPS
        .iter()
        .map(|def| StepCatalogEntry {
            step_type: def.step_type.to_string(),
            display_name: def.display_name.to_string(),
            phase: def.phase,
            description: def.description.to_string(),
            default_technique: def.default_technique.map(str::to_string),
            origin: CatalogOrigin::Builtin,
            status: "active".to_string(),
            usage_count: 0,
        })
        .collect()
}

/// Menentukan fase semantik sebuah `step_type` secara deterministik.
///
/// Jika step tidak dikenal dan `declared_phase` kosong/tidak valid, fallback aman
/// adalah `StepPhase::PostSplitFeature` agar transformasi tak dikenal tidak pernah
/// diam-diam ditempatkan sebelum `split_data`.
pub(crate) fn resolve_phase(
    step_type: &str,
    declared_phase: Option<&str>,
    extra_entries: &[StepCatalogEntry],
) -> StepPhase {
    let canonical = canonicalize_step_type(step_type);
    if let Some(def) = BUILTIN_STEPS.iter().find(|d| d.step_type == canonical) {
        return def.phase;
    }
    if canonical.starts_with("plot_") {
        return StepPhase::PostTraining;
    }
    if let Some(entry) = extra_entries.iter().find(|e| e.step_type == canonical) {
        return entry.phase;
    }
    declared_phase
        .and_then(StepPhase::from_str)
        .unwrap_or(StepPhase::PostSplitFeature)
}

/// Memformat indeks katalog ringkas (`1 baris per entri`) untuk placeholder `{{step_catalog_index}}`.
///
/// Pada `CatalogMode::FrozenBenchmark`, hanya entri `builtin` yang diikutkan agar
/// eksperimen LODO tetap terkendali dan *reproducible*.
pub(crate) fn format_catalog_index(entries: &[StepCatalogEntry], mode: CatalogMode) -> String {
    let mut seen = HashSet::new();
    let mut lines = Vec::new();
    for entry in entries {
        if entry.status == "archived" {
            continue;
        }
        if mode == CatalogMode::FrozenBenchmark && entry.origin != CatalogOrigin::Builtin {
            continue;
        }
        if entry.origin == CatalogOrigin::Candidate {
            // Kandidat sesi belum dipromosikan — jangan mengindeksnya ke katalog global prompt
            continue;
        }
        if !seen.insert(entry.step_type.as_str()) {
            continue;
        }
        lines.push(format!(
            "{} | {} | {}",
            entry.step_type,
            entry.phase.as_str(),
            entry.description
        ));
    }
    lines.join("\n")
}

/// Menegakkan 4 jangkar wajib (`load_data` di indeks 0, `split_data`, `training`/`model_comparison`,
/// `evaluation` + plot) + jembatan `train_test_data` dan 3 zona fase (`pre_split`,
/// `post_split_feature`, `post_training`) secara deterministik sambil menjaga urutan relatif
/// di dalam setiap zona.
///
/// Mengembalikan daftar peringatan diagnostik bila ada langkah yang dipindahkan (mis. anti-leakage).
pub(crate) fn enforce_pipeline_structure(
    steps: &mut Vec<PlannedStep>,
    declared_phases: &HashMap<String, StepPhase>,
    catalog_entries: &[StepCatalogEntry],
) -> Vec<String> {
    let mut warnings = Vec::new();
    if steps.is_empty() {
        return warnings;
    }

    let orig_split_idx = steps
        .iter()
        .position(|s| canonicalize_step_type(&s.step_type) == "split_data");
    let orig_train_idx = steps.iter().position(|s| {
        matches!(
            canonicalize_step_type(&s.step_type).as_str(),
            "training" | "model_comparison"
        )
    });

    let mut load_bucket = Vec::new();
    let mut pre_split_bucket = Vec::new();
    let mut split_bucket = Vec::new();
    let mut post_split_bucket = Vec::new();
    let mut train_test_bucket = Vec::new();
    let mut training_bucket = Vec::new();
    let mut evaluation_bucket = Vec::new();
    let mut post_training_bucket = Vec::new();

    for (idx, step) in steps.drain(..).enumerate() {
        let canonical = canonicalize_step_type(&step.step_type);
        match canonical.as_str() {
            "load_data" => {
                if idx != 0 {
                    warnings.push(format!(
                        "Jangkar load_data '{}' dipindahkan ke indeks 0.",
                        step.step_name
                    ));
                }
                load_bucket.push(step);
            }
            "split_data" => split_bucket.push(step),
            "train_test_data" => train_test_bucket.push(step),
            "training" | "model_comparison" => training_bucket.push(step),
            "evaluation" => {
                if orig_train_idx.is_some_and(|train_idx| idx < train_idx) {
                    warnings.push(format!(
                        "Urutan fase: '{}' (evaluation) dipindahkan ke setelah pelatihan model.",
                        step.step_name
                    ));
                }
                evaluation_bucket.push(step);
            }
            _ => {
                let declared = declared_phases.get(&canonical).map(|p| p.as_str());
                let phase = resolve_phase(&canonical, declared, catalog_entries);
                match phase {
                    StepPhase::PreSplit => {
                        if orig_split_idx.is_some_and(|split_idx| idx > split_idx) {
                            warnings.push(format!(
                                "Urutan fase: langkah pre_split '{}' ({}) dipindahkan ke sebelum split_data.",
                                step.step_name, canonical
                            ));
                        }
                        pre_split_bucket.push(step);
                    }
                    StepPhase::PostSplitFeature => {
                        if orig_split_idx.is_some_and(|split_idx| idx < split_idx) {
                            warnings.push(format!(
                                "Anti-leakage: langkah '{}' ({}) dipindahkan dari sebelum split_data ke zona post_split_feature.",
                                step.step_name, canonical
                            ));
                        }
                        post_split_bucket.push(step);
                    }
                    StepPhase::PostTraining => {
                        if orig_train_idx.is_some_and(|train_idx| idx < train_idx) {
                            warnings.push(format!(
                                "Urutan fase: langkah '{}' ({}) dipindahkan ke zona post_training setelah pelatihan model.",
                                step.step_name, canonical
                            ));
                        }
                        post_training_bucket.push(step);
                    }
                }
            }
        }
    }

    steps.extend(load_bucket);
    steps.extend(pre_split_bucket);
    steps.extend(split_bucket);
    steps.extend(post_split_bucket);
    steps.extend(train_test_bucket);
    steps.extend(training_bucket);
    steps.extend(evaluation_bucket);
    steps.extend(post_training_bucket);

    for (idx, step) in steps.iter_mut().enumerate() {
        step.step_order = idx as i32;
    }

    warnings
}

#[cfg(test)]
mod tests {
    use super::*;

    fn step(step_type: &str, name: &str) -> PlannedStep {
        PlannedStep {
            id: format!("id-{step_type}"),
            step_type: step_type.to_string(),
            step_name: name.to_string(),
            step_order: 0,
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
    fn canonicalizes_all_legacy_aliases_deterministically() {
        let cases = [
            ("missing_values", "imputation"),
            ("missing_numeric", "imputation"),
            ("missing_categorical", "imputation"),
            ("drop_irrelevant", "drop_columns"),
            ("categorical_encoding", "encoding"),
            ("scaling_normalization", "scaling"),
            ("outlier", "outlier_removal"),
            ("outlier_handling", "outlier_removal"),
            ("data_splitting", "split_data"),
            ("train_test_split", "train_test_data"),
            ("data_splitting_leakage", "train_test_data"),
            ("model_training", "training"),
            ("model_evaluation", "evaluation"),
            ("clean_text", "text_cleaning"),
            ("  Scaling_Normalization  ", "scaling"),
        ];
        for (alias, expected) in cases {
            assert_eq!(canonicalize_step_type(alias), expected, "alias {alias}");
            assert!(is_builtin_or_alias(alias), "must recognize alias {alias}");
        }
    }

    #[test]
    fn lookup_keys_include_canonical_slug_and_all_legacy_aliases() {
        assert_eq!(
            step_type_lookup_keys("imputation"),
            vec![
                "imputation",
                "missing_values",
                "missing_numeric",
                "missing_categorical"
            ]
        );
        assert_eq!(
            step_type_lookup_keys("missing_values"),
            vec![
                "imputation",
                "missing_values",
                "missing_numeric",
                "missing_categorical"
            ]
        );
        assert_eq!(
            step_type_lookup_keys("outlier_removal"),
            vec!["outlier_removal", "outlier", "outlier_handling"]
        );
        assert_eq!(
            step_type_lookup_keys("currency_normalize"),
            vec!["currency_normalize"]
        );
    }

    #[test]
    fn validates_step_slugs_strictly() {
        for valid in ["ab", "normalize_currency", "step_2_clean", "a".repeat(49).as_str()] {
            assert!(is_valid_step_slug(valid), "expected valid: {valid}");
        }
        for invalid in [
            "",
            "a",
            "1_starts_with_digit",
            "_starts_with_underscore",
            "HasUpper",
            "has-dash",
            "has space",
            "a".repeat(50).as_str(),
        ] {
            assert!(!is_valid_step_slug(invalid), "expected invalid: {invalid}");
        }
    }

    #[test]
    fn unknown_step_without_valid_phase_defaults_to_post_split_feature() {
        assert_eq!(
            resolve_phase("domain_currency_parser", None, &[]),
            StepPhase::PostSplitFeature
        );
        assert_eq!(
            resolve_phase("domain_currency_parser", Some("invalid_phase"), &[]),
            StepPhase::PostSplitFeature
        );
        assert_eq!(
            resolve_phase("domain_currency_parser", Some("pre_split"), &[]),
            StepPhase::PreSplit
        );
    }

    #[test]
    fn enforce_pipeline_structure_moves_pre_split_imputation_and_unknown_steps_after_split() {
        let mut steps = vec![
            step("imputation", "Imputasi"),
            step("load_data", "Load"),
            step("unknown_no_phase", "Unknown"),
            step("drop_columns", "Drop ID"),
            step("split_data", "Split"),
            step("encoding", "Encode"),
            step("evaluation", "Eval"),
            step("train_test_data", "TT"),
            step("training", "Train"),
            step("plot_confusion_matrix", "CM"),
        ];

        let warnings = enforce_pipeline_structure(&mut steps, &HashMap::new(), &[]);
        let order: Vec<&str> = steps.iter().map(|s| s.step_type.as_str()).collect();
        assert_eq!(
            order,
            vec![
                "load_data",
                "drop_columns",
                "split_data",
                "imputation",
                "unknown_no_phase",
                "encoding",
                "train_test_data",
                "training",
                "evaluation",
                "plot_confusion_matrix",
            ]
        );
        assert!(warnings.iter().any(|w| w.contains("Anti-leakage") && w.contains("imputation")));
        assert!(warnings.iter().any(|w| w.contains("Anti-leakage") && w.contains("unknown_no_phase")));
        assert!(warnings.iter().any(|w| w.contains("load_data")));
        assert!(warnings.iter().any(|w| w.contains("evaluation")));
    }

    #[test]
    fn format_catalog_index_respects_frozen_benchmark_and_skips_archived_or_candidates() {
        let mut entries = builtin_catalog_entries();
        entries.push(StepCatalogEntry {
            step_type: "currency_parse".into(),
            display_name: "Currency Parse".into(),
            phase: StepPhase::PreSplit,
            description: "Bersihkan simbol mata uang.".into(),
            default_technique: None,
            origin: CatalogOrigin::Custom,
            status: "active".into(),
            usage_count: 3,
        });
        entries.push(StepCatalogEntry {
            step_type: "archived_step".into(),
            display_name: "Archived".into(),
            phase: StepPhase::PreSplit,
            description: "Sudah diarsipkan.".into(),
            default_technique: None,
            origin: CatalogOrigin::Custom,
            status: "archived".into(),
            usage_count: 1,
        });
        entries.push(StepCatalogEntry {
            step_type: "session_candidate".into(),
            display_name: "Candidate".into(),
            phase: StepPhase::PostSplitFeature,
            description: "Kandidat sesi.".into(),
            default_technique: None,
            origin: CatalogOrigin::Candidate,
            status: "session".into(),
            usage_count: 1,
        });

        let interactive = format_catalog_index(&entries, CatalogMode::Interactive);
        assert!(interactive.contains("imputation | post_split_feature |"));
        assert!(interactive.contains("currency_parse | pre_split | Bersihkan simbol mata uang."));
        assert!(!interactive.contains("archived_step"));
        assert!(!interactive.contains("session_candidate"));

        let frozen = format_catalog_index(&entries, CatalogMode::FrozenBenchmark);
        assert!(frozen.contains("imputation | post_split_feature |"));
        assert!(!frozen.contains("currency_parse"));
    }

    #[test]
    fn text_steps_are_builtin_entries_with_canonical_phases_and_alias() {
        assert_eq!(
            lookup_builtin("clean_text").map(|def| def.step_type),
            Some("text_cleaning")
        );
        assert_eq!(lookup_builtin("text_cleaning").map(|def| def.phase), Some(StepPhase::PreSplit));
        assert_eq!(
            lookup_builtin("text_vectorization").map(|def| def.phase),
            Some(StepPhase::PostSplitFeature)
        );
        assert_eq!(resolve_phase("clean_text", None, &[]), StepPhase::PreSplit);
        assert_eq!(resolve_phase("text_cleaning", None, &[]), StepPhase::PreSplit);
        assert_eq!(
            resolve_phase("text_vectorization", Some("pre_split"), &[]),
            StepPhase::PostSplitFeature
        );

        let index = format_catalog_index(&builtin_catalog_entries(), CatalogMode::Interactive);
        assert!(index.contains("text_cleaning | pre_split |"));
        assert!(index.contains("text_vectorization | post_split_feature |"));
    }

    #[test]
    fn enforce_pipeline_structure_ranks_text_cleaning_before_split_and_vectorization_after() {
        let mut steps = vec![
            step("load_data", "Load"),
            step("split_data", "Split"),
            step("text_cleaning", "Bersihkan Teks"),
            step("train_test_data", "TT"),
            step("text_vectorization", "TF-IDF"),
            step("training", "Train"),
        ];

        let warnings = enforce_pipeline_structure(&mut steps, &HashMap::new(), &[]);
        let order: Vec<&str> = steps.iter().map(|s| s.step_type.as_str()).collect();
        assert_eq!(
            order,
            vec![
                "load_data",
                "text_cleaning",
                "split_data",
                "text_vectorization",
                "train_test_data",
                "training",
            ]
        );
        assert!(warnings
            .iter()
            .any(|w| w.contains("text_cleaning") && w.contains("sebelum split_data")));
    }

    #[test]
    fn text_vectorization_before_split_moves_with_anti_leakage_warning() {
        let mut steps = vec![
            step("load_data", "Load"),
            step("text_vectorization", "TF-IDF"),
            step("split_data", "Split"),
            step("training", "Train"),
        ];

        let warnings = enforce_pipeline_structure(&mut steps, &HashMap::new(), &[]);
        let order: Vec<&str> = steps.iter().map(|s| s.step_type.as_str()).collect();
        assert_eq!(
            order,
            vec!["load_data", "split_data", "text_vectorization", "training"]
        );
        assert!(warnings
            .iter()
            .any(|w| w.contains("Anti-leakage") && w.contains("text_vectorization")));
    }
}
