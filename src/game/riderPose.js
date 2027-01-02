/**
 * Helper pose pembalap yang murni numerik (tanpa Three.js/DOM), supaya urutan animasi
 * dan kontak jok bisa diuji tanpa WebGL. Dipakai BikeModel.update() tiap frame.
 */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Pose rem lurus menegakkan dada/helm dan menggeser pinggul ke depan. Jangan
 * pakai pose itu saat motor/rider masih hang-off di apex: rem fisika tetap
 * penuh, sementara postur rem tegak baru masuk mulus setelah motor dan bahu
 * pulih mendekati tengah. Input dan klip lean dasar tidak berubah.
 */
export function uprightBrakeWeight(straight) {
  return smooth(straight, 0.35, 0.85);
}

/** Pegas teredam kritis analitik: posisi dan laju tetap kontinu pada 30–120 Hz. */
function followSpring(pose, key, velocityKey, target, rate, dt, limit = 1) {
  if (!Number.isFinite(pose[key])) pose[key] = target;
  // Antarsampel render target berubah sepanjang dt, bukan sudah berada di nilai
  // ujung pada AWAL frame. Solusi analitik untuk target linier ini membuat
  // shoulder/knee/balance punya fase sama pada 30/60/120 Hz dan replay 2x.
  const targetKey = `${key}Target`;
  const from = Number.isFinite(pose[targetKey]) ? pose[targetKey] : pose[key];
  const slope = (target - from) / dt;
  const velocity = pose[velocityKey] ?? 0;
  const delta = pose[key] - from + (2 * slope) / rate;
  const impulse = velocity - slope + rate * delta;
  const decay = Math.exp(-rate * dt);
  const position = target - (2 * slope) / rate + (delta + impulse * dt) * decay;
  const nextVelocity = slope + (velocity - slope - impulse * rate * dt) * decay;
  pose[key] = clamp(position, -limit, limit);
  pose[velocityKey] = pose[key] !== position && nextVelocity * position > 0 ? 0 : nextVelocity;
  pose[targetKey] = target;
}

/**
 * Badan pembalap tetap di sisi dalam saat membuka gas di exit, meski motor sudah
 * mulai ditegakkan. Pada chicane, kecepatan geser pinggul dibatasi dan diloloskan
 * lewat filter dua tingkat: tidak ada loncatan ketika target berganti sisi.
 * Mutasi state numerik ini tidak mengalokasikan objek baru pada setiap frame/AI.
 */
export function stepCornerHang(pose, lean, throttle, brake, dt, snap = false, motion = null) {
  const leanN = clamp(lean / 1.05, -1, 1);
  if (snap) {
    pose.hang = pose.upperHang = pose.kneeHang = leanN;
    pose.hangTarget = pose.upperHangTarget = pose.kneeHangTarget = leanN;
    pose.hangVelocity = pose.upperVelocity = pose.kneeVelocity = 0;
    pose.hangLean = leanN;
    pose.exitHang = 0;
    return;
  }
  if (dt <= 0) return;

  const previous = pose.hangLean ?? leanN;
  const drive = smooth(throttle, 0.22, 0.7) * (1 - smooth(brake, 0.05, 0.3));
  // Steer telah dihaluskan oleh BikePhysics. Kecepatan roll (atau selisih lean
  // pada sampel replay) mengantisipasi perpindahan massa hanya saat motor
  // benar-benar bergerak; dekat tegak, niat kemudi mengawali perpindahan sisi.
  const speedGate = smooth(motion?.speed ?? 0, 2, 15);
  const steer = clamp(motion?.steer ?? 0, -1, 1);
  const rollRate = Number.isFinite(motion?.leanRate)
    ? clamp(motion.leanRate / 1.05, -3, 3)
    : clamp((leanN - previous) / dt, -3, 3);
  const lead = rollRate * 0.068 * speedGate;
  const nearUpright = 1 - smooth(Math.abs(leanN), 0.08, 0.62);
  const intent = steer * 0.27 * speedGate * smooth(Math.abs(steer), 0.1, 0.55) * nearUpright;
  const anticipation = clamp(lead + intent, -0.29, 0.29);
  const reverse = speedGate * smooth(-steer * leanN, 0.03, 0.25);
  // Hanya saat motor sedang *keluar* tikungan sambil akselerasi, bukan saat
  // pengereman/masuk tikungan. Bila kemudi sudah mengarah ke chicane berikutnya,
  // bonus hang-off lama harus memudar SEBELUM lean melintasi titik tegak.
  let exitTarget = 0;
  if (previous * leanN > 0 && Math.abs(leanN) < Math.abs(previous) && drive > 0) {
    const unwindRate = (Math.abs(previous) - Math.abs(leanN)) / dt;
    exitTarget = Math.sign(leanN) * 0.42 * smooth(Math.abs(previous), 0.1, 0.35)
      * smooth(unwindRate, 0.15, 1.2) * drive * (1 - reverse);
  }
  // Bonus hang-off lepas perlahan ketika lintasan melurus, tetapi memudar lebih
  // cepat secara kontinu saat chicane mulai menuju sisi sebaliknya. Tidak ada
  // sakelar laju yang mematahkan kecepatan pinggul tepat di titik pindah sisi.
  const oldExit = pose.exitHang ?? 0;
  const rising = smooth(Math.abs(exitTarget) - Math.abs(oldExit), 0, 0.08);
  const opposite = smooth(-oldExit * leanN, 0, 0.075);
  const exitRate = 2.8 + 9.2 * rising + 11.2 * opposite
    + 8 * speedGate * smooth(-oldExit * steer, 0.02, 0.25);
  pose.exitHang = exitTarget + (oldExit - exitTarget) * Math.exp(-exitRate * dt);
  const target = clamp(leanN * (1 + 0.1 * drive) + pose.exitHang + anticipation, -1, 1);
  // Pinggul / pantat tetap memiliki massa dan batas laju lateral di atas jok.
  // Integrasikan target yang bergerak selama frame (bukan target ujung sepanjang
  // frame) dalam sub-langkah fisika: chicane 30 Hz dan 120 Hz tidak beda fase.
  const from = Number.isFinite(pose.hangTarget) ? pose.hangTarget : pose.hang;
  const steps = Math.max(1, Math.ceil(dt * 120 - 1e-9));
  const step = dt / steps;
  for (let i = 1; i <= steps; i++) {
    const currentTarget = from + (target - from) * (i / steps);
    const desiredVelocity = clamp((currentTarget - pose.hang) * 8, -3, 3);
    pose.hangVelocity = desiredVelocity + ((pose.hangVelocity ?? 0) - desiredVelocity) * Math.exp(-14 * step);
    pose.hang = clamp(pose.hang + pose.hangVelocity * step, -1, 1);
  }
  pose.hangTarget = target;

  // Bahu mulai mengarah ke tikungan berikutnya, lalu pinggul membawa paha dan
  // lutut melewati tengah. Beda antarbagian dibatasi di TARGET (bukan snap pada
  // bone) supaya tangan IK tetap terjangkau dan panggul tidak tampak terlepas.
  const upperAim = clamp(leanN + pose.exitHang * 0.9 + anticipation * 1.55, -1, 1);
  const upperTarget = pose.hang + clamp(upperAim - pose.hang, -0.48, 0.48);
  if (!Number.isFinite(pose.upperHang)) pose.upperHang = pose.hang;
  followSpring(pose, 'upperHang', 'upperVelocity', upperTarget, 21, dt);
  const kneeAim = clamp(leanN + pose.exitHang * 0.35 + anticipation * 1.25, -1, 1);
  const kneeTarget = pose.hang + clamp(kneeAim - pose.hang, -0.38, 0.38);
  if (!Number.isFinite(pose.kneeHang)) pose.kneeHang = pose.hang;
  followSpring(pose, 'kneeHang', 'kneeVelocity', kneeTarget, 17, dt);
  pose.hangLean = leanN;
}

/**
 * Bahu luar di exit harus kembali mendekati grip sebelum pinggul menyusul.
 * Koreksi roll dada hanya saat pickup sedang berlangsung; ketika counter-rotation
 * tertinggal di lintasan yang sudah hampir lurus, lengan tidak ikut terseret
 * melewati tengah motor. Pada chicane, pickup sisi baru tidak boleh menguatkan
 * counter sisi lama; tanda counter menjaga exit kiri/kanan simetris.
 */
export function exitArmCounterRoll(pickup, counter) {
  return counter * 1.2 * smooth(Math.max(0, pickup * Math.sign(counter)), 0.1, 0.65);
}

/**
 * Key tengah klip leaning menaikkan panggul ~2,6 cm saat berganti sisi.
 * Pada posisi lurus yang sudah stabil (atau seek replay) key yang sama harus
 * tetap DUDUK di jok. Gunakan laju lateral pinggul yang sudah dibatasi oleh
 * stepCornerHang; jangan beri waktu/damping kedua yang bisa membuat chicane
 * terlambat. Wheelie memakai gerak berdiri dan kontak joknya sendiri.
 */
export function cornerSeatTransfer(hangVelocity, stand = 0, steer = 0) {
  // Pergantian arah aktif perlu lift penuh. Saat hanya meluruskan setir,
  // pantat turun lebih awal di atas jok (visor tidak melewati tepi kaca),
  // namun masih sedikit terangkat selama pinggul selesai bergeser.
  const intent = 0.2 + 0.8 * smooth(Math.abs(steer), 0.05, 0.45);
  return smooth(Math.abs(hangVelocity ?? 0), 0.08, 0.55)
    * (1 - smooth(stand, 0.05, 0.4)) * intent;
}

/**
 * Trim jok animasi: seatSink lama bisa membuat vertex bokong ~2,5 cm di bawah
 * jok saat kembali tuck di lurus. Biarkan perpindahan sisi selesai sebelum
 * membatasi kompresi jok menjadi 5 mm; jika dilakukan lebih awal, visor dapat
 * menyentuh kaca depan saat pickup. Pose tanpa klip tidak berubah.
 */
export function cornerSeatGap(clearance, sink, hang, hangVelocity, hipLift = 0, hasClip = false) {
  const settled = hasClip
    ? (1 - smooth(Math.abs(hang), 0.04, 0.12))
      * (1 - smooth(Math.abs(hangVelocity ?? 0), 0.08, 0.45)) : 0;
  const boundedSink = sink + (Math.min(sink, clearance + 0.005) - sink) * settled;
  return clearance - boundedSink + hipLift;
}

/**
 * Corner exit dalam tiga envelope kontinu: motor mulai pickup, bahu berputar
 * melawan pinggul yang masih hang-off, lalu keduanya stabil kembali di tengah.
 * Tidak mengubah sudut motor/handling: hanya offset kecil pose rider relatif
 * chassis. Kecepatan sudut, yaw, akselerasi dan pergantian arah meredam gerak
 * yang tidak berasal dari exit (misalnya pengereman masuk tikungan/chicane).
 */
export function stepExitCounterRotation(pose, state, dt, snap = false) {
  const lean = clamp(state.lean ?? 0, -1.05, 1.05);
  if (snap) {
    pose.exitPickup = pose.exitCounter = 0;
    pose.exitPickupTarget = pose.exitCounterTarget = 0;
    pose.exitPickupVelocity = pose.exitCounterVelocity = 0;
    pose.exitRotationLean = lean;
    return;
  }
  if (dt <= 0) return;
  const previous = pose.exitRotationLean ?? lean;
  pose.exitRotationLean = lean;
  const side = Math.sign(lean);
  const rate = Number.isFinite(state.leanRate)
    ? clamp(state.leanRate, -3.1, 3.1)
    : clamp((lean - previous) / dt, -3.1, 3.1);
  const pickup = smooth(-side * rate, 0.12, 1.1) * smooth(Math.abs(lean), 0.07, 0.35);
  const drive = smooth(state.throttle ?? 0, 0.2, 0.75)
    * (1 - smooth(state.brake ?? 0, 0.05, 0.35));
  const speed = smooth(state.speed ?? 0, 7, 24);
  const weight = 0.72 + 0.28 * smooth(state.accel ?? 0, -2, 4);
  const turning = 0.72 + 0.28 * smooth(Math.abs(state.yawRate ?? 0), 0.04, 0.23);
  const reverse = smooth(-side * (state.steer ?? 0), 0.08, 0.5);
  const pickupTarget = side * pickup * drive * speed * weight * turning * (1 - reverse);
  if (!Number.isFinite(pose.exitPickup)) pose.exitPickup = 0;
  if (!Number.isFinite(pose.exitCounter)) pose.exitCounter = 0;
  followSpring(pose, 'exitPickup', 'exitPickupVelocity', pickupTarget, 17, dt);
  // Bahu tertinggal lebih lama setelah motor pickup: pinggul tetap di sisi
  // dalam, sementara punggung menyerong ke arah berlawanan. Saat kemudi menuju
  // tikungan berikutnya atau rem mulai ditekan, lepaskan penundaan ini agar
  // tidak membawa counter-rotation lama ke entry/chicane.
  const counterTarget = clamp((pose.exitHang ?? 0) * 0.17 + pose.exitPickup * 0.085, -0.19, 0.19)
    * (1 - reverse) * (1 - smooth(state.brake ?? 0, 0.05, 0.3));
  const oldCounter = pose.exitCounter;
  const clearing = Math.max(reverse, smooth(state.brake ?? 0, 0.05, 0.3),
    oldCounter * side < 0 ? 1 : 0);
  const easing = oldCounter * counterTarget >= 0
    ? smooth(Math.abs(oldCounter) - Math.abs(counterTarget), 0, 0.055) * (1 - clearing) : 0;
  followSpring(pose, 'exitCounter', 'exitCounterVelocity', counterTarget,
    16 - 7 * easing + 3 * clearing, dt, 0.19);
}

/**
 * Pada dua pose exit dari belakang, pinggul masih di sisi dalam saat motor
 * pickup, tetapi dada dan helm tetap rendah di atas tangki. Tuck lurus biasa
 * menunggu pinggul kembali ke tengah, sehingga tambahkan lantai tuck HANYA
 * selama hang-off exit yang didorong gas. Pengereman dan chicane yang berbalik
 * sisi membuang exitHang lewat stepCornerHang; tidak ada fase/sakelar baru.
 */
export function cornerExitTuckFactor(lean, hang, upperHang, exitHang, brake = 0) {
  const straight = 1 - Math.max(Math.abs(lean), Math.abs(hang) * 0.82, Math.abs(upperHang) * 0.75);
  const exitLow = 0.46 * smooth(Math.abs(exitHang), 0.08, 0.38)
    * (1 - smooth(brake, 0.03, 0.28));
  return Math.max(clamp(straight, 0, 1) ** 1.5, exitLow);
}

/** Kaki lama kembali ke pijakan sebelum kaki sisi baru dilepas pada chicane. */
export function stepLegWavePose(pose, target, side, dt, snap = false) {
  const wave = clamp(target || 0, 0, 1);
  const nextSide = Math.sign(side || 0);
  if (snap || dt <= 0) {
    pose.legWave = wave;
    if (snap || nextSide) pose.legSide = nextSide;
    return;
  }
  const changingSide = Boolean(nextSide && pose.legSide && nextSide !== pose.legSide);
  const goal = changingSide ? 0 : wave;
  pose.legWave = goal + (pose.legWave - goal) * Math.exp(-(changingSide ? 12 : 5) * dt);
  if (nextSide && (!pose.legSide || (changingSide && pose.legWave < 0.06))) {
    // Di bawah 0,06 fase buka lutut/angkat boot nyaris nol (smoothstep dua kali).
    if (changingSide) pose.legWave = 0;
    pose.legSide = nextSide;
  }
}

/** Putaran grip gas (rad). Throttle fisika sudah dihaluskan, termasuk saat rev di grid. */
export function throttleTwist(throttle = 0) {
  return clamp(throttle, 0, 1) * 0.48;
}

/** Rider baru bangun dari jok saat roda depan benar-benar terangkat, bukan saat gas biasa. */
export function standingWheelieAmount(pitch = 0) {
  return smooth(pitch, 0.08, 0.36);
}

/**
 * Filter pegas kritis untuk pulang dari wheelie. Sudut motor sudah halus, tetapi
 * perpindahan posisi pinggul/bahu/helm dalam ~0,2 dtk setelah roda menyentuh
 * tanah terasa mendadak. Kecepatan pose ikut disimpan agar tidak patah di titik
 * balik; rumus analitik stabil pada 30/60/120 fps. Seek replay menyetel pose
 * persis ke sudut sampel dan menghapus momentum dari detik sebelumnya.
 */
export function stepWheelieRecovery(pose, pitch, dt, snap = false) {
  const target = standingWheelieAmount(pitch);
  if (snap || pose.stand === undefined) {
    pose.stand = target;
    pose.standVelocity = 0;
  } else if (dt > 0) {
    const rate = target > pose.stand ? 12 : 9;
    const delta = pose.stand - target;
    const v = pose.standVelocity ?? 0;
    const impulse = v + rate * delta;
    const decay = Math.exp(-rate * dt);
    pose.stand = clamp(target + (delta + impulse * dt) * decay, 0, 1);
    pose.standVelocity = (v - impulse * rate * dt) * decay;
    if (Math.abs(pose.stand - target) < 0.0001 && Math.abs(pose.standVelocity) < 0.001) {
      pose.stand = target;
      pose.standVelocity = 0;
    }
  }
  return pose.stand;
}

/**
 * Pindahkan massa sedikit melawan yaw/lean terukur saat roda depan terangkat;
 * pinggul juga maju beberapa cm ketika pitch naik. Tidak ada noise atau fase
 * yang tidak berasal dari fisika. Roda, grip dan tangan tetap dikunci ke socket
 * melalui IK; filter ini hanya menggerakkan akar pinggul/bahu.
 */
export function stepWheelieBalance(pose, state, correction, dt, snap = false) {
  const pitch = state.wheelie ?? 0;
  const stand = pose.stand ?? standingWheelieAmount(pitch);
  const lean = clamp(state.lean ?? 0, -0.6, 0.6);
  const yaw = clamp(state.yawRate ?? 0, -0.8, 0.8);
  const target = stand > 0 ? stand * clamp(-1.25 * correction + 0.18 * lean + 0.12 * yaw, -0.28, 0.28) : 0;
  // Replay hanya menyimpan pitch. Derivatif sampel interpolasi aman pada cut:
  // snap selalu menghapus laju/target lama dan tidak membaca frame sebelumnya.
  const pitchRate = Number.isFinite(state.wheelieVelocity)
    ? clamp(state.wheelieVelocity, -1.05, 0.6)
    : dt > 0 ? clamp((pitch - (pose.lastWheelie ?? pitch)) / dt, -1.05, 0.6) : 0;
  const braceTarget = stand * clamp(0.026 * Math.max(0, pitchRate)
    + 0.0015 * Math.max(0, state.accel ?? 0) - 0.005 * Math.max(0, -pitchRate), -0.01, 0.025);
  if (snap || !Number.isFinite(pose.balance)) {
    pose.balance = pose.balanceTarget = target;
    pose.balanceVelocity = 0;
    pose.brace = pose.braceTarget = braceTarget;
    pose.braceVelocity = 0;
  } else if (dt > 0) {
    followSpring(pose, 'balance', 'balanceVelocity', target, 11, dt, 0.28);
    followSpring(pose, 'brace', 'braceVelocity', braceTarget, 10, dt, 0.03);
  }
  if (dt > 0 || snap) pose.lastWheelie = pitch;
  return pose.balance;
}

/**
 * Kepala mengikuti pose badan, tetapi sedikit menahan momentum saat mendarat.
 * Rotasi saja diredam (bukan posisi head bone), agar helm tetap menempel pada
 * leher dan solver dagu/tangki dapat bekerja pada tiap frame.
 */
export function stepWheelieHead(pose, target, dt, snap = false) {
  if (snap || pose.headPitch === undefined) {
    pose.headPitch = target;
    pose.headPitchVelocity = 0;
  } else if (dt > 0) {
    const rate = pose.stand > 0.002 || Math.abs(pose.standVelocity ?? 0) > 0.01 ? 12 : 18;
    const delta = pose.headPitch - target;
    const v = pose.headPitchVelocity ?? 0;
    const impulse = v + rate * delta;
    const decay = Math.exp(-rate * dt);
    pose.headPitch = target + (delta + impulse * dt) * decay;
    pose.headPitchVelocity = (v - impulse * rate * dt) * decay;
    if (Math.abs(pose.headPitch - target) < 0.0001 && Math.abs(pose.headPitchVelocity) < 0.001) {
      pose.headPitch = target;
      pose.headPitchVelocity = 0;
    }
  }
  return pose.headPitch;
}

/**
 * Kontak helm dengan tangki/kaca bisa berpindah dari visor ke dagu dalam satu
 * frame. Jangan langsung melepaskan seluruh koreksi leher ketika titik terendah
 * berganti; tambahan sudut hanya dipakai jika pemeriksaan kontak tetap aman.
 * Seek/cut (dt=0) selalu memakai solusi eksak tanpa sisa dari frame sebelumnya.
 */
export function helmetContactRelease(previous, required, dt) {
  return dt > 0 ? Math.max(required, previous - 2.4 * dt) : required;
}

// Offset panggul tiap kelas di ruang motor: berdiri di footpeg tanpa menjauh
// dari tangki pada sudut roda yang lebih tinggi. Tetap konstan selama render.
const WHEELIE_STANCE = Object.freeze({
  motogp: Object.freeze({ torsoPitch: 0.06, hipForward: 0.31, hipLift: 0.354 }),
  moto2: Object.freeze({ torsoPitch: 0.12, hipForward: 0.31, hipLift: 0.355 }),
  moto3: Object.freeze({ torsoPitch: 0.17, hipForward: 0.32, hipLift: 0.365 }),
});
export function wheelieStance(classId) {
  return WHEELIE_STANCE[classId] ?? WHEELIE_STANCE.motogp;
}

/**
 * Dada terbuka dan clavicle melebar seiring roda depan naik. Pangkal pinggul
 * sedikit ditahan agar bahu yang terangkat tetap terjangkau oleh kedua tangan;
 * lengan merentang secukupnya tanpa memindahkan target grip/footpeg.
 * Semua komponen mengikuti envelope yang sama. Saat live, stand yang difilter
 * stepWheelieRecovery boleh dipakai agar seluruh torso/pinggul/bahu turun serempak;
 * seek replay tetap memakai sudut wheelie sampel, tanpa state animasi tertinggal.
 * steerTurn hanya menambah jangkauan saat grip ikut berbelok jauh, bukan saat lurus.
 */
export function wheelieStandingPose(pitch = 0, gripReach = 0, stand = standingWheelieAmount(pitch), steerTurn = 0) {
  return {
    stand,
    spineExtension: 1.3 * stand,
    shoulderOpen: stand,
    // Clip-on rendah/jauh dan koreksi stang besar dapat membuat pergelangan
    // sisi luar kekurangan jangkauan. Tambahkan < 1,1 cm per ruas lengan hanya
    // saat grip berbelok; target tangan tetap di socket yang sama.
    armExtension: (0.025 + Math.min(0.009, clamp(gripReach, 0, 0.065) * 0.5)
      + 0.011 * smooth(Math.abs(steerTurn), 0.045, 0.15)) * stand,
    hipLiftCompensation: (0.035 + clamp(gripReach, 0, 0.065)) * stand,
  };
}

/**
 * Clip-on MotoGP tidak sama pada kelima motor. Bila grip lebih rendah/jauh dari
 * jok daripada motor acuan, tahan kenaikan pinggul secukupnya selama wheelie
 * agar lengan masih mencapai stang. Grip yang dekat/tinggi tidak dikoreksi.
 * Acuan seat-grip Ducati ~0,075 m turun, ~0,72 m maju. Semua titik dalam ruang
 * chassis; wheelieStandingPose mengalikan nilainya dengan stand sehingga tidak
 * mengubah posisi normal dan tidak menghitung sudut motor dua kali.
 */
export function wheelieGripReach(seat, leftGrip, rightGrip) {
  if (!seat || !leftGrip || !rightGrip) return 0;
  const drop = seat.y - (leftGrip.y + rightGrip.y) * 0.5;
  if (drop <= 0.075) return 0;
  const forward = (leftGrip.z + rightGrip.z) * 0.5 - seat.z;
  return clamp(drop - 0.075 + (forward - 0.72) * 0.6, 0, 0.065);
}

// Kaki kiri tetap naik lebih dulu. Kaki kanan mulai naik pada waktu yang sama
// seperti semula, lalu bertahan di udara 0,3 detik sebelum duduk di footpeg.
export const START_RIGHT_FOOT_DELAY = 0.32;
export const START_RIGHT_FOOT_TRAVEL = 0.34;
export const START_RIGHT_FOOT_HOVER = 0.3;

export function startRightFootLift(clock) {
  const mid = START_RIGHT_FOOT_DELAY + START_RIGHT_FOOT_TRAVEL / 2;
  // Dua langkah dengan turunan nol di perbatasannya: tidak ada sentakan ketika
  // boot berhenti melayang ataupun ketika lanjut ke pijakan.
  return 0.52 * smooth(clock, START_RIGHT_FOOT_DELAY, mid)
    + 0.48 * smooth(clock, mid + START_RIGHT_FOOT_HOVER, mid + START_RIGHT_FOOT_HOVER + START_RIGHT_FOOT_TRAVEL / 2);
}

/** Offset tuck terhadap geometri masing-masing motor; Ducati tidak berubah. */
export function classPoseOffset(classId, tuck, brake) {
  if (classId === 'moto2') return {
    // Jok Kalex lebih tinggi daripada Honda; helm Arai menunduk secukupnya
    // supaya dagu mendekati tangki tanpa menembus windscreen saat tuck.
    torsoPitch: 0.055 * tuck,
    headPitch: (0.1 + 0.08 * tuck) * (1 - brake),
  };
  if (classId === 'moto3') return {
    torsoPitch: 0.12 * tuck,
    headPitch: (0.18 + 0.12 * tuck) * (1 - brake),
  };
  return { torsoPitch: 0, headPitch: 0 };
}

/**
 * Beri dada ruang dari tangki saat mulai hang-off. Koreksi dari pinggul berlangsung
 * sebelum helm menyentuh kaca depan; Moto2 perlu setengah tambahan celah Moto3.
 */
export function chestContactMargin(classId, hang, margin) {
  const extra = classId === 'moto3' ? 0.03 : classId === 'moto2' ? 0.015 : 0;
  return margin + extra * smooth(Math.abs(hang), 0.02, 0.35);
}

/** Jarak vertikal pusat pinggul ke titik terendah panggul, mengecil saat badan menunduk. */
export function seatButtDrop(torsoPitch) {
  // Dibatasi: saat badan tegak (mengerem) bokong menggantung tepat di bawah
  // panggul, saat rebah penuh bokong berputar naik mengikuti lengkung punggung.
  return clamp(0.14 - 0.075 * (torsoPitch - 1.08), 0.08, 0.16);
}

/**
 * Koreksi tinggi pinggul agar bokong menempel jok (bukan mengambang / menembus).
 * Semua nilai dalam ruang lokal bodi motor, satuan meter.
 */
export function seatHipCorrection(hipY, seatY, buttDrop, clearance = 0.004) {
  return clamp(seatY + clearance + buttDrop - hipY, -0.05, 0.05);
}

/**
 * Leg wave dua fase: lutut dibuka lebih dulu saat telapak masih menapak pijakan,
 * baru kaki dilepas dan digantung. Fase menutup berjalan otomatis terbalik.
 */
export function legWavePhases(amount) {
  const wave = clamp(amount, 0, 1);
  const eased = wave * wave * (3 - 2 * wave);
  return {
    wave: eased,
    // Fase 1 selesai lebih awal: pada 45% sinyal lutut sudah terbuka penuh
    // sementara telapak masih menapak pijakan.
    open: smooth(eased, 0, 0.42),
    // Fase 2 baru mulai setelah lutut terbuka penuh (ada jeda yang terbaca),
    // seperti pembalap MotoGP yang membuka lutut sebelum melepas kaki.
    dangle: smooth(eased, 0.52, 1),
  };
}

/** Lama di rumput/gravel sebelum kaki kanan diturunkan (detik). */
export const OFF_TRACK_FOOT_DELAY = 0.8;

/**
 * Timer kaki kanan turun di luar lintasan. Hanya kaki kanan (`side = -1`) yang
 * diturunkan. Toleransi 0,2 dtk mencegah timer ter-reset saat motor sekejap
 * menyentuh tepi lintasan.
 */
export function offTrackFootStep(state, offTrack, dt) {
  let { time, grace } = state;
  if (offTrack) {
    time += dt;
    grace = 0.2;
  } else if (grace > 0) {
    grace -= dt;
  } else {
    time = 0;
  }
  return { time, grace, side: -1, down: time >= OFF_TRACK_FOOT_DELAY };
}
