# CashFlow — Progressive Web App

Aplikasi pencatatan keuangan pribadi (Buku Kas) yang diubah menjadi **Progressive Web App (PWA)** berbasis React + Vite.

## Fitur

- ✅ Dashboard, Transaksi, Kategori, Ringkasan Keuangan
- ✅ Grafik (Recharts): bar, pie, line
- ✅ CRUD transaksi + filter + pencarian + sorting
- ✅ Manajemen kategori
- ✅ Data tersimpan di `localStorage` (tetap ada setelah refresh / tutup browser)
- ✅ **Installable** sebagai aplikasi (Android, Windows, macOS, iOS via Add to Home Screen)
- ✅ **Offline support** via Service Worker
- ✅ Responsive: HP, tablet, laptop/desktop
- ✅ Safe-area inset untuk notch / home indicator
- ✅ Touch-friendly (min ~44px target)

## Nama aplikasi PWA

- **name**: CashFlow  
- **short_name**: CashFlow  
- **display**: standalone  
- **theme_color / background**: `#16231F`

## Struktur project

```
cashflow-pwa/
├── public/
│   ├── icons/
│   │   ├── pwa-192x192.png
│   │   └── pwa-512x512.png
│   ├── favicon.ico
│   └── favicon.png
├── src/
│   ├── App.jsx          # Seluruh logika aplikasi (dari CashFlowApp.jsx)
│   ├── main.jsx
│   └── index.css        # Reset + safe-area + mobile helpers
├── index.html
├── package.json
├── vite.config.js       # Vite + vite-plugin-pwa
└── README.md
```

## Cara menjalankan

### 1. Install dependency

```bash
cd cashflow-pwa
npm install
```

### 2. Development

```bash
npm run dev
```

Buka `http://localhost:5173` (atau URL yang ditampilkan).

## Google OAuth / Supabase Auth

Aplikasi memakai Supabase Auth dengan provider Google. Pastikan konfigurasi berikut sudah benar di Supabase Dashboard dan Google Cloud Console sebelum login Google aktif dipakai di production maupun local:

- `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` ada di `.env`
- Provider Google di Supabase Auth diaktifkan
- Client ID Google valid dan Client Secret tersimpan di konfigurasi provider Supabase
- Redirect URI Supabase sesuai dengan project Anda: `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`
- Untuk pengembangan lokal, tambahkan redirect URL seperti `http://localhost:5173/auth/callback`
- `Site URL` di Supabase diatur ke `http://localhost:5173` untuk local dan domain production untuk deploy
- `Additional Redirect URLs` mencakup `http://localhost:5173/auth/callback` dan domain production yang dipakai

Flow login Google dinyatakan pada halaman `Login` dan `Register` via `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/auth/callback` } })` dan callback route `src/pages/AuthCallback.jsx` akan memproses sesi OAuth dan mengarahkan user sesuai role.

Jika konfigurasi OAuth belum dibuat di Google Cloud atau Supabase, aplikasi akan menampilkan error dari provider. Jangan mencoba menaruh credential manual di frontend; semua secret harus diatur di Supabase/Google Cloud.

## Super Admin

Panel Super Admin tersedia di `/super-admin` dengan ringkasan database, manajemen akun, langganan, pembayaran, pengaturan sistem, audit log, dan laporan. Operasi sensitif Super Admin diverifikasi di Supabase Edge Function dan memerlukan deployment:

```bash
supabase functions deploy super-admin-action
```

Function memvalidasi JWT dan role `super_admin` dari tabel `profiles` di server; jangan pernah menaruh service-role key di frontend. Akses baca panel tetap bergantung pada Row Level Security Supabase. Tinjau dan uji kebijakan RLS untuk `profiles`, `subscriptions`, `subscription_plans`, `subscription_payments`, `system_settings`, dan `activity_logs` di proyek Supabase sebelum production. Tidak ada file kebijakan/migrasi RLS dalam repository ini.

### 3. Production build

```bash
npm run build
```

Output ada di folder `dist/`.

### 4. Preview build

```bash
npm run preview
```

## Install sebagai aplikasi

| Platform     | Cara |
|--------------|------|
| **Android**  | Chrome → menu ⋮ → **Install app** / **Add to Home screen** |
| **Windows**  | Chrome / Edge → ikon install di address bar, atau menu → Install CashFlow |
| **macOS**    | Chrome / Edge / Safari (yang mendukung) → Install / Add to Dock |
| **iOS**      | Safari → Share → **Add to Home Screen** |

## Offline & data

- Service Worker (via `vite-plugin-pwa`) meng-cache HTML, JS, CSS, icon, dan asset.
- Google Fonts di-cache secara runtime; jika offline, fallback ke system font (`Inter` → system-ui, serif/mono fallback).
- Data transaksi menggunakan key:
  - `bukukas:transactions`
  - `bukukas:categories`
  - `bukukas:saldo-awal`
- Data **tidak** dihapus saat update PWA. Service worker memakai `registerType: 'autoUpdate'`.

## Icon

Icon placeholder sederhana (lingkaran brass di atas background hijau gelap) sudah disediakan:

- `public/icons/pwa-192x192.png`
- `public/icons/pwa-512x512.png`

Ganti file tersebut dengan desain logo Anda sendiri (tetap ukuran 192×192 dan 512×512, format PNG) agar lebih profesional.

## Catatan teknis

- Storage diganti dari `window.storage` (custom) menjadi **`localStorage`** standar browser agar berjalan di mana saja.
- Semua fitur, seed data transaksi (Juli 2025 – Agustus 2026), kategori, dan desain visual asli **dipertahankan**.
- Responsive sudah ditingkatkan: bottom navigation di mobile, safe-area, touch target, modal full-width di layar kecil, input 16px untuk cegah zoom iOS.

## Tech stack

- React 18
- Vite 5
- vite-plugin-pwa
- Recharts
- Lucide React
- JavaScript (no TypeScript)

---

Dibuat dari `CashFlowApp.jsx` tanpa menulis ulang fitur dari nol.
