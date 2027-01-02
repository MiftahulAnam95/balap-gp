# Audio Ducati: rekaman sumber disimpan, integrasi loop dibatalkan

Rekaman asli `sound/Ducati/mesin/Ducati_mesin_mono_515216640.mp3` dan `Ducati_mesin_stereo_915673052.mp3` serta 35 WAV di `sound/Ducati/efek/` **tetap utuh**. Berkas tersebut belum dipakai oleh game dan tidak diunduh saat bermain.

Percobaan terdahulu memotong MP3 menjadi loop mono 0,974 detik, lalu memutar potongan yang sama pada semua kelas motor dan rival dengan `playbackRate` kira-kira 0,25–1,4. Pada RPM rendah kecepatannya sekitar seperempat rekaman asli; ini mengubah pitch dan karakter suara, sementara loop pendek mengulang bagian yang sama terus-menerus. Setelah pengguna melaporkan hasilnya terdengar aneh, loop turunan dan pemuatannya **dihapus**, bukan dipoles tanpa uji dengar yang meyakinkan.

Game kini kembali ke graph WebAudio sebelum integrasi sampel: gelombang/harmonik kelas MotoGP V4, Moto2 triple, dan Moto3 single mengikuti RPM fisika, termasuk replay dan rival terdekat. Suara pindah gigi, quickshifter, ban, cuaca, mute, jeda, serta kamera tidak diubah. Aset sumber masih tersedia jika nanti akan dibuat solusi rekaman yang benar-benar diuji dengar dalam game pada perangkat sasaran. WAV efek bernama angka belum dipetakan karena fungsinya tidak diketahui.
