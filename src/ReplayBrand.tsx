import gpartRacingLogo from "./assets/gpart-racing.png";

/** Watermark replay saat kontrol dan HUD disembunyikan. */
export function ReplayBrand() {
  return <img className="replay-brand" src={gpartRacingLogo} alt="GPART Racing" width={1200} height={299} draggable={false} />;
}
