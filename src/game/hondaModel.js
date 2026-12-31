import { createBikeAssetLoader } from './bikeAssetLoader.js';
import { TAIL_MOUNT } from './gyroCamera.js';
// Moto3 Honda: livery Veda, tekstur mekanis Honda, ban Slick Moto3 bersama.
import modelUrl from '../../bahan 3d/moto3/bikes/honda/chassis301.gltf?url';
import binaryUrl from '../../bahan 3d/moto3/bikes/honda/chassis301.bin?url';
import liveryUrl from '../../bahan 3d/moto3/riders texture/veda pratama/Veda Pratam Bike.png?url';
import brakeUrl from '../../bahan 3d/moto3/bikes/honda/texture/brake001_d.png?url';
import cockpitUrl from '../../bahan 3d/moto3/bikes/honda/texture/cockpit001_d.png?url';
import mechanicsUrl from '../../bahan 3d/moto3/bikes/honda/texture/mechanics001_d.png?url';
import rimUrl from '../../bahan 3d/moto3/bikes/honda/texture/rim001_d.png?url';
import tyreUrl from '../../bahan 3d/shared/tyre/moto3/SlickTyre_000_d.png?url';

export const loadHondaAsset = createBikeAssetLoader({
  name: 'HondaMoto3', modelUrl, binaryUrl, binaryName: 'chassis301.bin',
  textureUrls: { livery: liveryUrl, brake: brakeUrl, cockpit: cockpitUrl, mechanics: mechanicsUrl, rim: rimUrl, tyre: tyreUrl },
  tyreMaterials: ['mat_BackTyre007_001', 'mat_FrontTyre007_001'],
  repeat: { livery: 's', cockpit: 't' }, // UV Honda di luar 0..1 (livery U 1..2, cockpit V 1..2)
  // Honda glTF tidak memiliki SOCKET_RIDER/FOOT. Pangkal pinggul diletakkan
  // di tengah-belakang jok Honda, bukan di tepi tangki: di posisi terlalu maju
  // dada/helm menabrak windscreen, sehingga solver justru menegakkan rider saat tuck.
  // +x pada aset = depan, -z = kiri; loadBikeAsset memutarnya ke sumbu game.
  virtualSockets: {
    rider: [-0.40, 0.86, 0],
    leftFoot: [-0.26, 0.46, -0.19],
    rightFoot: [-0.26, 0.46, 0.19],
    // Ujung ekor Honda x≈-0.84, y≈0.96 m; mount lensa di atas fairing.
    tail: TAIL_MOUNT.moto3,
  },
});
