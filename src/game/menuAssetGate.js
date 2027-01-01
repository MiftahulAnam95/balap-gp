import { requireBikeAssets } from './bikeReadiness.js';

/** Kesiapan hanya berlaku untuk motor + rider yang sedang dipilih, bukan hasil
 * prefetch atau promise pilihan sebelumnya yang selesai belakangan. */
export function createMenuAssetGate(onChange) {
  let revision = 0;
  let status = { key: null, state: 'loading', error: null };
  const publish = (next) => {
    status = next;
    onChange(next);
  };
  return {
    get status() { return status; },
    readyFor(key) { return status.key === key && status.state === 'ready'; },
    watch(bike, key, name) {
      const current = ++revision;
      publish({ key, state: 'loading', error: null });
      // whenReady hanya menunjukkan unduhan selesai; requireBikeAssets juga
      // memverifikasi bahwa mesh motor, rider, dan peta kontak sudah terpasang.
      return requireBikeAssets(bike, name).then(
        () => {
          if (current === revision) publish({ key, state: 'ready', error: null });
        },
        (error) => {
          if (current === revision) publish({ key, state: 'error', error: error.message });
        },
      );
    },
    invalidate() {
      ++revision;
      status = { key: null, state: 'loading', error: null };
    },
  };
}
