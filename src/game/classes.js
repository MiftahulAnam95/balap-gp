/** Kelas yang tersedia untuk Time Attack dan Quick Race. */
export const RACING_CLASSES = ['motogp', 'moto3'];

export const normalizeClass = (id) => id === 'moto3' ? 'moto3' : 'motogp';
export const classLabel = (id) => id === 'moto3' ? 'Moto3' : 'MotoGP';
