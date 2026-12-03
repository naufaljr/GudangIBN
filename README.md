# GudangApp — Aplikasi Manajemen Pergudangan

Aplikasi web full-stack sederhana untuk mengelola pergudangan: data barang, stok masuk/keluar, kategori, supplier, dan laporan stok. Dibangun dengan Node.js (Express) + SQLite.

## Fitur

- **Login & registrasi** (sesi berbasis cookie, password di-hash bcrypt)
- **Dashboard** — ringkasan total barang, nilai stok, peringatan stok menipis, transaksi terbaru
- **Data Barang** — tambah, edit, hapus barang (kode, kategori, satuan, stok, min-stok, harga, lokasi rak)
- **Stok Masuk / Keluar** — pencatatan transaksi dengan validasi stok (tidak boleh keluar melebihi stok)
- **Kategori & Supplier** — manajemen master data
- **Laporan Stok** — rekonsiliasi saldo awal + masuk − keluar = stok saat ini, per kategori/nilai, bisa dicetak

## Cara Menjalankan

```bash
npm install
npm start
```

Buka http://localhost:3000

### Akun demo

| Username | Password |
|----------|----------|
| admin    | admin123 |

Database `gudang.db` dibuat dan diisi data contoh otomatis saat pertama kali dijalankan.

## Struktur

```
gudang-app/
├── server.js      # Routing & logika aplikasi (Express)
├── db.js          # Skema database + seed data contoh (SQLite)
├── public/        # CSS statis
├── views/         # Template EJS (dashboard, barang, stok, kategori, supplier, laporan, login)
└── gudang.db      # Dibuat otomatis saat pertama dijalankan
```

## Catatan

- Reset data contoh: hapus file `gudang.db` lalu jalankan ulang.
- Port bisa diubah: `PORT=8080 npm start`
