// server.js — Aplikasi Manajemen Pergudangan
const express = require('express');
const session = require('express-session');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: 'gudang-secret-2026',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 * 8 } // 8 jam
}));

// Render EJS
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Helper global untuk semua template: format tanggal YYYY-MM-DD → DD-MM-YYYY
app.locals.fmtTgl = function (t) {
  if (!t) return '-';
  const p = String(t).slice(0, 10).split('-');
  return p.length === 3 ? p[2] + '-' + p[1] + '-' + p[0] : t;
};

// Helper
function requireAuth(req, res, next) {
  if (req.session.user) return next();
  return res.redirect('/login');
}
function layout(req, active, res, view, data = {}) {
  data.active = active;
  data.user = req.session.user;
  res.render(view, data);
}

// ========== AUTH ==========
app.get('/', (req, res) => {
  req.session.user ? layout(req, 'dashboard', res, 'dashboard', dashboardData()) : res.redirect('/login');
});
app.get('/login', (req, res) => {
  res.render('login', { error: null, user: null });
});
app.post('/login', (req, res) => {
  const { username, password } = req.body;
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (row && bcrypt.compareSync(password, row.password_hash)) {
    req.session.user = { username: row.username, nama: row.nama_lengkap, role: row.role };
    return res.redirect('/');
  }
  res.status(401).render('login', { error: 'Username atau password salah', user: null });
});
app.post('/register', (req, res) => {
  const { username, password, nama_lengkap } = req.body;
  try {
    db.prepare('INSERT INTO users (username, password_hash, nama_lengkap) VALUES (?,?,?)')
      .run(username, bcrypt.hashSync(password, 10), nama_lengkap);
    res.redirect('/login');
  } catch {
    res.status(400).render('login', { error: 'Registrasi gagal: username mungkin sudah ada', user: null });
  }
});
app.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

// ========== DASHBOARD & LAPORAN ==========
function getData(search) {
  const like = `%${search}%`;
  const items = db.prepare(`
    SELECT i.*, c.nama AS kategori,
      COALESCE(SUM(s.jumlah),0) AS total_in,
      COALESCE(o.total,0) AS total_out
    FROM items i
    LEFT JOIN categories c ON i.kategori_id = c.id
    LEFT JOIN stock_in s ON s.item_id = i.id
    LEFT JOIN (SELECT item_id, SUM(jumlah) total FROM stock_out GROUP BY item_id) o ON o.item_id = i.id
    WHERE i.nama LIKE ? OR i.kode LIKE ?
    GROUP BY i.id ORDER BY i.nama
  `).all(like, like);
  const lowStock = items.filter(i => i.stok <= i.min_stok);
  const totals = {
    items: items.length,
    low: lowStock.length
  };

  const stockIn = db.prepare(`
    SELECT si.*, i.nama AS item, i.kode AS item_kode, sp.nama_perusahaan AS supplier
    FROM stock_in si JOIN items i ON i.id = si.item_id
    LEFT JOIN suppliers sp ON sp.id = si.supplier_id
    ORDER BY si.tanggal DESC, si.id DESC LIMIT 10
  `).all();
  const stockOut = db.prepare(`
    SELECT so.*, i.nama AS item, i.kode AS item_kode
    FROM stock_out so JOIN items i ON i.id = so.item_id
    ORDER BY so.tanggal DESC, so.id DESC LIMIT 10
  `).all();

  return { items, stockIn, stockOut, totals, lowStock, search };
}

// Data lengkap untuk dashboard (dipakai juga oleh halaman '/' dan flash-middleware)
function dashboardData() {
  const d = getData('');
  d.allIn = db.prepare('SELECT tanggal, jumlah FROM stock_in ORDER BY tanggal, id').all();
  d.allOut = db.prepare('SELECT tanggal, jumlah FROM stock_out ORDER BY tanggal, id').all();
  const sums = db.prepare(`
    SELECT (SELECT COALESCE(SUM(jumlah),0) FROM stock_in) AS sumIn,
           (SELECT COUNT(*) FROM stock_in) AS cIn,
           (SELECT COALESCE(SUM(jumlah),0) FROM stock_out) AS sumOut,
           (SELECT COUNT(*) FROM stock_out) AS cOut
  `).get();
  d.totals = { ...d.totals, sumIn: sums.sumIn, sumOut: sums.sumOut, txCount: sums.cIn + sums.cOut };
  d.byKategori = db.prepare(`
    SELECT COALESCE(c.nama, 'Tanpa Kategori') AS nama, SUM(i.stok) AS stok
    FROM items i LEFT JOIN categories c ON c.id = i.kategori_id
    GROUP BY COALESCE(c.nama, 'Tanpa Kategori') ORDER BY stok DESC LIMIT 7
  `).all();
  return d;
}

app.get('/dashboard', requireAuth, (req, res) => {
  layout(req, 'dashboard', res, 'dashboard', { ...dashboardData(), flash: { ok: req.query.ok || null, err: req.query.err || null } });
});
app.get('/laporan', requireAuth, (req, res) => {
  const items = getData(req.query.q || '');
  layout(req, 'laporan', res, 'laporan', items);
});

// ========== STOK ==========
function stokTransaksi(type, body) {
  const { item_id, jumlah } = body;
  const n = parseInt(jumlah, 10);
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(item_id);
  if (!item) return { error: 'Barang tidak ditemukan' };
  if (!n || n <= 0) return { error: 'Jumlah harus lebih dari 0' };
  if (type === 'out' && n > item.stok) return { error: `Stok tidak mencukupi (tersedia ${item.stok})` };

  const tx = db.transaction(() => {
    if (type === 'in') {
      db.prepare('INSERT INTO stock_in (item_id, supplier_id, sn, jumlah, keterangan, tanggal) VALUES (?,?,?,?,?,?)')
        .run(item_id, body.supplier_id || null, body.sn || null, n, body.keterangan || '', body.tanggal || new Date().toISOString().slice(0, 10));
      db.prepare('UPDATE items SET stok = stok + ? WHERE id = ?').run(n, item_id);
    } else {
      db.prepare('INSERT INTO stock_out (item_id, penerima, sn, jumlah, keterangan, tanggal) VALUES (?,?,?,?,?,?)')
        .run(item_id, body.penerima || '', body.sn || null, n, body.keterangan || '', body.tanggal || new Date().toISOString().slice(0, 10));
      db.prepare('UPDATE items SET stok = stok - ? WHERE id = ?').run(n, item_id);
    }
  });
  tx();
  return { ok: true };
}

app.post('/stok/masuk', requireAuth, (req, res) => {
  const r = stokTransaksi('in', req.body);
  if (r.error) { res.status(400).redirect(`?err=${encodeURIComponent('Stok masuk: ' + r.error)}`); return; }
  res.redirect('/dashboard?ok=Stok masuk berhasil dicatat');
});
app.post('/stok/keluar', requireAuth, (req, res) => {
  const r = stokTransaksi('out', req.body);
  if (r.error) { res.status(400).redirect(`?err=${encodeURIComponent('Stok keluar: ' + r.error)}`); return; }
  res.redirect('/dashboard?ok=Stok keluar berhasil dicatat');
});
app.get('/stok', requireAuth, (req, res) => {
  const d = getData('');
  d.stockIn = db.prepare(`
    SELECT si.*, i.nama AS item, i.kode AS item_kode, sp.nama_perusahaan AS supplier
    FROM stock_in si JOIN items i ON i.id = si.item_id
    LEFT JOIN suppliers sp ON sp.id = si.supplier_id
    ORDER BY si.tanggal DESC, si.id DESC
  `).all();
  d.stockOut = db.prepare(`
    SELECT so.*, i.nama AS item, i.kode AS item_kode
    FROM stock_out so JOIN items i ON i.id = so.item_id
    ORDER BY so.tanggal DESC, so.id DESC
  `).all();
  layout(req, 'stok', res, 'stok', {
    ...d,
    categories: db.prepare('SELECT * FROM categories ORDER BY nama').all(),
    suppliers: db.prepare('SELECT * FROM suppliers ORDER BY nama_perusahaan').all(),
    flash: { ok: req.query.ok || null, err: req.query.err || null }
  });
});

// ========== BARANG ==========
app.get('/barang', requireAuth, (req, res) => {
  const items = getData(req.query.q || '');
  layout(req, 'barang', res, 'barang', {
    ...items,
    categories: db.prepare('SELECT * FROM categories ORDER BY nama').all(),
    flash: { ok: req.query.ok || null, err: req.query.err || null }
  });
});
app.post('/barang', requireAuth, (req, res) => {
  const { kode, nama, kategori_id, satuan, sn, stok, min_stok, lokasi_rak } = req.body;
  if (!kode || !nama) { res.status(400).redirect(`/barang?err=${encodeURIComponent('Kode dan nama barang wajib diisi')}`); return; }
  try {
    db.prepare('INSERT INTO items (kode, nama, kategori_id, satuan, sn, stok, min_stok, lokasi_rak) VALUES (?,?,?,?,?,?,?,?)')
      .run(kode, nama, kategori_id || null, satuan, sn || null, parseInt(stok) || 0, parseInt(min_stok) || 0, lokasi_rak || '');
    res.redirect('/barang?ok=Barang berhasil ditambahkan');
  } catch (e) {
    res.status(400).redirect('/barang?err=' + encodeURIComponent(e.message.includes('UNIQUE') ? 'Kode barang sudah ada' : e.message));
  }
});
app.post('/barang/:id/edit', requireAuth, (req, res) => {
  const { nama, kategori_id, satuan, sn, min_stok, lokasi_rak } = req.body;
  db.prepare('UPDATE items SET nama=?, kategori_id=?, satuan=?, sn=?, min_stok=?, lokasi_rak=? WHERE id=?')
    .run(nama, kategori_id || null, satuan, sn || null, parseInt(min_stok) || 0, lokasi_rak || '', req.params.id);
  res.redirect('/barang?ok=Barang berhasil diperbarui');
});
app.post('/barang/:id/delete', requireAuth, (req, res) => {
  // Hapus transaksi terkait dulu (foreign key), lalu hapus barang
  const del = db.transaction(() => {
    db.prepare('DELETE FROM stock_in WHERE item_id = ?').run(req.params.id);
    db.prepare('DELETE FROM stock_out WHERE item_id = ?').run(req.params.id);
    db.prepare('DELETE FROM items WHERE id = ?').run(req.params.id);
  });
  del();
  res.redirect('/barang?ok=Barang dihapus beserta transaksi terkaitnya');
});

// ========== KATEGORI ==========
app.get('/kategori', requireAuth, (req, res) => {
  layout(req, 'kategori', res, 'kategori', {
    categories: db.prepare('SELECT c.*, (SELECT COUNT(*) FROM items i WHERE i.kategori_id=c.id) AS jml FROM categories c ORDER BY c.nama').all(),
    flash: { ok: req.query.ok || null, err: req.query.err || null }
  });
});
app.post('/kategori', requireAuth, (req, res) => {
  try {
    db.prepare('INSERT INTO categories (nama, deskripsi) VALUES (?,?)').run(req.body.nama, req.body.deskripsi || '');
    res.redirect('/kategori?ok=Kategori ditambahkan');
  } catch { res.status(400).redirect('/kategori?err=' + encodeURIComponent('Nama kategori sudah ada')); }
});
app.post('/kategori/:id/delete', requireAuth, (req, res) => {
  db.prepare('UPDATE items SET kategori_id = NULL WHERE kategori_id = ?').run(req.params.id);
  db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  res.redirect('/kategori?ok=Kategori dihapus');
});

// ========== SUPPLIER ==========
app.get('/supplier', requireAuth, (req, res) => {
  layout(req, 'supplier', res, 'supplier', {
    suppliers: db.prepare('SELECT sp.*, COUNT(si.id) AS jml FROM suppliers sp LEFT JOIN stock_in si ON si.supplier_id=sp.id GROUP BY sp.id ORDER BY sp.nama_perusahaan').all(),
    flash: { ok: req.query.ok || null, err: req.query.err || null }
  });
});
app.post('/supplier', requireAuth, (req, res) => {
  db.prepare('INSERT INTO suppliers (nama_perusahaan, kontak_person, telepon, email, alamat) VALUES (?,?,?,?,?)')
    .run(req.body.nama_perusahaan, req.body.kontak_person || '', req.body.telepon || '', req.body.email || '', req.body.alamat || '');
  res.redirect('/supplier?ok=Supplier ditambahkan');
});
app.post('/supplier/:id/delete', requireAuth, (req, res) => {
  db.prepare('UPDATE stock_in SET supplier_id = NULL WHERE supplier_id = ?').run(req.params.id);
  db.prepare('DELETE FROM suppliers WHERE id = ?').run(req.params.id);
  res.redirect('/supplier?ok=Supplier dihapus');
});

// Flash pesan di semua halaman utama
app.use(requireAuth, (req, res, next) => {
  if (req.query.ok || req.query.err) {
    layout(req, 'dashboard', res, 'dashboard', { ...dashboardData(), flash: { ok: req.query.ok || null, err: req.query.err || null } });
    return;
  }
  next();
});

app.listen(PORT, () => console.log(`GudangApp berjalan di http://localhost:${PORT}`));
