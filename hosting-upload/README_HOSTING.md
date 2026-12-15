# Roll Server — Panduan Upload ke https://mahika.mitraweb.it/serverol
Nama Folder Web di Hosting Anda: `serverol` (di dalam `public_html/` -> `public_html/serverol/`)

## Struktur Upload:
1. **`public_html/serverol/`** (Upload seluruh isi folder `public_html/serverol/` ke dalam folder **`public_html/serverol`** pada cPanel/DirectAdmin/FTP Anda):
   - `index.html`, `assets/`, `src/assets/images/` (tampilan Storefront & Admin Command Center)
   - `.htaccess` (sudah diset `RewriteBase /serverol/`)
   - `api/v1/*.php`, `api/storefront/index.php`, `api/admin/index.php`
   - `uploads/.htaccess` (folder bukti bayar & QRIS produk)
2. **`serverol_private/`** (Upload di LUAR `public_html`, sejajar dengan folder `public_html`):
   - `serverol_private/config/database.php` -> Isi `DB_NAME`, `DB_USER`, `DB_PASS`, dan secret HMAC Anda.
   - `serverol_private/cron/cron_maintenance.php`
   *(Jika akun hosting Anda hanya memberi akses ke dalam `public_html/serverol`, Anda juga bisa menaruhnya di `public_html/serverol/private/config/database.php` karena sudah dilindungi `private/.htaccess`).*
3. **`database/schema.sql`**:
   - Buat database MySQL baru di cPanel/DirectAdmin, lalu import `database/schema.sql` lewat phpMyAdmin (sudah termasuk 7 paket rol kuota & Unlimited 1 Bln, 3 Bln, 5 Bln, 1 Thn serta akun Super Admin `admin@mahika.id`).
4. **Cron Job Harian (02:00 WIB / 19:00 UTC)**:
   - `0 19 * * * /usr/bin/php /home/USER_ANDA/serverol_private/cron/cron_maintenance.php >/dev/null 2>&1`
5. **Login Admin Command Center**:
   - Buka `https://mahika.mitraweb.it/serverol`, klik tombol **Admin**, lalu masuk menggunakan email `admin@mahika.id`.
