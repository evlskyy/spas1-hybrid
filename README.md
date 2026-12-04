<p align="center">
  <a href="https://github.com/evlskyy/spas1-hybrid">
    <img src="./assets/spas1-mark.png" alt="Logo SPAS1" width="112">
  </a>
</p>

<h1 align="center">SPAS1 Hybrid</h1>

<p align="center">
  Jalur pengembangan terpisah dari SPAS1 v2 untuk aplikasi operasional multi-SPPG.
</p>

<p align="center">
  <a href="https://github.com/evlskyy/spas1-hybrid"><img src="https://img.shields.io/badge/Repository-spas1--hybrid-2563eb?style=for-the-badge" alt="Repository SPAS1 Hybrid"></a>
</p>

<p align="center">
  <a href="https://github.com/evlskyy/spas1-hybrid/stargazers"><img src="https://img.shields.io/github/stars/evlskyy/spas1-hybrid?style=social" alt="GitHub stars"></a>
  <a href="https://github.com/evlskyy/spas1-hybrid/network/members"><img src="https://img.shields.io/github/forks/evlskyy/spas1-hybrid?style=social" alt="GitHub forks"></a>
</p>

<p align="center">
  <strong>Cloudflare Pages</strong> · <strong>Supabase</strong> · <strong>HTML, CSS &amp; JavaScript</strong>
</p>

---

SPAS1 menyatukan alur menu dan gizi, stok logistik, absensi relawan, persiapan, distribusi, serta administrasi dalam satu aplikasi web. Halaman publik dan portal aplikasi disajikan melalui Cloudflare Pages, sementara autentikasi dan data operasional menggunakan Supabase.

> Repo ini dikembangkan terpisah dari `spas1-v2`. Fitur isolasi multi-SPPG, migrasi database, dan deployment hybrid.

## Fitur utama

- Perencanaan menu harian dan Bank Menu.
- Registrasi relawan, persetujuan admin, login, dan pencatatan absensi.
- Pendaftaran SPPG dengan pilihan wilayah berantai Provinsi → Kabupaten/Kota → Kecamatan.
- Pengelolaan logistik dapur dan stok.
- Modul persiapan, distribusi, anggaran, HACCP, serta poster AKG.
- Pengelolaan konten publik dan media situs.
- Assistant Sky menyusun jawaban dari kutipan panduan publik SPAS1 dan dapat memakai pencarian web Workers AI untuk informasi di luar panduan; tautan sumber yang dikembalikan model ditampilkan sebagai link. Ini pencarian web, bukan crawler yang memindai seluruh internet. Fungsi tidak mengakses database akun dan aplikasi tidak menyimpan chat; filter server menolak pola kredensial/data pribadi. Jangan masukkan username aktual, password, PIN, OTP, email, atau nomor telepon.
- Super Chat (Private) menyediakan koordinasi per SPPG untuk admin aktif dan SUPER SPAS1, dengan panel mengambang, pesan, lampiran, voice note, dan pratinjau peta sebelum lokasi dibagikan.
- Dialog sambutan menampilkan tujuh fitur utama dengan ikon; LIVE APP dan DEMO menampilkan pesan pop-up yang ditutup melalui tombol X.
- Halaman Testimoni publik menggabungkan kutipan tambahan yang dikelola SUPER ADMIN dengan testimoni yang ditulis sendiri oleh admin tiap SPPG. Testimoni SPPG otomatis tampil setelah organisasi aktif, email admin terverifikasi, dan persetujuan publikasi diberikan; admin SPPG dapat mencabut dan menghapus testimoni sendiri.
- Tutorial penggunaan yang diperbarui untuk layar ponsel, tampilan modul yang diselaraskan, serta halaman pemeliharaan.
- SUPER ADMIN dapat mengubah tampilan seluruh aplikasi melalui **Pengaturan → Tampilan & Font**. Selain SPAS1 bawaan, tersedia Candy Modern, Classic Linux, Classic Windows, Retro Browser, Liquid Glass, Material You, Terminal, Hand-drawn, Y2K Chrome, Bauhaus, Pixel Art, Aurora Gradient, dan Manga. Pilihan dapat dipratinjau lalu disimpan dengan tombol **Terapkan**. Mode terang/gelap dapat ditoggle terpisah; preferensi disimpan lokal di browser dan tidak mengubah tampilan pengguna lain.
- Mode tema tidak diterapkan ke hasil cetak: halaman cetak menggunakan kertas putih, teks standar, dan kartu About Skyy tidak ikut tercetak dari SUPER ADMIN.
- Kartu, border, latar, dan keterbacaan teks mengikuti preset di seluruh modul; halaman 404 responsif di ponsel. Kamera Absensi menampilkan dan menyimpan foto tanpa mirror, hanya tersedia melalui HTTPS/localhost dengan izin kamera browser.

## Arsitektur

Frontend merupakan situs statis yang disajikan melalui Cloudflare Pages. Supabase menyediakan autentikasi, database, penyimpanan, dan Edge Function untuk registrasi relawan. Backend Apps Script dan Spreadsheet versi sebelumnya tidak digunakan.

### Portal publik dan akses aplikasi

- `/` adalah landing page publik SPAS1.
- `/daftar-sppg/` menggunakan Edge Function `volunteer-registration`, data wilayah yang sama, dan verifikasi Cloudflare Turnstile untuk menyiapkan organisasi serta mengundang admin.
- Admin mengikuti tautan undangan melalui email untuk membuat password, lalu masuk melalui `/login/`. Setelah login berhasil, aplikasi berpindah ke `/app/#App`; `/masuk/` lama mengarah ke rute login yang baru.
- Rute `/app/` memindahkan pengguna yang belum memiliki sesi ke `/login/`, kecuali halaman informasi publik dan callback undangan/pemulihan. Pemeriksaan login di browser hanya mengatur alur tampilan; Supabase Auth, Edge Functions, dan RLS tetap menjadi batas keamanan untuk data dan operasi.
- PWA dibuka pada `/app/`; pengguna tanpa sesi diarahkan ke `/login/`. Rute aplikasi dan pendaftaran tidak dimasukkan ke indeks mesin pencari.
- Supabase Auth **URL Configuration → Redirect URLs** harus mengizinkan `https://spas1.my.id/app/` serta URL `/app/` untuk domain preview atau pengembangan yang digunakan; tautan undangan tetap diarahkan ke `/app/` agar callback pembuatan password dapat diproses.

### PWA dan penggunaan offline

Setelah perubahan PWA dipublikasikan di host HTTPS, pengguna dapat memasang SPAS1 dari browser. Di Android, gunakan menu browser **Install app** atau **Add to Home screen**. Di iPhone/iPad, buka menu **Bagikan** di Safari lalu pilih **Add to Home Screen**. PWA ini adalah aplikasi web yang dapat dipasang, bukan APK/IPA native, dan membuka portal aplikasi di `/app/`.

Service worker hanya menyimpan halaman informasi offline, manifest, dan ikon. Halaman aplikasi, sesi login, data Supabase, dan API tidak disimpan untuk penggunaan offline; koneksi internet tetap diperlukan untuk membuka modul dan menyinkronkan data.

Untuk menguji endpoint `/api/media` secara lokal, jalankan `npx wrangler pages dev dist --ip 127.0.0.1 --port 8788` dari folder proyek, lalu buka `http://127.0.0.1:8788`. VS Code Live Server hanya menyajikan file statis dan tidak menjalankan Cloudflare Pages Functions.

## Deployment dan konfigurasi

- Project produksi Cloudflare Pages: `spas1-hybrid`, production branch `main`, dengan domain `spas1.my.id` terhubung. Push ke `main` dapat menerbitkan perubahan ke produksi.
- Project Supabase produksi: `SPAS1-Hybrid`, branch `main`. Frontend di `app/index.html` dan `dist/app/index.html` menggunakan project ini; publishable key memang bersifat publik.
- **Super Chat** menyediakan percakapan privat per SPPG antara SUPER SPAS1 dan SUPER ADMIN SPPG yang membership serta organisasinya aktif. Inbox SUPER SPAS1 menyembunyikan isi pesan sampai thread dipilih, menampilkan status online hijau berdenyut (heartbeat 15 detik, offline setelah 60 detik), unread badge, dan tanda baca pada pesan. Pengguna dapat mengirim foto/dokumen hingga 25 MB, voice note hingga 30 menit (maksimum 50 MB), lokasi sekali atau lokasi live yang berhenti otomatis setelah 24 jam, menempel teks/gambar sebelum dikirim, menghapus pesan dari tampilan sendiri, atau menarik kiriman sendiri dalam 2 hari. Penarikan menampilkan penanda dan menghapus file lampiran dari Storage; hapus-untuk-saya berlaku juga untuk pesan peserta lain. Pengguna juga dapat memakai pengaturan notifikasi pribadi, arsip pribadi, dan ekspor ZIP transkrip beserta lampiran (batas ekspor 100 MB/10.000 pesan). Nada notifikasi dapat dipilih (termasuk file audio maksimal 5 MB/30 detik yang disimpan hanya di perangkat/browser). Backup Drive manual per percakapan memakai izin Google `drive.file`; setiap peserta menyimpan arsip ke akun Google Drive miliknya sendiri dan token akses hanya dipakai sementara di browser. Konfigurasikan Google Drive API dan OAuth Web client, lalu pasang client ID publik sebagai secret Supabase Edge Function `GOOGLE_DRIVE_OAUTH_CLIENT_ID`; izinkan JavaScript origins `https://spas1.my.id` dan `https://spas1-hybrid.pages.dev`. Saat layar persetujuan Google masih berstatus Testing, tambahkan akun pengguna sebagai test users. Lampiran chat disimpan pada bucket privat dan tautan unduh berumur pendek; pesan dan lampiran dihapus setelah 30 hari oleh job Supabase Cron per jam. Tabel chat hanya dapat diakses melalui Edge Function `admin-internal-chat`. Untuk project baru, jalankan berurutan `supabase/admin_internal_chat_migration.sql`, `supabase/admin_internal_chat_sppg_migration.sql`, `supabase/admin_internal_chat_presence_receipts_migration.sql`, `supabase/admin_internal_chat_media_migration.sql`, dan `supabase/admin_internal_chat_message_actions_migration.sql` melalui SQL Editor. Untuk project produksi yang sudah memakai chat dan menerapkan migrasi media, jalankan hanya `supabase/admin_internal_chat_message_actions_migration.sql`. Setelah migrasi berhasil, deploy `supabase functions deploy admin-internal-chat` dan publikasikan `app/index.html`, `dist/app/index.html`, serta aset `dist/assets/super-chat-doodle-wallpaper.jpg`. Pesan lama yang tenant asalnya tidak dapat dipastikan sengaja tidak dimasukkan ke thread baru. UI memuat paling banyak 100 pesan terakhir; ekspor mengambil hingga 10.000 pesan per percakapan.
- Pembaruan antarmuka Super Chat menampilkan chat sebagai panel mengambang, menyediakan kontrol pemutaran voice note dan pratinjau nada melalui **Coba suara**, serta menampilkan pratinjau peta dan tautan Google Maps sebelum pengiriman lokasi sekali atau live. Pengiriman lokasi memerlukan konfirmasi; akses mikrofon dan geolokasi tetap memerlukan izin browser.
- Menu SUPER SPAS1 → **Landing Page & Info Publik** mengelola pembaruan aplikasi global (draft, pratinjau, terbitkan, hapus), foto JPG/PNG/WebP, serta tautan video YouTube. Draft hanya dapat dibaca pengelola; publik hanya menerima konten Published. Urutan dan visibilitas section beranda dapat diatur di dalam dua grup layout responsif (konten utama dan footer), tanpa memindahkan elemen antargrup. Sebelum rilis, jalankan `supabase/super_spas1_public_site_migration.sql`, deploy ulang Edge Function `super-spas1`, dan publikasikan `app/index.html`, `dist/app/index.html`, serta `functions/api/media.js`. Operasi tulis dan unggah foto memerlukan klaim SUPER SPAS1 dan sesi 2FA yang tervalidasi di server.
- Pemeriksaan produksi pada 2 Desember 2026 mengonfirmasi `MAINTENANCE_MODE=false`, binding Workers AI `AI`, secret `TURNSTILE_SECRET_KEY`, dan `APP_ALLOWED_ORIGINS` yang mengizinkan domain produksi. Nilai secret tidak boleh dimasukkan ke kode atau Git.
- File Storage aplikasi diakses melalui proxy same-origin `/api/media`; bucket dan path dibatasi, autentikasi pengguna diteruskan ke Supabase, dan RLS tetap mengatur akses. Domain Supabase masih digunakan langsung untuk autentikasi dan database.
- Edge Function registrasi relawan memerlukan secret `TURNSTILE_SECRET_KEY` di Supabase. Jangan masukkan secret ini ke kode frontend atau commit ke Git.
- Support Sky menggunakan transfer bank dan DANA secara manual, tanpa payment gateway atau penyimpanan transaksi. Untuk menghapus tabel riwayat pembayaran dan rate limit Midtrans beserta seluruh isinya dari Supabase, tinjau lalu terapkan `supabase/support_sky_remove_midtrans.sql`. QR pembayaran belum ditampilkan sampai tersedia gambar QRIS statis resmi dari bank atau penyedia QRIS.
- 2FA Google Authenticator tersedia secara opsional hanya untuk admin SPPG yang membership dan organisasinya aktif. Pemeriksaan baca-saja produksi pada 2 Desember 2026 mengonfirmasi objek migrasi MFA dan nama Edge Function terkait tersedia; jangan jalankan ulang `supabase/account_mfa_totp_migration.sql` tanpa pemeriksaan status terbaru. Untuk project lain yang belum disiapkan, tinjau migrasi, aktifkan faktor TOTP pada pengaturan Authentication, lalu deploy `account-security`, `admin-account-auth`, `module-account-admin`, `sppg-testimonials`, dan `volunteer-registration` sebelum merilis aplikasi yang memakai fitur ini. Pastikan `APP_ALLOWED_ORIGINS` mencakup domain aplikasi. Fungsi `account-security` memvalidasi bearer token sendiri (`verify_jwt = false`); jangan menghapus pemeriksaan autentikasi di fungsi tersebut. RLS mewajibkan AAL2 untuk pengguna yang mengaktifkan 2FA. Pengguna harus menyimpan akses ke Google Authenticator; pemulihan faktor yang hilang memerlukan bantuan operator Supabase.
- Assistant Sky menggunakan Cloudflare Pages Function `functions/api/assistant-sky.js` dan Workers AI model `@cf/zai-org/glm-4.7-flash`; tidak memerlukan Azure, Supabase Function, migrasi SQL, atau API key tambahan. Di Cloudflare Dashboard, buka project Pages → **Settings → Bindings**, tambahkan binding **Workers AI** dengan nama variabel `AI`, lalu deploy ulang project. Fungsi meminta web search dengan konteks medium dan menampilkan hingga lima sitasi HTTPS yang diberikan model. Karena pertanyaan dapat dipakai untuk pencarian web, jangan masukkan informasi pribadi atau rahasia. Kuota, ketersediaan web search, dan biaya mengikuti ketentuan Cloudflare yang berlaku; jangan anggap pencarian web tanpa batas atau selalu gratis. Periksa [halaman model](https://developers.cloudflare.com/workers-ai/models/glm-4.7-flash/) dan [harga Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/). Fungsi tidak mengakses data akun, menolak pola kredensial/data pribadi, dan tidak mencatat isi chat. Jika binding tidak tersedia atau kuota habis, Assistant Sky menampilkan pesan kegagalan dan jawaban panduan lokal bila memungkinkan.
- Origin browser yang diizinkan diatur dengan `APP_ALLOWED_ORIGINS`. Edge Function testimoni bawaan mengizinkan `https://spas1-hybrid.pages.dev` dan `https://spas1.my.id`, lalu menambahkan origin khusus dari variabel tersebut. Origin localhost HTTP(S) juga diizinkan untuk pengembangan lokal; aksi terautentikasi tetap memerlukan sesi yang valid.
- Skema database dan Row Level Security (RLS) dijelaskan di `supabase_migration.sql`. Tinjau perubahan dan cadangkan data sebelum menerapkannya ke project lain.
- Akun login modul per relawan dikelola di SUPER AKSES → **Akun & Akses Modul**. Terapkan `supabase/module_account_access_migration.sql` setelah migrasi tenant dan skema operasional, lalu deploy Edge Function `module-account-admin`. Akun memakai username/password tersendiri dari SUPER ADMIN; relawan login dengan username singkat yang dipilih (misalnya `iamsky`), sedangkan akhiran `@module.spas1.local` hanya digunakan secara internal oleh Supabase Auth. SUPER ADMIN dapat memakai tombol **Masuk sebagai SUPER ADMIN** pada layar login modul atau membuka semua modul dengan sesi aktif, tanpa akun modul tambahan. Password diproses oleh Supabase Auth dan tidak disimpan dalam teks biasa.
- Login SUPER ADMIN mendukung username terpisah dari email pemulihan. Terapkan `supabase/admin_account_usernames_migration.sql`, lalu deploy `admin-account-auth`. Migrasi mengisi username awal dari bagian sebelum `@` dan tidak mengubah email Auth. Untuk mengganti username, admin masuk memakai email pemulihan yang sekarang dan password lama, lalu mengatur username baru di SUPER AKSES → **Pemulihan Akun**. Setelah itu username baru dan password yang sama dapat dipakai. Email tetap tidak berubah. Tautan lupa password dikirim ke email Auth terverifikasi; alamat internal `@admin.spas1.local` tidak dapat menerima email.

### Status Multi-SPPG

- Draf isolasi tenant ada di `supabase_multisppg_migration.sql`. Fungsi stok pada `supabase_migration.sql` bergantung pada helper yang dibuat oleh migrasi tersebut, jadi kedua migrasi harus dirilis sebagai satu perubahan terkoordinasi setelah semua tes dan backend siap.
- `supabase_stock_conversion_migration.sql` juga memerlukan helper tenant tersebut; jangan jalankan sendiri pada database lama.
- `supabase/staging_schema_baseline.sql` adalah snapshot skema `public` tanpa baris data untuk project staging yang benar-benar kosong. Jangan jalankan file ini pada project produksi, termasuk `SPAS1-Hybrid`.
- Catatan lama tentang bootstrap staging `SPAS1-Hybrid` sudah tidak berlaku: dashboard Supabase mengidentifikasi project tersebut sebagai produksi pada branch `main`. `supabase/staging_verify.sql` tetap merupakan pemeriksaan untuk skema staging dan bukan prosedur migrasi produksi.
- Impor menu dari Google Sheets dilakukan dari Bank Menu setelah login ke SPPG tujuan: klik **Unduh CSV Spreadsheet**, lalu **Impor Spreadsheet CSV** dan konfirmasi nama SPPG yang ditampilkan. Hanya baris kategori `Menu SPPG Sungai Pasir1 Meral` yang diimpor ke tenant aktif; baris yang sudah ada dilewati. Hari, gramasi, AKG, dan komponen kosong tidak direka. `supabase_bank_menu_sppg_import.sql` sudah deprecated dan tidak boleh dijalankan.
- `functions/api/regions.js` menyediakan proxy same-origin terbatas ke `wilayah.id` untuk pilihan wilayah pada pendaftaran SPPG. Kode dan nama wilayah disimpan terpisah dari direktori SPPG publik; RLS membatasi tabel wilayah ke admin SPPG terkait dan admin platform. Pemeriksaan baca-saja produksi pada 2 Desember 2026 mengonfirmasi tabel dan kolom wilayah tersedia; jangan jalankan ulang `supabase/sppg_region_migration.sql` tanpa pemeriksaan status terbaru.
- `supabase/sppg_onboarding_permissions_migration.sql` memberi hak CRUD hanya kepada `service_role` pada tabel yang dipakai Edge Function onboarding. Terapkan hanya jika log menunjukkan `permission denied`, setelah meninjau dampak dan memastikan project target.
- Pemeriksaan baca-saja produksi pada 2 Desember 2026 mengonfirmasi tabel dan fungsi testimoni tersedia. Jangan jalankan ulang `supabase/sppg_testimonials_migration.sql` tanpa pemeriksaan status terbaru. Edge Function `sppg-testimonials` memverifikasi admin dan membership aktif di server; pastikan `APP_ALLOWED_ORIGINS` mengizinkan origin aplikasi.
- Frontend, Supabase Auth, Turnstile, dan Workers AI dikonfigurasi untuk project produksi yang disebut di atas. Nilai rahasia hanya diperiksa melalui dashboard; jangan menyalin nilainya ke Git.
- Urutan baseline, `supabase_multisppg_migration.sql`, `supabase_migration.sql`, `supabase_stock_conversion_migration.sql`, `supabase/aboutsky_migration.sql`, `supabase/tenant_empty_defaults_migration.sql`, dan `supabase/module_account_access_migration.sql` hanya berlaku saat menyiapkan project staging baru yang kosong. Jangan jalankan urutan tersebut pada project produksi. Migrasi tenant-empty-defaults memeriksa membership, data operasional, dan file Storage tenant lama; migrasi berhenti tanpa menghapus tenant lama jika masih ada yang harus dipindahkan. Jangan jalankan `supabase_bank_menu_sppg_import.sql`; file tersebut sudah deprecated.
- Deploy fungsi dengan `supabase functions deploy module-account-admin` dan pastikan `APP_ALLOWED_ORIGINS` memuat origin aplikasi. Migrasi akses modul menolak login lama ber-role `module` yang belum dipetakan ke akun individual; buat akun staf melalui SUPER AKSES setelah fungsi dan migrasi aktif.
- Untuk mengaktifkan pemisahan username SUPER ADMIN, jalankan `supabase/admin_account_usernames_migration.sql` setelah skema/Auth admin tersedia, kemudian deploy `supabase functions deploy admin-account-auth`. Pastikan `APP_ALLOWED_ORIGINS` menyertakan origin Pages yang dipakai. Percobaan password dibatasi per identitas selama 15 menit. Jika email Auth lama berakhiran `@admin.spas1.local`, operator harus memverifikasi pemilik melalui kanal tepercaya sebelum mengubah email pemulihan; jangan menandai email baru terverifikasi tanpa konfirmasi pemilik.
- Produksi menggunakan Cloudflare Pages project `spas1-hybrid`, branch `main`, dan domain `spas1.my.id`. Pastikan `MAINTENANCE_MODE=false` dan binding Workers AI `AI` tersedia. Perubahan pada branch produksi dapat diterbitkan langsung; periksa `git status`, tes, serta staged diff sebelum push.

### AboutSky

Halaman Tentang Saya [iamSkyy](https://www.instagram.com/iamskyy/)


### Stok dan pemakaian dapur

- SUPER ADMIN atau staf yang diberi hak **Modul Stok** dapat mencatat pembelian dan pengeluaran gudang pada tab `Stok & Nota`, termasuk hari kerja, jumlah barang, snapshot stok, foto bukti bertanda waktu, dan lokasi. Modul logistik hanya menampilkan pembelian pada Senin–Jumat di minggu yang dipilih.
- Nota pembelian menyediakan nomor PO otomatis, katalog pemasok per SPPG, rincian subtotal/total, pencarian barcode, dan pemindai kamera jika browser mendukung `BarcodeDetector`. Barcode yang belum dikenal tetap dapat dimasukkan dengan mengisi rincian barang secara manual; scanner USB/manual juga bisa dipakai. **Data Transaksi Pembelian** mengelompokkan nota berdasarkan tanggal nota. Edit dan pembatalan mempertahankan jejak audit serta mengoreksi stok melalui transaksi pembalik, bukan menghapus riwayat.
- **Simpan & Cetak** menghasilkan invoice pembelian atau bukti keluar gudang dengan rincian barang, tanggal, pemasok/tujuan, lokasi, status, dan tanda tangan. Dari dialog cetak browser pilih printer atau **Save as PDF**. Nota pembelian dapat dicetak ulang dari arsip transaksi; bukti keluar gudang dapat dicetak ulang dari audit stok.
- Sebelum fitur ini dipakai, tinjau lalu terapkan `supabase/purchase_order_management_migration.sql` setelah `supabase_multisppg_migration.sql`, `supabase_migration.sql`, dan `supabase/module_account_access_migration.sql`. Migrasi menambah katalog pemasok, kolom barcode, nomor PO, dan RPC pembelian/edit yang memakai hak akses Modul Stok. Setelah migrasi berhasil, deploy frontend. Jangan jalankan file ini sebelum seluruh migrasi prasyarat selesai.
- Koki mencatat pemakaian harian dari setiap pengeluaran gudang. Sisa barang disimpan sebagai stok dapur dan tidak menambah stok gudang. Terapkan `supabase_migration.sql` terbaru sebelum menggunakan alur ini; migrasi tersebut membuat tabel pergerakan stok, pemakaian harian dapur, dan fungsi database terkait.
- `Pemakaian Koki` menyediakan folder simulasi berbasis Supabase untuk catatan satuan campuran (misalnya 1 dus = 12 bungkus), pemakaian dua satuan, perhitungan sisa ekuivalen, pengubahan nama folder, simpan/draf, penambahan bahan, dan penghapusan entri keliru. Setelah disimpan, formulir dikosongkan dan detail folder tujuan dibuka. Folder dapat digunakan lintas perangkat oleh pengguna yang sudah login.
- Draf demo yang hanya tersimpan di browser tetap tersedia dan dapat disalin ke Supabase melalui **Impor Draf Lokal Lama**. Pengembalian simulasi dicatat di tabel khusus demo stok dan tidak menambah stok gudang aktif. Alur `Stok & Nota` mencatat pergerakan stok nyata; batalkan pergerakan nyata melalui audit stok agar jejak audit tetap tersimpan. Terapkan `supabase_migration.sql` terbaru sebelum memakai folder simulasi cloud.

### Akuntan dan laporan

- Menu Akuntan menyediakan **Audit & Riwayat Transaksi Stok**, **Stok & Nota**, **Stok Opname**, **Transaksi Keuangan**, **Folder LPDH & LPJ**, **LPDH Harian**, dan **LPJ**. Menu ini berada di portal SUPER ADMIN; belum ada login Akuntan terpisah.
- **Stok Opname** menyimpan hitung fisik sebagai draft atau pengajuan. Persetujuan SUPER ADMIN menerapkan selisih stok secara atomik dan mencatat penyesuaian di audit stok; jika stok berubah sejak opname dibuat, persetujuan ditolak agar hitung ulang dilakukan.
- **Transaksi Keuangan** mencatat saldo awal, pemasukan, dan pengeluaran beserta kategori, uraian, metode/sumber, referensi, dan foto bukti di bucket privat. Transaksi masuk ke saldo hanya setelah disetujui; saldo dihitung dari saldo awal + pemasukan − pengeluaran dan pengeluaran tidak dapat disetujui jika saldo kurang. Perubahan, persetujuan, penolakan, dan penghapusan dapat ditinjau di riwayat audit; ekspor XLSX serta cetak/Save as PDF tersedia.
- **Hutang & Piutang** menghubungkan nota pembelian berstatus Cash/Lunas ke pengeluaran yang menunggu persetujuan, dan mencatat nota Hutang dari pembelian maupun Hutang Supplier secara manual. Pembayaran Hutang dan penerimaan Piutang memerlukan bukti serta persetujuan; saldo hanya berubah setelah persetujuan. Folder terpisah untuk Hutang Supplier dan Piutang tersimpan per SPPG, dapat dipilih saat mencatat, dan digunakan untuk menyaring daftar. Nota lama yang belum pernah dicatat tetap berstatus **Belum Dicatat** agar tidak dibukukan otomatis atau dihitung dua kali. Rincian Saldo Kronologis menampilkan saldo setelah setiap transaksi yang disetujui.
- Sebelum memakai kedua fitur, tinjau lalu jalankan `supabase/accounting_inventory_finance_migration.sql` setelah migrasi tenant, `supabase_migration.sql`, dan `supabase/module_account_access_migration.sql`. Migrasi menambah tabel tenant-scoped, RLS, RPC persetujuan, serta audit keuangan. Jika migrasi ini sudah diterapkan, jangan jalankan ulang; untuk integrasi Hutang/Piutang cukup jalankan migrasi tambahannya di bawah. Setelah berhasil, deploy frontend. Kredensial dan arsip AboutSky tidak terpengaruh.
- Sebelum mengaktifkan integrasi Hutang/Piutang, tinjau lalu jalankan `supabase/finance_obligations_and_purchase_payments_migration.sql` setelah `supabase/purchase_order_management_migration.sql` dan `supabase/accounting_inventory_finance_migration.sql` tersedia. Ini adalah migrasi tambahan; jangan jalankan ulang migrasi lama yang sudah diterapkan. Setelah migrasi tambahan berhasil, deploy frontend terbaru.
- Untuk mencatat Hutang Supplier manual dan memakai Folder Hutang/Piutang, jalankan `supabase/finance_obligation_folders_manual_payables_migration.sql` setelah migrasi integrasi Hutang/Piutang di atas. Migrasi ini menambah penyimpanan folder tenant-scoped serta RPC aman untuk membuat folder dan catatan Hutang/Piutang.
- Audit stok membandingkan jumlah masuk/keluar aktif berdasarkan satuan, tidak menghitung transaksi yang dibatalkan, dan menyediakan cetak A4 landscape berlatar putih tanpa overlay aplikasi. LPJ dicetak dalam beberapa halaman A4 landscape.
- LPDH Harian mencatat porsi penerima manfaat, belanja per kategori, bukti nota privat, saldo awal/top-up/akhir, serta nama penanggung jawab dan akuntan untuk cetak. Ekspor Excel, CSV, PDF, dan cetak tersedia. Terapkan `supabase_migration.sql` terbaru untuk membuat tabel laporan khusus admin, bucket nota privat, dan kolom nama tanda tangan.
- LPJ mendukung pengisian dan penyuntingan delapan lembar kerja, nama pribadi bawaan `Anonymous`, penyimpanan Supabase per tanggal, serta ekspor Excel/PDF dan cetak.
- **Folder LPDH & LPJ** mengelompokkan laporan berdasarkan tanggal menggunakan tabel Supabase yang sudah ada. Setiap folder membuka laporan LPDH/LPJ yang tersedia; bukti nota LPDH tetap berada di bucket privat. Penyimpanan laporan memperbarui arsip tanpa memerlukan tabel folder atau migrasi baru.
- LPDH dan LPJ mendukung gambar tanda tangan untuk cetak dan ekspor Excel/PDF. Tanda tangan ini bersifat visual, bukan tanda tangan elektronik berbasis sertifikat. Terapkan `supabase_migration.sql` terbaru untuk penyimpanan tanda tangan LPDH dan tabel LPJ khusus admin.

### Modul dan administrasi

- Pendaftaran SPPG memverifikasi Turnstile dan menyimpan permohonan berstatus menunggu. Akun SUPER SPAS1 dengan 2FA dapat meninjau permohonan melalui menu **Permohonan SPPG**; tenant baru diaktifkan dan undangan admin pertama dikirim hanya setelah disetujui. Penolakan mengirim pemberitahuan melalui Resend dan tidak membuat tenant; jika email gagal, permohonan dikembalikan ke status menunggu agar aman dicoba kembali. Sebelum deploy, atur secrets Edge Function `RESEND_API_KEY` dan `SPAS1_FROM_EMAIL` dengan alamat pengirim/domain yang sudah diverifikasi di Resend, lalu deploy fungsi `volunteer-registration` dan `super-spas1` serta publikasikan aset terbaru di Cloudflare Pages. Public signup Supabase tetap nonaktif; SMTP dan URL redirect undangan harus dikonfigurasi agar admin dapat membuat password. Relawan memilih SPPG aktif pada formulir dan akun menunggu persetujuan admin SPPG tersebut. Migrasi tenant-empty-defaults harus diterapkan sebelum alur ini dirilis.
- Sidebar SUPER ADMIN mengelompokkan **Laporan**, **Relawan**, **Akun & Akses Modul**, dan **Registrasi** di bawah **SUPER AKSES**, di atas menu **Akuntan**. Di **Akun & Akses Modul**, setiap relawan memiliki akun login terpisah dari SUPER ADMIN dan SUPER ADMIN dapat membatasi akses ke Modul Stok, Bank Menu, atau Persiapan & Distribusi. Hak akses dicek oleh Edge Function dan RLS, bukan hanya dengan menyembunyikan tampilan. Persetujuan pendaftaran SPPG dikelola terpisah oleh SUPER SPAS1; pengajuan registrasi relawan untuk SPPG aktif tetap dikelola admin SPPG melalui SUPER ADMIN. Tata letak cetak absensi dan relawan menggunakan halaman landscape dengan warna yang aman untuk dicetak.
- Setelah login SUPER ADMIN pertama kali di suatu browser, layar **Welcome to SUPER SPAS1** menanyakan peran seperti Kepala SPPG, Ahli Gizi, Akuntan, Aslap, Head Chef, dan Admin. Setelah itu animasi robot chibi neon dengan logo S SPAS1 menyapa pengguna. Jawaban hanya untuk hiburan, tidak mengubah hak akses dan tidak disimpan; penanda sekali tampil disimpan di local storage browser dan akan muncul lagi jika data browser dihapus.
- **SUPER GIZI** menyediakan kalkulator AKG per porsi. Masukkan berat bahan per porsi dan nilai zat gizi terverifikasi per 100 g; kalkulator menghitung energi, protein, lemak, karbohidrat, serat, vitamin A/C, kalsium, dan zat besi serta kontribusi kategori dan persentase terhadap target yang dapat diubah.
- Dasbor SUPER GIZI menampilkan diagram donat kontribusi energi, kartu makronutrien, progres target zat gizi, dan tiga kontribusi tertinggi. Cetak/PDF memakai tata letak ringkas berlatar putih. Target energi 2.150 kkal hanya contoh ilustratif, bukan target universal; operator harus menyediakan data komposisi bahan sendiri karena aplikasi tidak menyertakan database gizi.
- Data kalkulator disimpan di local storage browser/perangkat, bukan Supabase, sehingga hanya tersedia pada browser tersebut. Ekspor CSV dan cetak/PDF tersedia; tidak diperlukan migrasi database.
- **READ INFO PROJECT** memuat **Tutorial Penggunaan Aplikasi** berisi panduan halaman publik, absensi relawan, Bank Menu, logistik, persiapan/distribusi, SUPER ADMIN, Akuntan, ekspor, serta kendala akses dan data.
- Perubahan field pendaftaran relawan, ID/draf absensi, dan kontrol edit/hapus administrator memerlukan migrasi SQL yang sesuai serta Edge Function `volunteer-registration` versi terbaru sebelum frontend diperbarui. Profil relawan dinonaktifkan, bukan dihapus, agar riwayat absensi tetap terjaga.

### Mode pemeliharaan

Middleware Cloudflare Pages di `functions/_middleware.js` membaca variabel lingkungan `MAINTENANCE_MODE`. Saat pemeliharaan aktif, middleware menyajikan [`maintenance.html`](./maintenance.html) dengan HTTP 503 pada project Pages ini. Halaman menggunakan logo SPAS1 dan ilustrasi anak berlisensi yang disediakan di folder `assets/`.

Atur `MAINTENANCE_MODE` menjadi `false` pada environment produksi project Cloudflare Pages untuk menonaktifkan pemeliharaan. Atur menjadi `true` atau hapus variabel tersebut untuk mengaktifkannya. Deploy project setelah mengubah variabel agar pengaturan baru berlaku.

## Lisensi

Repository ini bukan open source. Penggunaan, penyalinan, modifikasi, atau distribusi kode memerlukan izin tertulis terlebih dahulu. Lihat [`LICENSE.md`](./LICENSE.md) atau hubungi [iamsky](mailto:hallosky@spas1.my.id) untuk meminta izin.

## Pengembang

- Penulis: **iamsky**
- Peran: Programmer; Full Stack Developer Android & iOS
- Foto profil: [Skyy (iamsky)](assets/skyyabout.jpeg)
- Repository: [evlskyy/spas1-hybrid](https://github.com/evlskyy/spas1-hybrid)
- GitHub: [evlskyy](https://github.com/evlskyy)
- Email: [hallosky@spas1.my.id](mailto:hallosky@spas1.my.id)
- Instagram: [@evlskyy](https://instagram.com/evlskyy)
- Trakteer: [Dukung project ini](https://teer.id/evlskyy)

© 2026 SPAS1 Project. Crafted.Sky with ❤️
