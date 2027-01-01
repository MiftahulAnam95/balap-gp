// Socket berada pada dudukan pendek di belakang/atas ujung cowling EKOR
// (+x = depan pada glTF). Lensa ditinggikan agar punggung rider tidak memenuhi
// seluruh layar; tidak memakai offset dunia yang tertinggal saat motor rebah.
export const TAIL_MOUNT = Object.freeze({
  motogp: Object.freeze([-1.14, 1.42, 0]),
  moto2: Object.freeze([-1.08, 1.36, 0]),
  moto3: Object.freeze([-1.03, 1.30, 0]),
});

/** Tempel posisi gyro pada motor, tetapi stabilkan roll horizon kamera. */
export function placeGyroCamera(camera, bike, sample, position, look) {
  const socket = bike.motorAsset?.sockets?.tail;
  if (socket) {
    // Socket adalah anak glTF motor yang ikut semua transform (yaw, lean,
    // suspensi, pitch dan wheelie), bukan posisi dunia yang ditebak dari sample.
    socket.getWorldPosition(position);
  } else {
    // Model belum dimuat: dudukan yang sama dalam ruang lokal chassis game.
    const [x, y, z] = TAIL_MOUNT[bike.classId] ?? TAIL_MOUNT.motogp;
    bike.chassis.localToWorld(position.set(-z, y, x));
  }
  const fx = Math.sin(sample.course), fz = Math.cos(sample.course);
  const shift = (sample.lean || 0) * 0.48;
  look.set(sample.x + fx * 10 - fz * shift, 0.84, sample.z + fz * 10 + fx * shift);
  camera.position.copy(position);
  camera.up.set(0, 1, 0); // kamera gyro melawan roll motor, bukan posisi tail-nya
  camera.lookAt(look);
}
