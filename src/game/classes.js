/** Kelas yang tersedia untuk Time Attack dan Quick Race. */
export const RACING_CLASSES = ['motogp', 'moto2', 'moto3'];

export const normalizeClass = (id) => RACING_CLASSES.includes(id) ? id : 'motogp';
export const classLabel = (id) => ({ motogp: 'MotoGP', moto2: 'Moto2', moto3: 'Moto3' })[normalizeClass(id)];
export const machineLabel = (id) => ({ motogp: 'Ducati MotoGP', moto2: 'Kalex Moto2', moto3: 'Honda Moto3' })[normalizeClass(id)];
