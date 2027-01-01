import { createBikeAssetLoader } from './bikeAssetLoader.js';
import { loadDucatiAsset } from './ducatiModel.js';
import { TAIL_MOUNT } from './gyroCamera.js';

// Semua motor MotoGP memakai ban/tekstur rantai bersama saat atlas khusus
// pabrikan tidak tersedia. Fairing dan komponen lain tetap dari motor masing-masing.
import chainUrl from '../../bahan 3d/motogp/bikes/ducati/texture/chain.png?url';
import tyreUrl from '../../bahan 3d/shared/tyre/motogp/tyre001_001_d.png?url';

import yamahaModelUrl from '../../bahan 3d/motogp/bikes/yamaha/chassis103.gltf?url';
import yamahaBinaryUrl from '../../bahan 3d/motogp/bikes/yamaha/chassis103.bin?url';
import fabioLiveryUrl from '../../bahan 3d/motogp/riders texture/Fabio-Quartararo/livery001_d.png?url';
import yamahaBrakeUrl from '../../bahan 3d/motogp/bikes/yamaha/texture/brake001_d.png?url';
import yamahaCockpitUrl from '../../bahan 3d/motogp/bikes/yamaha/texture/cockpit001_d.png?url';
import yamahaMechanicsUrl from '../../bahan 3d/motogp/bikes/yamaha/texture/mechanics001_d.png?url';
import yamahaRimUrl from '../../bahan 3d/motogp/bikes/yamaha/texture/rim001_d.png?url';

import hondaModelUrl from '../../bahan 3d/motogp/bikes/honda/chassis102.gltf?url';
import hondaBinaryUrl from '../../bahan 3d/motogp/bikes/honda/chassis102.bin?url';
import joanLiveryUrl from '../../bahan 3d/motogp/riders texture/Joan-Mir/livery001_d.png?url';
import hondaBrakeUrl from '../../bahan 3d/motogp/bikes/honda/texture/brake001_d.png?url';
import hondaCockpitUrl from '../../bahan 3d/motogp/bikes/honda/texture/cockpit001_d.png?url';
import hondaMechanicsUrl from '../../bahan 3d/motogp/bikes/honda/texture/mechanics001_d.png?url';
import hondaRimUrl from '../../bahan 3d/motogp/bikes/honda/texture/rim001_d.png?url';

import apriliaModelUrl from '../../bahan 3d/motogp/bikes/aprilia/chassis105.gltf?url';
import apriliaBinaryUrl from '../../bahan 3d/motogp/bikes/aprilia/chassis105.bin?url';
import marcoLiveryUrl from '../../bahan 3d/motogp/riders texture/Marco-Bezzecchi/livery002_d.png?url';
import apriliaBrakeUrl from '../../bahan 3d/motogp/bikes/aprilia/brake001_d.png?url';
import apriliaCockpitUrl from '../../bahan 3d/motogp/bikes/aprilia/cockpit001_d.png?url';
import apriliaMechanicsUrl from '../../bahan 3d/motogp/bikes/aprilia/mechanics001_d.png?url';
import apriliaRimUrl from '../../bahan 3d/motogp/bikes/aprilia/rim001_d.png?url';

import ktmModelUrl from '../../bahan 3d/motogp/bikes/ktm/chassis108.gltf?url';
import ktmBinaryUrl from '../../bahan 3d/motogp/bikes/ktm/chassis108.bin?url';
import pedroLiveryUrl from '../../bahan 3d/motogp/riders texture/Pedro-Acosta/livery002_d.png?url';
import ktmBrakeUrl from '../../bahan 3d/motogp/bikes/ktm/texture/brake001_d.png?url';
import ktmCockpitUrl from '../../bahan 3d/motogp/bikes/ktm/texture/cockpit001_d.png?url';
import ktmMechanicsUrl from '../../bahan 3d/motogp/bikes/ktm/texture/mechanics001_d.png?url';
import ktmRimUrl from '../../bahan 3d/motogp/bikes/ktm/texture/rim001_d.png?url';

const base = {
  tyreMaterials: ['mat_tyre001_001'],
  maxTextureSize: { livery: 2048, mechanics: 2048 },
};
const loadYamahaAsset = createBikeAssetLoader({
  ...base, name: 'YamahaMotoGP', modelUrl: yamahaModelUrl, binaryUrl: yamahaBinaryUrl, binaryName: 'chassis103.bin',
  textureUrls: { livery: fabioLiveryUrl, brake: yamahaBrakeUrl, cockpit: yamahaCockpitUrl, mechanics: yamahaMechanicsUrl, rim: yamahaRimUrl, chain: chainUrl, tyre: tyreUrl },
  // Yamaha mempunyai livery & beberapa komponen mekanis di halaman UV kedua.
  repeat: { livery: 's', cockpit: 't', mechanics: 's', chain: 's' },
  virtualSockets: { tail: TAIL_MOUNT.motogp },
});

const loadHondaMotoGPAsset = createBikeAssetLoader({
  ...base, name: 'HondaMotoGP', modelUrl: hondaModelUrl, binaryUrl: hondaBinaryUrl, binaryName: 'chassis102.bin',
  textureUrls: { livery: joanLiveryUrl, brake: hondaBrakeUrl, cockpit: hondaCockpitUrl, mechanics: hondaMechanicsUrl, rim: hondaRimUrl, chain: chainUrl, tyre: tyreUrl },
  repeat: { livery: 's', cockpit: 't', chain: 's' },
  // Honda MotoGP tidak menyediakan socket jok atau pijakan; grip berasal dari bone asli.
  virtualSockets: { rider: [-0.32, 0.945, 0], leftFoot: [-0.33, 0.555, -0.22], rightFoot: [-0.33, 0.555, 0.22], tail: TAIL_MOUNT.motogp },
});

const loadApriliaAsset = createBikeAssetLoader({
  ...base, name: 'ApriliaMotoGP', modelUrl: apriliaModelUrl, binaryUrl: apriliaBinaryUrl, binaryName: 'chassis105.bin',
  textureUrls: { livery: marcoLiveryUrl, brake: apriliaBrakeUrl, cockpit: apriliaCockpitUrl, mechanics: apriliaMechanicsUrl, rim: apriliaRimUrl, chain: chainUrl, tyre: tyreUrl },
  repeat: { livery: 's', cockpit: 't', chain: 's' },
  virtualSockets: { rider: [-0.31, 0.95, 0], leftFoot: [-0.33, 0.55, -0.22], rightFoot: [-0.33, 0.55, 0.22], tail: TAIL_MOUNT.motogp },
});

const loadKTMAsset = createBikeAssetLoader({
  ...base, name: 'KTMMotoGP', modelUrl: ktmModelUrl, binaryUrl: ktmBinaryUrl, binaryName: 'chassis108.bin',
  textureUrls: { livery: pedroLiveryUrl, brake: ktmBrakeUrl, cockpit: ktmCockpitUrl, mechanics: ktmMechanicsUrl, rim: ktmRimUrl, chain: chainUrl, tyre: tyreUrl },
  repeat: { livery: 's', cockpit: 't', chain: 's' },
  virtualSockets: { rider: [-0.32, 0.96, 0], leftFoot: [-0.32, 0.54, -0.22], rightFoot: [-0.32, 0.54, 0.22], tail: TAIL_MOUNT.motogp },
});

const LOADERS = { ducati: loadDucatiAsset, yamaha: loadYamahaAsset, honda: loadHondaMotoGPAsset, aprilia: loadApriliaAsset, ktm: loadKTMAsset };

/** Semua peserta balapan memiliki motornya sendiri, juga saat berganti fokus replay. */
export function loadMotoGPAsset(bike) {
  const loader = LOADERS[bike];
  if (!loader) throw new Error(`Motor MotoGP tidak dikenal: ${bike}`);
  return loader();
}

/** Hangatkan binary/atlas motor lain selama pemain memilih rider di menu. */
export function preloadMotoGPAsset(bike) {
  const loader = LOADERS[bike];
  if (!loader) throw new Error(`Motor MotoGP tidak dikenal: ${bike}`);
  return loader.preload();
}
