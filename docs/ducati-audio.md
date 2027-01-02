# Suara mesin: sintesis dipertebal tanpa loop Ducati

Rekaman asli `sound/Ducati/mesin/Ducati_mesin_mono_515216640.mp3` dan `Ducati_mesin_stereo_915673052.mp3` serta 35 WAV di `sound/Ducati/efek/` **tetap utuh**. Berkas tersebut belum dipakai oleh game dan tidak diunduh saat bermain.

Percobaan terdahulu memotong MP3 menjadi loop mono 0,974 detik, lalu memutar potongan yang sama pada semua kelas motor dan rival dengan `playbackRate` kira-kira 0,25–1,4. Pada RPM rendah kecepatannya sekitar seperempat rekaman asli; ini mengubah pitch dan karakter suara, sementara loop pendek mengulang bagian yang sama terus-menerus. Setelah pengguna melaporkan hasilnya terdengar aneh, loop turunan dan pemuatannya **dihapus**, bukan dipoles tanpa uji dengar yang meyakinkan.

Game tetap memakai sintesis WebAudio per kelas: harmonik MotoGP V4, Moto2 triple, dan Moto3 single mengikuti RPM fisika, termasuk replay dan rival terdekat. Agar denyut mesin terdengar lebih berbobot, cabang band-pass mengambil sinyal dari **sintesis mesin yang sama**, bukan oscillator atau sampel baru. Frekuensi pusatnya bergerak di rentang 140–480 Hz mengikuti RPM dan Doppler; volume mengikuti gas, kelas, kamera, dan jarak rival. Gain dibatasi serta transisinya dihaluskan. Cabang pemain melewati quickshifter/cut dan master mute/jeda yang sama.

Penyesuaian ini menambah energi suara di rentang rendah-menengah, **bukan getaran fisik ponsel** dan bukan klaim bahwa hasilnya setara rekaman Ducati. Sebelum diputuskan sebagai karakter final, dengarkan sendiri di perangkat sasaran: idle, gas penuh, pindah gigi, kelas MotoGP/Moto2/Moto3, rival dekat/jauh, replay, dan mode senyap. Suara pindah gigi, ban, serta cuaca tidak diubah. WAV efek bernama angka belum dipetakan karena fungsinya tidak diketahui.
