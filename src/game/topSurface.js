/**
 * Peta dada perlu upper envelope yang halus; untuk helm Arai Moto2/Moto3
 * envelope di luar windscreen justru dianggap tabrakan dan menegakkan kepala
 * saat tuck. Hal serupa terjadi pada helm Pedro di dekat kaca KTM: envelope
 * menambah kontak semu ~9 cm meskipun helm asli masih bebas dari motor.
 * Peta asli sudah didilatasi satu sel untuk menutupi mesh sebenarnya.
 * Rider MotoGP lainnya tetap memakai peta halus seperti sebelumnya.
 */
export function selectHelmetContactHeight(classId, surface, riderId = '') {
  if (!surface) return null;
  return (classId === 'moto2' || classId === 'moto3' || riderId === 'acosta') && surface.rawHeight
    ? surface.rawHeight : surface;
}

/**
 * Konservatif tetapi tidak bertebing: tinggi bagian luar tangki/kaca bisa berubah
 * puluhan cm di sisi panel dalam satu sel. Probe dada yang melewati tepi tersebut
 * akan tiba-tiba membutuhkan putaran punggung besar jika kita langsung memakai
 * ketinggian maksimum per sel. Perluas peta sebagai upper envelope kerucut 8 cm
 * (maksimal 0,6 cm perubahan tinggi tiap 1 cm samping) sehingga kontak dimulai
 * sebelum probe memasuki tepi panel, tanpa pernah lebih rendah dari mesh asli.
 * Sel yang jauh dari motor tetap kosong (-Infinity).
 */
export function softenTopSurface(top, nx, nz, cell, radius = 0.08, slope = 0.6) {
  const r = Math.ceil(radius / cell);
  const soft = new Float32Array(top.length);
  const offsets = [];
  for (let dz = -r; dz <= r; dz++)
    for (let dx = -r; dx <= r; dx++) {
      const d = Math.hypot(dx, dz) * cell;
      if (d <= radius + 1e-9) offsets.push({ dx, dz, falloff: d * slope });
    }
  for (let z = 0; z < nz; z++)
    for (let x = 0; x < nx; x++) {
      let height = top[z * nx + x];
      for (const { dx, dz, falloff } of offsets) {
        const xx = x + dx;
        const zz = z + dz;
        if (xx < 0 || xx >= nx || zz < 0 || zz >= nz) continue;
        height = Math.max(height, top[zz * nx + xx] - falloff);
      }
      soft[z * nx + x] = height;
    }
  return soft;
}
