// db.js — Inisialisasi & seeding database SQLite
const Database = require('better-sqlite3');
const path = require('path');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'gudang.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  nama_lengkap TEXT NOT NULL,
  role TEXT DEFAULT 'admin',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT UNIQUE NOT NULL,
  deskripsi TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama_perusahaan TEXT NOT NULL,
  kontak_person TEXT,
  telepon TEXT,
  email TEXT,
  alamat TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode UNIQUE NOT NULL,
  nama TEXT NOT NULL,
  kategori_id INTEGER REFERENCES categories(id),
  satuan TEXT DEFAULT 'pcs',
  sn TEXT,
  stok INTEGER NOT NULL DEFAULT 0,
  min_stok INTEGER NOT NULL DEFAULT 0,
  lokasi_rak TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS stock_in (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id),
  supplier_id INTEGER REFERENCES suppliers(id),
  sn TEXT,
  jumlah INTEGER NOT NULL,
  keterangan TEXT,
  tanggal TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS stock_out (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id),
  penerima TEXT,
  sn TEXT,
  jumlah INTEGER NOT NULL,
  keterangan TEXT,
  tanggal TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
`);

// Migrasi otomatis: tambahkan kolom sn pada database lama yang belum memilikinya
const hasSn = db.prepare(`SELECT 1 FROM pragma_table_info('items') WHERE name='sn'`).get();
if (!hasSn) db.exec(`ALTER TABLE items ADD COLUMN sn TEXT`);

const hasOutSn = db.prepare(`SELECT 1 FROM pragma_table_info('stock_out') WHERE name='sn'`).get();
if (!hasOutSn) db.exec(`ALTER TABLE stock_out ADD COLUMN sn TEXT`);

const hasInSn = db.prepare(`SELECT 1 FROM pragma_table_info('stock_in') WHERE name='sn'`).get();
if (!hasInSn) db.exec(`ALTER TABLE stock_in ADD COLUMN sn TEXT`);

// ---- Seeding data contoh ----
const empty = db.prepare('SELECT COUNT(*) AS c FROM users').get().c === 0;
if (empty) {
  const hash = bcrypt.hashSync('admin123', 10);
  db.prepare('INSERT INTO users (username, password_hash, nama_lengkap, role) VALUES (?,?,?,?)')
    .run('admin', hash, 'Administrator', 'admin');

  const insCat = db.prepare('INSERT INTO categories (nama, deskripsi) VALUES (?,?)');
  const cats = [
    ['Elektronik', 'Perangkat dan aksesori elektronik'],
    ['Alat Tulis', 'Kebutuhan perkantoran dan alat tulis'],
    ['Suku Cadang', 'Komponen dan spare part mesin'],
    ['Consumable', 'Bahan habis pakai operasional'],
  ];
  cats.forEach((c) => insCat.run(...c));

  const insSup = db.prepare('INSERT INTO suppliers (nama_perusahaan, kontak_person, telepon, email, alamat) VALUES (?,?,?,?,?)');
  insSup.run('PT Maju Jaya Abadi', 'Budi Santoso', '0812-3456-7890', 'sales@majujaya.co.id', 'Jakarta Selatan');
  insSup.run('CV Sinar Teknik', 'Sari Wulandari', '0813-9876-5432', 'info@sinarteknik.id', 'Tangerang');
  insSup.run('PT Karya Nusantara', 'Andi Wijaya', '0821-1122-3344', 'order@karyanusa.com', 'Bekasi');

  const insItem = db.prepare('INSERT INTO items (kode, nama, kategori_id, satuan, sn, stok, min_stok, lokasi_rak) VALUES (?,?,?,?,?,?,?,?)');
  insItem.run('ELK-001', 'Laptop Lenovo ThinkPad T14', 1, 'unit', 'SN-TP14-2026-01', 15, 5, 'Rak A1');
  insItem.run('ELK-002', 'Monitor LG 27 Inch', 1, 'unit', 'SN-LG27-0042', 24, 10, 'Rak A2');
  insItem.run('ELK-003', 'Kabel HDMI 2m', 1, 'pcs', null, 120, 30, 'Rak A3');
  insItem.run('ATL-001', 'Pulpen Standard', 2, 'lusin', null, 60, 20, 'Rak B1');
  insItem.run('ATL-002', 'Kertas A4 70gsm', 2, 'rim', null, 45, 50, 'Rak B2');
  insItem.run('ATL-003', 'Map Snelhecter', 2, 'pak', null, 8, 15, 'Rak B3');
  insItem.run('SUK-001', 'Bearing 6204', 3, 'pcs', null, 200, 50, 'Rak C1');
  insItem.run('SUK-002', 'V-Belt A42', 3, 'pcs', null, 30, 40, 'Rak C2');
  insItem.run('SUK-003', 'Filter Oli Toyota', 3, 'pcs', null, 75, 25, 'Rak C3');
  insItem.run('CON-001', 'Hand Sanitizer 500ml', 4, 'botol', null, 14, 20, 'Rak D1');
  insItem.run('CON-002', 'Glokat Latex M', 4, 'box', null, 40, 10, 'Rak D2');

  const today = new Date().toISOString().slice(0, 10);
  const yest = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const insIn = db.prepare('INSERT INTO stock_in (item_id, supplier_id, jumlah, keterangan, tanggal) VALUES (?,?,?,?,?)');
  insIn.run(1, 1, 15, 'PO-2026-001 Pembelianan awal', today);
  insIn.run(2, 2, 24, 'PO-2026-002', today);
  insIn.run(3, 1, 120, 'PO-2026-001', today);
  insIn.run(4, 3, 60, 'Kebutuhan kantor', yest);
  insIn.run(7, 2, 200, 'Stok mesin produksi', yest);

  const insOut = db.prepare('INSERT INTO stock_out (item_id, penerima, jumlah, keterangan, tanggal) VALUES (?,?,?,?,?)');
  insOut.run(1, 'Tim IT', 5, 'Distribusi ke departemen IT', today);
  insOut.run(5, 'Kantor Manajemen', 5, 'Kebutuhan bulanan', yest);
  insOut.run(8, 'Divisi Produksi', 10, 'Perawatan mesin', yest);
  insOut.run(10, 'Tim Keselamatan', 6, 'Distribusi ke area kerja', today);
  insOut.run(11, 'Tim Keselamatan', 5, 'Distribusi ke area kerja', today);
}

module.exports = db;
