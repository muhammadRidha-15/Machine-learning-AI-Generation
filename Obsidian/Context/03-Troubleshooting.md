# Troubleshooting — Gotcha Aktif

Catatan ini menyimpan gotcha yang tidak terlihat jelas dari konfigurasi. Untuk diagnosis lain, periksa error terkini, implementasi, dan test.

## Python sidecar port

Sidecar memakai port `47821` (`http://127.0.0.1:47821`). Referensi port `8765` pada dokumentasi lama sudah usang.

## Enkripsi API key

Kolom `ai_config.api_key` menyimpan AES-GCM ciphertext berprefix `enc:v1:<base64>`. Ciphertext terikat ke mesin; ciphertext dari mesin lain gagal autentikasi. Legacy plaintext dapat didekripsi dan dimigrasikan saat penyimpanan berikutnya.

## Tailwind dark mode

Tailwind v4 memakai `prefers-color-scheme` untuk `dark:` secara default. Proyek mengunci variant pada selector class `.dark` di `src/App.css` menggunakan:

```css
@custom-variant dark (&:where(.dark, .dark *));
```

Gunakan semantic tokens untuk warna UI; jangan mengandalkan mode OS sebagai state tema aplikasi.
