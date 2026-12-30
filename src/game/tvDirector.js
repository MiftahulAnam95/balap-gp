/**
 * "Sutradara" kamera TV: memeriksa daftar cut dari buildTvEdit() terhadap posisi rider yang
 * sebenarnya (sudah diketahui dari rekaman) dan memperbaiki setiap shot yang rider-nya akan
 * tertutup pembatas:
 *  1. kamera yang sama dinaikkan sedikit (tinggi tetap sepanjang shot, tidak bergerak di tengah);
 *  2. bila masih tertutup, pindah lebih awal ke kamera lain yang melihat rider dengan jelas;
 *  3. bila tidak ada satu pun, pasang crane sementara di dekat lintasan.
 */

const SAMPLE = 0.12; // dtk antar pemeriksaan
const LIFTS = [0, 0.8, 1.6, 2.4, 3.8, 5.2]; // m tambahan tinggi yang dicoba
const SOFT_LIFT = 2.4; // kamera pilihan awal boleh naik sebanyak ini sebelum diganti
const MAX_LIFT = 5.2;
const MIN_SHOT = 1.4; // dtk
const NEAR = 130; // m, kamera pengganti tidak boleh lebih jauh dari ini
const KEEP = 240; // m, batas jarak untuk kamera pilihan awal

/**
 * @param {{shots:{from:number,cam:number}[], cams:object[], duration:number,
 *   positionAt:(t:number)=>{x:number,z:number}, sight:import('./sightline.js').Sightline}} input
 * @returns {{from:number, cam:number, view:object, lift:number}[]}
 */
export function keepRiderVisible({ shots, cams, duration, positionAt, sight }) {
  const out = [];
  let cranes = 0;

  const sees = (view, lift, p) => sight.sees(view.x, view.y + lift, view.z, p.x, p.z);

  /** Sampai kapan `view` terus melihat rider sejak `from`, dan berapa tinggi tambahan yang perlu. */
  const reach = (view, from, to, maxLift, maxDist) => {
    let level = 0;
    for (let t = from; ; t = Math.min(to, t + SAMPLE)) {
      const p = positionAt(t);
      if (Math.hypot(view.x - p.x, view.z - p.z) > maxDist) return { until: t, lift: LIFTS[level] };
      let next = level;
      while (!sees(view, LIFTS[next], p)) {
        next++;
        if (next >= LIFTS.length || LIFTS[next] > maxLift) return { until: t, lift: LIFTS[level] };
      }
      level = next;
      if (t >= to) return { until: to, lift: LIFTS[level] };
    }
  };

  const push = (from, cam, view, lift) => {
    const last = out[out.length - 1];
    // Kamera yang sama = satu shot: pakai tinggi terbesar untuk seluruhnya, jangan meloncat.
    if (last && last.view === view) last.lift = Math.max(last.lift, lift);
    else out.push({ from, cam, view, lift });
  };

  const pick = (t, avoid) => {
    const horizon = Math.min(duration, t + 6);
    const need = Math.min(MIN_SHOT, horizon - t);
    const here = positionAt(t);
    let best = null;
    let bestScore = -Infinity;
    cams.forEach((view, cam) => {
      if (view === avoid || Math.hypot(view.x - here.x, view.z - here.z) > NEAR) return;
      const r = reach(view, t, horizon, MAX_LIFT, NEAR);
      const span = r.until - t;
      if (span < need - 1e-6) return;
      const mid = positionAt(t + span / 2);
      const score =
        Math.min(span, 5) * 2 - r.lift * 0.5 - Math.max(0, Math.hypot(view.x - mid.x, view.z - mid.z) - 55) * 0.06;
      if (score > bestScore) {
        bestScore = score;
        best = { cam, view, lift: r.lift, until: r.until };
      }
    });
    return best ?? crane(t);
  };

  const crane = (t) => {
    const a = positionAt(Math.min(duration, t + 0.9));
    const b = positionAt(Math.min(duration, t + 1.3));
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len;
    const end = Math.min(duration, t + 3);
    let fallback = null;
    for (const [offset, height] of [[11, 5.5], [9, 8], [6, 12], [0, 22]]) {
      for (const side of [1, -1]) {
        const view = { x: a.x + nx * offset * side, y: height, z: a.z + nz * offset * side, kind: 'CRANE CAM', fovBias: 1 };
        const r = reach(view, t, end, MAX_LIFT, KEEP);
        const shot = { cam: -2 - cranes, view, lift: r.lift, until: r.until };
        if (r.until - t >= Math.min(MIN_SHOT, end - t) - 1e-6) {
          cranes++;
          return shot;
        }
        if (!fallback || r.until > fallback.until) fallback = shot;
      }
    }
    cranes++;
    // Selalu maju agar penyusunan berhenti, sekalipun tidak ada sudut yang sempurna.
    return { ...fallback, until: Math.min(duration, Math.max(fallback.until, t + 0.5)) };
  };

  let t = 0;
  for (let k = 0; k < shots.length; k++) {
    const end = k + 1 < shots.length ? shots[k + 1].from : duration;
    let cam = shots[k].cam;
    let view = cams[cam];
    t = Math.max(t, shots[k].from);
    while (t < end - 0.01) {
      // Sisa yang terlalu pendek untuk satu shot (akan tampak seperti kedipan): teruskan shot
      // sebelumnya, atau mulai kamera berikutnya lebih awal, bila rider terlihat dari sana.
      if (end - t < MIN_SHOT) {
        const last = out[out.length - 1];
        const next = shots[k + 1]?.cam;
        const options = [last && [last.cam, last.view], next !== undefined && [next, cams[next]]].filter(Boolean);
        const found = options.some(([c, v]) => {
          const tail = reach(v, t, end, MAX_LIFT, KEEP);
          if (tail.until < end - 0.01) return false;
          push(t, c, v, tail.lift);
          return true;
        });
        if (found) {
          t = end;
          break;
        }
      }
      const r = reach(view, t, end, SOFT_LIFT, KEEP);
      if (r.until >= end - 0.01) {
        push(t, cam, view, r.lift);
        t = end;
        break;
      }
      if (r.until - t >= MIN_SHOT) {
        push(t, cam, view, r.lift);
        t = r.until;
      }
      const alt = pick(t, view);
      push(t, alt.cam, alt.view, alt.lift);
      ({ cam, view } = alt);
      t = alt.until;
    }
  }
  return out.length ? out : shots.map((s) => ({ ...s, view: cams[s.cam], lift: 0 }));
}
