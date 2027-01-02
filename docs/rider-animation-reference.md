# Audit referensi animasi rider

`rider animation/` berasal dari aset referensi dan tidak diubah oleh implementasi ini. Pemeriksaan biner: semua `.anm` yang tersedia mempunyai 79 track per section (quaternion + translasi), nilai hingga valid, dan ukuran sesuai jumlah key yang dinyatakan. **Indeks key adalah urutan pose, bukan detik/FPS**; header tidak menyediakan timeline playback yang dapat diandalkan.

| File | Section × jumlah key | Peran dalam game |
| --- | --- | --- |
| `leaning.anm` | `leaning` 41; `headlean` 41 (key sama) | Dasar retarget punggung/pelvis; kurva panggul ±21,1 cm dan lift tengah ~2,6 cm saat pindah sisi; pole lutut memandu IK tanpa mengganti target footpeg. |
| `leaning_braking.anm` | `leaning braking` 41; `headlean braking` 41 (key sama) | Variasi retarget badan/lateral saat envelope rem aktif; pelvis samping hanya ±8,8 cm. Pergeseran vertikal dan pole lututnya **tidak** menggantikan solver jok/kaki. |
| `leaning_accelerating.anm` | `leaning accelerating` 44; `headlean accelerating` 44 (key sama) | Variasi badan/lateral sewaktu tuck bergas dan badan masih miring; key tengah di 21,5, diinterpolasi. Dilepas sebelum helm melintasi bibir windscreen pada pickup. |
| `leaning standing.anm` | `leaning standing` 21; `headlean standing` 2 | Pose badan tegak dengan gerak utama pada root. Wheelie/stand di game memakai sudut roda dan IK peg/grip, bukan memutar root statis klip ini. |
| `foot_start.anm` | Enam section `right/left/both foot start/stop`, masing-masing 1 | Referensi pose kaki grid, bukan animasi berdurasi; fase kaki start game sudah ditentukan oleh gerak dan waktu start yang teruji. |
| `rider_controls.anm` | `throttle` 5 | Referensi bukaan grip; game memakai throttle fisika untuk grip kanan dan IK tangan ke socket motor. |
| `dangling_left.anm`, `dangling_right.anm` | Masing-masing 1 pose | Pose menggantung kaki; tidak dipaksakan saat hang-off, karena kedua boot tetap harus bertumpu pada peg saat menikung. |
| `rider_look_back_left.anm` | `lookBack left`, `lookBack left stop`: masing-masing 1 | Bukan kurva transisi sudut belok; game belum mempunyai aksi menoleh ke belakang terpisah. |
| `rider_look_back_right.anm` | `lookBack right` 1 | Sama seperti di atas. |
| `rider_push.anm` | `push forwards` 45; `push backwards` 45 | Gerakan mendorong motor, di luar keadaan berkendara yang diproses layer lean. |
| `rider_fall.anm` | `detach left` 42; satu key perantara; `detach right` 42 | Terlepas/jatuh, tidak boleh dipakai untuk pose menikung/IK saat masih di atas motor. |
| `rider_slide_stop.anm` | `slide stop` 51 | Gerak meluncur sesudah jatuh, bukan transisi belok normal. |
| `rider_stand.anm` | `profile menu idle` 1 | Pose menu satu key; menu game sudah memakai rig panggung berskala dan IK tersendiri. |

`Marquez.ini` menandai rider `Marquez`, `modern type 1`, `code = 0`; ini bukan timeline animasi. `gfx.cfg` mendaftarkan klip-klip di atas, tetapi juga menyebut **file yang tidak ada** (`rider2finger.anm`, `raise_arm.anm`, `gesture_two_fingers.anm`, `look_l.anm`, `look_r.anm`). Karena itu loader hanya mengimpor tiga profil leaning yang tersedia; setiap profil opsional, dan kegagalan memuatnya tidak mematikan pose prosedural. Format `.anm` aksi lain memiliki section dan jumlah key berbeda sehingga parser tikungan sengaja menolaknya.

Transisi pindah sisi ditentukan kecepatan pinggul/intent setir yang sudah ada, bukan durasi key sumber. Solvers jok, dada/helm, tangan, boots, replay seek, dan fisika motor tetap menguasai kontak serta arah balap.

**Jangan hapus folder ini saat ini:** `src/game/riderAssets.js` masih mengimpor `leaning.anm`, `leaning_braking.anm`, dan `leaning_accelerating.anm` dari `rider animation/`; tes animasi dan transfer arah juga membacanya. Folder referensi tidak diedit. File lain boleh ditinjau untuk pembersihan tersendiri hanya setelah seluruh dependensi dan dokumentasi diaudit lagi.
