# Panduan Pembangunan e-Permit

Dokumen ini menjelaskan cara menyiapkan, menjalankan, mengembangkan, dan
memverifikasi e-Permit dari fondasi proyek sampai fitur yang tersedia saat ini.
Urutan tahap di bawah merupakan urutan pembangunan yang disarankan untuk
memahami sistem; bukan klaim mengenai riwayat commit proyek.

Untuk instruksi singkat menjalankan aplikasi, lihat [README.md](./README.md).
Jika login menampilkan pesan `Failed to fetch`, lihat
[TROUBLESHOOTING.md](./TROUBLESHOOTING.md).

## 1. Gambaran proyek

e-Permit adalah aplikasi pengelolaan izin kerja dan akses gerbang. Antarmuka
dibangun dengan React dan dapat dijalankan dalam dua mode:

- **Mode lokal** menyimpan data aplikasi di `localStorage` browser. Mode ini
  tidak memerlukan API atau MongoDB dan cocok untuk demonstrasi/pengembangan UI.
- **Mode backend** menggunakan API FastAPI dan MongoDB untuk penyimpanan
  bersama, autentikasi, pembatasan akses, audit, serta dokumen.

Komponen utama:

| Bagian | Teknologi dan lokasi |
| --- | --- |
| Antarmuka web | React, React Router, CRACO, Tailwind CSS — `frontend/` |
| API | FastAPI, Uvicorn, Motor/PyMongo — `backend/server.py` |
| Database | MongoDB — layanan pengembangan lokal di `compose.yaml` |
| Penyimpanan dokumen | Filesystem lokal atau penyimpanan kompatibel S3 — `backend/document_store.py` |

## 2. Prasyarat

Pasang perangkat berikut sebelum memulai:

- Git
- Node.js dan Yarn Classic (versi Yarn proyek: `1.22.22`)
- Python dengan dukungan versi yang sesuai untuk dependensi di
  `backend/requirements.txt`
- Docker Engine dan Docker Compose untuk mode backend lokal

Periksa instalasi:

```bash
git --version
node --version
yarn --version
python --version
docker --version
docker compose version
```

## 3. Mendapatkan kode dan memasang dependensi

Kecuali disebutkan lain, jalankan perintah dari direktori utama repositori.
Jalankan server frontend dan backend pada terminal terpisah karena prosesnya
akan terus berjalan.

Jika memulai dari repositori:

```bash
git clone <URL_REPOSITORI>
cd e-Permit
```

Pasang dependensi frontend menggunakan lockfile agar versi paket konsisten:

```bash
cd frontend
yarn install --frozen-lockfile
cd ..
```

Untuk backend, buat virtual environment dari folder `backend/`:

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
cd ..
```

Pada Windows PowerShell, aktifkan virtual environment dengan
`backend\.venv\Scripts\Activate.ps1`.

## 4. Tahap pembangunan

### Tahap 1 — Fondasi aplikasi dan navigasi

Frontend menggunakan `frontend/src/App.js` sebagai titik masuk halaman dan
rute. Komponen layout bersama berada di `frontend/src/components/layout/`,
sedangkan halaman berada di `frontend/src/pages/`.

Rute dan halaman mencakup dashboard, vendor, daftar dan detail izin, formulir
izin baru, cetak izin, keamanan gerbang, pengaturan, serta audit. Komponen
`ProtectedRoute` melindungi halaman berdasarkan status login dan peran.

### Tahap 2 — Penyimpanan lokal untuk pengembangan UI

`frontend/src/lib/storage.js` dan `frontend/src/lib/backendApi.js` mengatur
pembacaan/penyimpanan data serta pemilihan mode. Untuk mulai hanya dengan
frontend:

```bash
cd frontend
REACT_APP_STORAGE_MODE=local yarn start
```

Buka `http://localhost:3000`. Data pada mode ini tersimpan pada browser yang
digunakan dan tidak disinkronkan ke backend atau browser lain.

### Tahap 3 — Data operasional dan alur izin kerja

Sistem mengelola lokasi/plant, pengguna, vendor, pekerja, izin kerja, log
gerbang, dan pengaturan. Alur izin memeriksa persyaratan pekerja seperti
induksi, pemeriksaan medis, dan kompetensi tugas. Persetujuan supervisor dan
HSE dibatasi agar perubahan rincian izin tidak ikut terselip pada proses
persetujuan; persetujuan akhir HSE menghasilkan data yang diperlukan untuk
pemeriksaan gerbang.

Halaman terkait berada di `frontend/src/pages/Permits.jsx`,
`PermitForm.jsx`, `PermitDetail.jsx`, `PermitPrint.jsx`, dan `Security.jsx`.
Aturan akses dan validasi sisi server berada di `backend/server.py`.

### Tahap 4 — API, MongoDB, dan autentikasi

Jalankan MongoDB untuk pengembangan. Compose mengaktifkan replica set lokal
yang diperlukan untuk transaksi:

```bash
docker compose up -d mongodb
docker compose ps
```

Salin konfigurasi contoh dan isi rahasia dengan nilai acak milik lingkungan
Anda:

```bash
test -f backend/.env || cp backend/.env.example backend/.env
python -c "import secrets; print(secrets.token_hex(32))"
```

Perintah pertama hanya menyalin konfigurasi contoh jika `backend/.env` belum
ada, sehingga konfigurasi lokal yang sudah dibuat tidak tertimpa.

Masukkan hasil perintah sebagai `JWT_SECRET` di `backend/.env`. Gunakan nilai
acak terpisah minimal 32 byte untuk `MFA_ENCRYPTION_KEY`; jangan gunakan nilai
contoh atau menyimpan rahasia di Git. Pastikan `MONGO_URL` menunjuk ke MongoDB
yang berjalan dan `CORS_ORIGINS` mencakup origin frontend yang digunakan.

Jalankan API di terminal:

```bash
cd backend
source .venv/bin/activate
uvicorn server:app --reload --host 0.0.0.0 --port 8000
```

Periksa `http://localhost:8000/api/health`. Respons sehat menandakan API dapat
mencapai database. Dokumentasi API FastAPI tersedia di
`http://localhost:8000/docs`.

Pada login backend pertama, akun demo dan data awal dibuat untuk pengembangan.
Setiap akun backend wajib mendaftarkan aplikasi authenticator pada login
pertama. Kode pemulihan hanya ditampilkan setelah pendaftaran—simpan secara
aman. Akun demo:

| Peran | Nama pengguna | Kata sandi |
| --- | --- | --- |
| Admin HSE (K3) | `admin.hse` | `hse123` |
| Supervisor Area | `supervisor.area` | `spv123` |
| Admin Vendor | `admin.vendor` | `vendor123` |
| Petugas Sekuriti | `security.gate` | `gate123` |

Akun dan kata sandi tersebut hanya untuk demo lokal. Ganti/nonaktifkan akun
demo sebelum penggunaan nyata.

### Tahap 5 — Menghubungkan frontend dengan API

Di terminal lain:

```bash
cd frontend
REACT_APP_STORAGE_MODE=backend yarn start
```

Frontend development server mem-proxy permintaan `/api` ke
`http://localhost:8000` sesuai konfigurasi di `frontend/package.json`. Untuk
setup lokal ini, jangan mengatur `REACT_APP_API_URL` kecuali browser memang
dapat mengakses alamat API tersebut. Di Codespaces, buka URL port frontend
yang diteruskan; permintaan melalui proxy same-origin menghindari masalah
`localhost` di komputer browser.

### Tahap 6 — Pembatasan akses berdasarkan peran dan lokasi

Mode backend menerapkan otorisasi di UI dan API. Admin HSE mengelola lokasi,
akun, dan pengaturan; supervisor dan petugas sekuriti diberi lokasi kerja;
admin vendor dibatasi pada lokasi/vendor yang ditugaskan. Data vendor,
pekerja, izin, dan gerbang dibatasi per lokasi. API menolak akses lintas
lokasi atau vendor yang tidak berwenang.

Catatan perilaku data: snapshot data lama ditautkan ke lokasi pertama yang
tersedia saat dibaca setelah fitur lokasi diterapkan. Penghapusan lokasi dan
pemindahan data lama antar lokasi diblokir untuk menjaga riwayat operasional.

### Tahap 7 — Audit dan pengelolaan dokumen

- **Audit Trail** tersedia bagi Admin HSE. Catatan berisi aktor, jenis
  sumber daya, tindakan, waktu, dan nama field yang berubah—bukan nilai
  field. Perubahan data dan catatan audit dikomit dalam transaksi MongoDB
  yang sama.
- **Register dokumen** menerima PDF/JPEG/PNG hingga 10 MB, mempertahankan
  versi dokumen, dan membatasi unduhan sesuai lokasi/vendor serta peran
  pengguna. Mode lokal menyimpan file di `backend/uploads/` (diabaikan Git).
- Secara default, dokumen menggunakan filesystem lokal. Untuk penyimpanan
  kompatibel S3, ubah konfigurasi backend ke `DOCUMENT_STORAGE_BACKEND=s3`,
  isi `S3_BUCKET` dan konfigurasi endpoint/region bila diperlukan. Kredensial
  AWS harus disediakan melalui mekanisme standar SDK/role, bukan disimpan
  dalam kode. URL unduhan bertanda tangan berlaku selama 60 detik.

## 5. Menjalankan pengujian

Backend memiliki pengujian untuk autentikasi/MFA, sesi, validasi izin,
pembatasan lokasi dan vendor, audit, akses dokumen, serta penyimpanan dokumen:

```bash
cd backend
source .venv/bin/activate
pytest -q
cd ..
```

Frontend memiliki pengujian untuk penyimpanan:

```bash
cd frontend
CI=true yarn test --watchAll=false
cd ..
```

Perintah `pytest` menggunakan konfigurasi di `backend/pytest.ini`, termasuk
plugin `pytest-xdist`. Jika pengujian gagal, periksa pesan error dan pastikan
dependensi backend sudah terpasang di virtual environment yang aktif.

## 6. Membuat build produksi

Build frontend lokal dan backend dibuat terpisah karena mode penyimpanan
ditentukan saat build:

```bash
cd frontend
REACT_APP_STORAGE_MODE=local BUILD_PATH=build-local yarn build
cd ..
```

Untuk frontend yang akan menggunakan API terpasang:

```bash
cd frontend
REACT_APP_STORAGE_MODE=backend \
REACT_APP_API_URL=https://api.example.com \
BUILD_PATH=build-backend yarn build
cd ..
```

Ganti `https://api.example.com` dengan alamat API yang dapat diakses browser.
Nilai `REACT_APP_*` disertakan dalam hasil build frontend; jangan pernah
menaruh password, token rahasia, atau kunci enkripsi di dalamnya.

## 7. Daftar periksa sebelum deployment

- Ganti kredensial demo dan pastikan tidak ada akun/rahasia contoh yang aktif.
- Tetapkan `JWT_SECRET` dan `MFA_ENCRYPTION_KEY` unik, acak, dan rahasia.
- Gunakan MongoDB dengan dukungan transaksi (replica set atau cluster
  sharded); MongoDB satu node pada Compose hanya untuk pengembangan.
- Batasi akses jaringan ke API dan database, gunakan HTTPS untuk trafik
  pengguna, dan atur `CORS_ORIGINS` hanya ke origin frontend yang dipercaya.
- Siapkan backup dan pemulihan untuk database serta storage dokumen.
- Jika memakai S3, atur izin bucket, enkripsi, dan pengelolaan kredensial
  sesuai lingkungan deployment.
- Perhatikan bahwa sesi backend berlaku 12 jam dan logout mencabut sesi aktif.
  Pengguna mungkin perlu login kembali setelah pembaruan yang mengubah
  siklus sesi.

## 8. Menghentikan layanan pengembangan

Hentikan proses frontend/backend dengan `Ctrl+C` pada terminal masing-masing.
Hentikan MongoDB tanpa menghapus datanya:

```bash
docker compose stop mongodb
```

Hindari `docker compose down -v` jika volume database perlu dipertahankan.
