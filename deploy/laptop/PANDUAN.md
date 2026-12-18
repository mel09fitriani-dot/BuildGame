# Menjalankan server SMART QUEST di laptop sendiri

Hasil akhirnya: alamat HTTPS tetap (misalnya `https://laptop-saya.xxxx.ts.net`) yang bisa dipakai HP siswa di mana saja, gratis, tanpa domain dan tanpa mengatur router.

**Syarat:** laptop harus menyala, tidak tidur (sleep), dan terhubung internet saat siswa memakai aplikasi. Aplikasi tetap bisa dipakai offline, poin baru diverifikasi saat server menyala.

## 1. Pasang Node.js (sekali saja)
Unduh **Node.js LTS versi 22 atau lebih baru** dari https://nodejs.org lalu pasang dengan pilihan bawaan.

## 2. Ambil kode
Unduh repo sebagai ZIP dari GitHub (tombol **Code → Download ZIP**) lalu ekstrak, atau `git clone` kalau Anda terbiasa.

## 3. Jalankan server
- **Windows** (buka PowerShell di folder hasil ekstrak):
  `powershell -ExecutionPolicy Bypass -File deploy\laptop\start-server.ps1`
- **Mac / Linux:** `bash deploy/laptop/start-server.sh`

Pertama kali, skrip meminta **username dan password admin** (minimal 12 karakter, buat yang panjang dan unik karena dashboard admin akan terbuka ke internet). Setelah itu skrip membuat rahasia penanda-tangan token, mengimpor soal, dan menyalakan server.
Biarkan jendela itu terbuka. Cek di browser laptop: http://localhost:8080/admin

Data ada di folder `data/` (database, rahasia, dan `backups/`). **Salin folder `data/backups` ke flashdisk atau cloud secara berkala.** Jangan bagikan `data/secret.txt`.

## 4. Buat alamat HTTPS dengan Tailscale Funnel
1. Daftar gratis di https://tailscale.com dan pasang aplikasinya di laptop, lalu login.
2. Buka terminal baru (PowerShell/Terminal) dan jalankan: `tailscale funnel 8080`
3. Kalau diminta mengaktifkan HTTPS atau Funnel, buka tautan yang ditampilkan dan setujui, lalu jalankan perintah lagi.
4. Tailscale menampilkan alamat seperti `https://nama-laptop.nama-tailnet.ts.net`. **Itulah alamat server Anda.** Alamat baru kadang butuh sampai 10 menit sebelum bisa dibuka.
5. Tes dari HP (pakai data seluler): buka `https://alamat-anda/health`, harus muncul `{"ok":true}`.

Biarkan perintah funnel tetap berjalan. Kalau laptop restart: nyalakan lagi server (langkah 3) dan `tailscale funnel 8080` (langkah 4). Alamatnya tidak berubah.

## 5. Siapkan akun dan pasang aplikasi
1. Buka `https://alamat-anda/admin`, login, tab **Students → Add student**: isi username, password, nama, kelas (SMP 9 atau SMA 11), nama wali.
2. Centang **Guardian informed & consents** hanya setelah wali benar-benar diberi tahu dan setuju. Tanpa itu siswa tidak bisa menukar hadiah.
3. Di tab **Settings** atur kurs, anggaran bulanan, dan batas per siswa.
4. Pasang APK di HP siswa. Di layar login isi **Server address** dengan alamat Tailscale tadi, lalu username dan password siswa. Login pertama butuh internet untuk mengunduh soal.

## Alur pembayaran hadiah
Siswa mengajukan, admin menekan **Approve**, admin **membayar sendiri** (tunai atau transfer manual), lalu menekan **Confirm payment** dan mengisi nomor referensi. Poin baru dipotong saat konfirmasi itu. Aplikasi tidak pernah memindahkan uang.

## Keamanan singkat
- Alamat Funnel bersifat publik, jadi dashboard admin bisa dijangkau dari internet. Password admin yang panjang wajib, dan setelah 5 kali salah login akun dikunci 5 menit.
- Jangan matikan server saat ada permintaan hadiah yang berstatus *approved* sebelum pembayaran dikonfirmasi.
- Menambah soal: tab **Questions** di dashboard (tempel/unggah JSON), atau ubah file di `content/questions/` lalu `npm run import-questions` di folder `server`.
