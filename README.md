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

Panel Super Admin tersedia di `/super-admin` dengan ringkasan database, manajemen akun, langganan, pembayaran, moderasi ulasan, pengaturan sistem, audit log, dan laporan. Operasi sensitif Super Admin diverifikasi di Supabase Edge Function dan memerlukan deployment:

```bash
supabase functions deploy super-admin-action
```

Function memvalidasi JWT dan role `super_admin` dari tabel `profiles` di server; jangan pernah menaruh service-role key di frontend. Akses baca panel tetap bergantung pada Row Level Security Supabase. Tinjau dan uji kebijakan RLS untuk `profiles`, `subscriptions`, `subscription_plans`, `subscription_payments`, `system_settings`, dan `activity_logs` di proyek Supabase sebelum production. Migration RLS yang ada di repository hanya menambahkan akses untuk fitur ulasan; kebijakan tabel lain tetap dikelola di proyek Supabase.

### Status pembayaran langganan

Status yang dipakai untuk pembayaran baru adalah `pending`, `verified`, `rejected`, `expired`, dan `failed`. Nilai historis `paid` tetap dibaca sebagai `verified`; kode baru tidak menulis `paid`.

Manual payment confirmation dibuat oleh Edge Function `create-manual-payment`, yang menentukan nominal dari paket pada langganan milik pengguna yang login. Approval Super Admin dan aktivasi langganan berjalan dalam satu transaksi PostgreSQL melalui `verify_subscription_payment`. Webhook Midtrans harus lolos pemeriksaan signature sebelum pembayaran diverifikasi. Deploy fungsi setelah rilis:

```bash
supabase functions deploy create-manual-payment
supabase functions deploy super-admin-action
supabase functions deploy midtrans-webhook
supabase functions deploy create-midtrans-snap
```

Migration yang disiapkan ada di [`supabase/migrations/20261221032900_payment_status_standard.sql`](./supabase/migrations/20261221032900_payment_status_standard.sql). Migration ini **belum dijalankan**. Sebelum meminta persetujuan untuk menjalankannya:

1. Jalankan audit read-only berikut di SQL Editor pada proyek tujuan dan tinjau hasilnya:

   ```sql
   SELECT pg_get_constraintdef(oid)
   FROM pg_constraint
   WHERE conrelid = 'public.subscription_payments'::regclass
     AND conname = 'subscription_payments_status_check';

   SELECT status, count(*)
   FROM public.subscription_payments
   GROUP BY status
   ORDER BY status;

   SELECT table_name, column_name, data_type, is_nullable
   FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name IN ('subscription_payments', 'subscriptions', 'subscription_plans', 'profiles')
   ORDER BY table_name, ordinal_position;

   SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
   FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('subscription_payments', 'subscriptions', 'subscription_plans', 'profiles');

   SELECT c.relname AS table_name, t.tgname AS trigger_name,
          pg_get_triggerdef(t.oid) AS trigger_definition,
          pg_get_functiondef(t.tgfoid) AS trigger_function
   FROM pg_trigger t
   JOIN pg_class c ON c.oid = t.tgrelid
   JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname IN ('subscription_payments', 'subscriptions')
     AND NOT t.tgisinternal;
   ```

2. Pastikan constraint yang ada sudah mengizinkan kelima status kanonis. Migration sengaja berhenti tanpa perubahan jika constraint lama tidak mengizinkannya, ada status historis tak dikenal, ada trigger DML aktif pada tabel pembayaran/langganan, ada duplikasi pembayaran pending, RLS/policies owner dan admin yang dapat dikenali atau tipe kolom prasyarat tidak cocok, atau nama objek target sudah dipakai. Migration tidak mengganti atau menghapus constraint/policy/trigger lama.
3. Review dan backup database. Setelah persetujuan eksplisit, jalankan seluruh file migration secara manual lewat Supabase SQL Editor. Jangan jalankan dari startup aplikasi.

Perubahan yang diharapkan hanya penambahan check constraint kompatibilitas, unique partial index untuk mencegah lebih dari satu payment pending per langganan/pengguna, dan RPC approval terbatas ke `service_role`. Baris pembayaran, subscription, constraint lama, policy, dan trigger tidak diubah. Status historis `paid` tetap didukung untuk riwayat; nilai tersebut tidak dipakai oleh penulis baru.

Jika harus rollback setelah migration berhasil, hentikan sementara submission terlebih dahulu dan jalankan perintah `DROP FUNCTION`, `DROP INDEX`, dan `ALTER TABLE ... DROP CONSTRAINT` yang tercantum di komentar migration. Perintah tersebut hanya menghapus objek baru yang dibuat migration; jangan rollback dengan menghapus atau mengubah baris pembayaran. Jika preflight gagal, jangan menghapus constraint lama untuk memaksa migration—audit hasilnya dan minta persetujuan terpisah untuk perubahan schema lanjutan.

### Ulasan pengguna

Fitur ulasan tersedia untuk pengguna di `/reviews`, panel moderasi untuk admin di `/admin/reviews`, dan panel Super Admin di `/super-admin/reviews`. Migration `supabase/migrations/20261223040000_user_reviews.sql` menambahkan tabel `user_reviews`, RLS, dan view publik `published_user_reviews` yang tidak menyertakan ID pengguna, email, atau nama akun. Pengguna hanya dapat mengubah atau menghapus ulasan yang masih menunggu moderasi; tindakan moderasi dibatasi ke role `admin` dan `super_admin`.

Migration ulasan **belum dijalankan otomatis** dan tidak boleh diterapkan sebelum inspeksi schema aktual pada proyek Supabase. Migration memeriksa tabel/view/fungsi target, `auth.users.id`, tipe/RLS/kebijakan self-read `profiles`, dan role Supabase; migration berhenti jika prasyarat tidak terpenuhi. Sebelum menjalankan secara manual lewat Supabase SQL Editor, tinjau schema, policies, grants, dan backup database. Untuk inspeksi read-only awal:

```sql
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE (table_schema = 'public' AND table_name IN ('profiles', 'user_reviews', 'published_user_reviews'))
   OR (table_schema = 'auth' AND table_name = 'users' AND column_name = 'id')
ORDER BY table_schema, table_name, ordinal_position;

SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('profiles', 'user_reviews');

SELECT c.relname AS object_name, c.relkind
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('user_reviews', 'published_user_reviews', 'set_user_reviews_updated_at');
```

Jalankan migration hanya setelah hasil inspeksi direview dan persetujuan penerapan diberikan. Tidak ada service-role key atau operasi database yang dijalankan dari frontend.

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
