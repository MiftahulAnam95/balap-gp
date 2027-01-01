/**
 * Transform murah yang mengikuti state BikePhysics hasil interpolasi render.
 * Motor/rider/helm di dalam lean Group ikut bergerak pada setiap refresh,
 * sekalipun IK detail rider AI ditunda untuk menjaga anggaran frame.
 * Tidak menyentuh peta kontak ban: ketinggian hasil solver terakhir dipertahankan.
 */
export function syncRollPose(model, state, wheelbase, crown) {
  model.chassis.position.y = -(state.suspF + state.suspR) * 0.5;
  model.chassis.rotation.x = Math.atan((state.suspF - state.suspR) / wheelbase);
  model.lean.rotation.z = state.lean;
  model.lean.position.x = -Math.sin(state.lean) * crown * 0.65;
  model.contact.position.x = -Math.sin(state.lean) * 0.06;
}
