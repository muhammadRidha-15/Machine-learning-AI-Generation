# Phase 4 — Model Training & Evaluation

> **Domain:** Selection model algoritma, training execution, evaluation metrics, & AI Model QA.
> **Status:** ✅ Selesai
> **Tracer-Bullet Tickets:** [[Tickets/Phase-4-Tickets]]

---

## 1. Overview
Fase ini berfokus pada pelatihan model Machine Learning setelah proses preprocessing selesai, evaluasi performa model, dan bimbingan AI dalam memahami hasil evaluasi.

---

## 2. Fitur & Komponen (✅ Selesai)

### Mode Algoritma & Rekomendasi
- Auto vs Manual Algorithm Selection UI (`PlanModeSelector.tsx`).
- Backend AI Algorithm Recommendation & Validation (`cmd_recommend_algorithm`, `cmd_validate_algorithm`).
- `AlgorithmWarningModal.tsx` saat ada ketidakcocokan algoritma vs karakteristik dataset.
- **Dynamic Dataset-Driven Manual Options (`ADHOC-005`):** Rekomendasi algoritma dinamis via AI & scoring matrix domain service (`AlgorithmDomainService` / `cmd_get_dataset_algorithms`) berdasarkan karakteristik dataset.
- **Lock Pemilihan Algoritma & Konfirmasi Strategi Pelatihan (`ADHOC-015` / `TICK-904` / `TICK-912`):** Pemilihan strategi pelatihan ("Satu Model" vs "Multi-Model") & kandidat terintegrasi langsung di `ObjectiveSpecCard.tsx`.
- **Multi-Model Empirical Cross-Validation (`TICK-904`):** Evaluasi empiris 5-fold CV antar kandidat algoritma pada training fold (`X_train`) dan penyajian step `model_comparison` di pipeline (`ModelComparisonStepView.tsx`).

### Algorithm Knowledge Base & Best Practices
- Repositori dokumentasi algoritma & best practice di `ai-reference/algorithms/` mencakup Classification, Regression, Clustering, Time Series, Anomaly Detection, dan Recommendation.
- Registry algoritma Scikit-Learn yang modular di `src/types/algorithms.ts` dan `python-engine/core/algorithm_registry.py`.

### Training Engine & Zero Data Leakage
- Eksekusi model training di Python sidecar (`python-engine/core/trainer.py`) menggunakan `sklearn.pipeline.Pipeline` dan `ColumnTransformer` (TICK-901).
- Isolasi preprocessing dan scaling fit hanya pada training set untuk menjamin zero leakage.

### Evaluasi & Visualisasi
- Render metrik evaluasi lengkap (Accuracy, Precision, Recall, F1-Score, MSE, R2, Silhouette Score).
- Visualisasi Confusion Matrix Heatmap, ROC Curve, Plot Visualizer (`ConfusionMatrixHeatmap.tsx`, `PlotVisualizer.tsx`, `MetricCard.tsx`).

### Model QA & Advisory
- AI Chat Advisor khusus evaluasi model (`ai-reference/skills/specialized-model-qa.md`).
