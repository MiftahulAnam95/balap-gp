/** Preset visual untuk tiga kondisi balapan yang dipilih bersama sirkuit. */
export const RACE_CONDITIONS = Object.freeze({
  day: Object.freeze({
    label: 'Normal',
    sunDirection: [-0.52, 0.5, 0.62], sunColor: 0xffe6c4, sunIntensity: 3.5,
    skyLight: 0xbcd6f0, groundLight: 0x535b5b, fill: 0.37,
    horizon: 0xbfd3e2, zenith: [0.055, 0.19, 0.5],
    fog: 0.00052, environment: 0.58,
  }),
  wet: Object.freeze({
    label: 'Wet Race',
    sunDirection: [-0.52, 0.5, 0.62], sunColor: 0xc0ced9, sunIntensity: 1.2,
    skyLight: 0xb5c5d0, groundLight: 0x5f6c77, fill: 0.58,
    // Warna kabut dan celah di antara awan harus sama-sama kelam agar tidak
    // terlihat seperti langit cerah ketika hujan deras.
    horizon: 0x707d87, zenith: [0.085, 0.11, 0.14],
    fog: 0.00078, environment: 0.68,
  }),
  afternoon: Object.freeze({
    label: 'Afternoon Race',
    sunDirection: [0.82, 0.14, 0.48], sunColor: 0xffae70, sunIntensity: 3.15,
    skyLight: 0xe9bbac, groundLight: 0x514c63, fill: 0.4,
    horizon: 0xe8a67a, zenith: [0.055, 0.145, 0.32],
    fog: 0.00062, environment: 0.66,
  }),
});

export const normalizeCondition = (value) => Object.hasOwn(RACE_CONDITIONS, value) ? value : 'day';
export const raceModeLabel = (value) => RACE_CONDITIONS[normalizeCondition(value)].label;
export const raceSessionLabel = (value) => normalizeCondition(value) === 'day' ? 'Quick Race' : raceModeLabel(value);
