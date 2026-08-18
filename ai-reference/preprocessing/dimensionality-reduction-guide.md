# Dimensionality Reduction Guide

## Tujuan
Mengurangi jumlah dimensi/fitur numerik dengan memproyeksikan data ke ruang berdimensi lebih rendah sambil tetap mempertahankan variansi/informasi data sebesar mungkin.

## Kapan digunakan
- Memiliki terlalu banyak fitur numerik (high-dimensional tabular data).
- Menghadapi masalah multicollinearity antar fitur numerik.
- Ingin mempercepat waktu pelatihan model downstream (misalnya linear model, SVM, KNN, KMeans).
- Digunakan sebagai langkah preprocessing sebelum modeling, bukan sebagai model final tersendiri.

## Teknik rekomendasi
- **PCA (Principal Component Analysis)**: pilihan standar untuk numerik linear reduction.
- **TruncatedSVD**: cocok untuk data sparse (misalnya teks hasil TF-IDF / One-Hot).
- **IncrementalPCA**: untuk dataset yang terlalu besar dimuat di memory sekaligus.

## Aturan keputusan
- Jalankan missing values imputation dan scaling (`StandardScaler`) sebelum PCA.
- Tentukan jumlah komponen berdasarkan `n_components` fixed atau kumulatif variance ratio (misalnya retain 90-95% variance).
- PCA tidak boleh memproses kolom target.

## Urutan eksekusi
Dijalankan pada tahap preprocessing akhir setelah *missing_values -> encoding -> scaling*, sebelum model training.

## Risiko/pantangan
- Komponen hasil PCA sulit diinterpretasikan secara bisnis (kehilangan arti nama fitur original).
- Menggunakan PCA tanpa scaling terlebih dahulu akan membuat fitur ber-variansi terbesar mendominasi secara tidak adil.

## Relevansi JSON step
```json
{
  "step_type": "dimensionality_reduction",
  "recommended_technique": "PCA (95% variance retained)",
  "technique_reason": "Jumlah fitur numerik sangat banyak dan memiliki korelasi tinggi antar fitur."
}
```
