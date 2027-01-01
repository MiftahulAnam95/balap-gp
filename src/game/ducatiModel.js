import { createBikeAssetLoader } from './bikeAssetLoader.js';
import { TAIL_MOUNT } from './gyroCamera.js';
// Ducati Desmosedici Marc: rangka Ducati, livery asli #93, ban MotoGP shared.
import modelUrl from '../../bahan 3d/motogp/bikes/ducati/ducati.gltf?url';
import binaryUrl from '../../bahan 3d/motogp/bikes/ducati/chassis104.bin?url';
import liveryUrl from '../../bahan 3d/motogp/riders texture/Marc-Marquez/livery004_d.png?url';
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
  maxTextureSize: { livery: 2048, mechanics: 2048 },
  repeat: { cockpit: 't', chain: 's' },
  // Ujung cowling belakang, ikut roll, suspensi, dan wheelie chassis.
  virtualSockets: { tail: TAIL_MOUNT.motogp },
});
