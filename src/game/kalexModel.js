import { createBikeAssetLoader } from './bikeAssetLoader.js';
import { TAIL_MOUNT } from './gyroCamera.js';
// Moto2 Kalex: geometri/komponen asli kelas ini dan livery #64 Mario Aji.
// Tidak ada atlas ban Moto2 di bahan 3d; slick Pirelli dari aset bersama Moto3.
import modelUrl from '../../bahan 3d/moto2/kalex/chassis201.gltf?url';
import binaryUrl from '../../bahan 3d/moto2/kalex/chassis201.bin?url';
import liveryUrl from '../../bahan 3d/moto2/riders texture/Mario-Aji/livery009_d.png?url';
import brakeUrl from '../../bahan 3d/moto2/kalex/texture/brake001_d.png?url';
import cockpitUrl from '../../bahan 3d/moto2/kalex/texture/cockpit001_d.png?url';
import mechanicsUrl from '../../bahan 3d/moto2/kalex/texture/mechanics001_d.png?url';
import rimUrl from '../../bahan 3d/moto2/kalex/texture/rim001_d.png?url';
import tyreUrl from '../../bahan 3d/shared/tyre/moto3/SlickTyre_000_d.png?url';

export const loadKalexAsset = createBikeAssetLoader({
  name: 'KalexMoto2', modelUrl, binaryUrl, binaryName: 'chassis201.bin',
  textureUrls: { livery: liveryUrl, brake: brakeUrl, cockpit: cockpitUrl, mechanics: mechanicsUrl, rim: rimUrl, tyre: tyreUrl },
  tyreMaterials: ['mat_BackTyre004_001', 'mat_FrontTyre004_001'],
  // Fairing dan kokpit Kalex memakai halaman UV kedua, sama seperti Honda.
  repeat: { livery: 's', cockpit: 't' },
  // Kalex tidak memiliki SOCKET_RIDER/FOOT. Titik ini berasal dari jok dan
  // footpeg Kalex (x depan, y atas, z kiri/kanan dalam koordinat glTF),
  // bukan dari Ducati; tangan memakai bone grip asli Kalex yang ikut setang.
  virtualSockets: {
    rider: [-0.38, 0.94, 0],
    leftFoot: [-0.31, 0.52, -0.215],
    rightFoot: [-0.31, 0.52, 0.215],
    tail: TAIL_MOUNT.moto2,
  },
});
