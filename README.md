# Full Page Screenshot

1. Ekstrak ZIP jika mengunduh arsip.
2. Buka `chrome://extensions` di Chrome 140 atau lebih baru.
3. Aktifkan **Developer mode**, klik **Load unpacked**, lalu pilih folder yang berisi `manifest.json`.
4. Buka halaman HTTP atau HTTPS dan klik **Full Page Screenshot** di toolbar atau menu Extensions.
5. Pertahankan tab itu tetap aktif selama pengambilan. PNG mengikuti pengaturan unduhan Chrome.

Setiap tangkapan berhasil menghasilkan satu PNG. Untuk halaman besar, ekstensi menurunkan resolusi secara proporsional agar seluruh
halaman tetap muat dalam satu gambar. Tangkapan yang sudah muat tetap memakai resolusi asli.

Tanda ✓ berarti PNG sudah dikirim ke pengelola unduhan Chrome. Buka `chrome://downloads` untuk melihat status penyimpanan.
Arahkan kursor ke ikon untuk melihat ukuran gambar jika resolusinya diturunkan, atau penyebab jika muncul !.
Berpindah tab sebelum pengambilan selesai akan membatalkan tangkapan.

Ekstensi menggulir dokumen utama atau panel utama pada dashboard dengan halaman tetap, menyusun gambar di memori,
lalu mengembalikan posisi gulir. Semua pemrosesan lokal.
Izin akses halaman diberikan saat ikon diklik. Izin Downloads dipakai untuk menyimpan PNG.

Halaman internal Chrome dan Chrome Web Store dibatasi Chrome. Pada dashboard dengan halaman tetap, ekstensi mengikuti satu panel gulir
vertikal utama. Panel kecil atau tabel dengan gulir sendiri tertangkap pada posisi gulirnya saat itu.
Selama tangkapan beberapa layar, elemen tetap disembunyikan sementara dan elemen sticky mengikuti alur halaman agar konten tidak tertutup.
Navigasi tetap di atas atau di sisi halaman dan panel utama dipertahankan pada bagian pertama gambar.
Scrollbar disembunyikan sementara selama pengambilan.
Pada zoom pecahan, ekstensi memakai ukuran gambar viewport dari Chrome untuk menyusun potongan.
Area di luar panel gulir utama bisa berulang. Konten lazy-load atau infinite scroll bisa belum termuat.
PNG dibatasi hingga 32.767 piksel per sisi dan 40 juta piksel total.
