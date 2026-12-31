import { createBikeAssetLoader } from './bikeAssetLoader.js';
import { TAIL_MOUNT } from './gyroCamera.js';
// MotoGP Ducati: geometri motor khusus kelas, livery Marc khusus rider,
// ban Slick MotoGP dari folder shared. Rider fiksi memakai shader recolor.
import modelUrl from '../../bahan 3d/motogp/bikes/ducati/ducati.gltf?url';
import binaryUrl from '../../bahan 3d/motogp/bikes/ducati/chassis104.bin?url';
import liveryUrl from '../../bahan 3d/motogp/riders texture/marc marquez/Marc Marquez Bike.png?url';
import brakeUrl from '../../bahan 3d/motogp/bikes/ducati/texture/brake001_d.png?url';
import cockpitUrl from '../../bahan 3d/motogp/bikes/ducati/texture/cockpit001_d.png?url';
import chainUrl from '../../bahan 3d/motogp/bikes/ducati/texture/chain.png?url';
import mechanicsUrl from '../../bahan 3d/motogp/bikes/ducati/texture/mechanics001_d.png?url';
import rimUrl from '../../bahan 3d/motogp/bikes/ducati/texture/rim001_d.png?url';
import tyreUrl from '../../bahan 3d/shared/tyre/motogp/tyre001_001_d.png?url';

export const loadDucatiAsset = createBikeAssetLoader({
  name: 'DucatiMotor', modelUrl, binaryUrl, binaryName: 'chassis104.bin',
  textureUrls: { livery: liveryUrl, brake: brakeUrl, cockpit: cockpitUrl, chain: chainUrl, mechanics: mechanicsUrl, rim: rimUrl, tyre: tyreUrl },
  tyreMaterials: ['mat_tyre001_001'],
  // Ujung cowling belakang, ikut roll, suspensi, dan wheelie chassis.
  virtualSockets: { tail: TAIL_MOUNT.motogp },
});
