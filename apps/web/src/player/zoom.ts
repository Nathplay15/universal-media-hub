/**
 * Agrandissement le plus fort qui enlève les bandes noires sans rien couper de l'image utile.
 * `vertical` / `horizontal` : part utile de l'image (0,75 = un quart de bandes en haut et en bas).
 */
export function cropZoom(screen: { w: number; h: number }, video: { w: number; h: number }, bars: { vertical: number; horizontal: number }): number {
  if (!screen.w || !screen.h || !video.w || !video.h) return 1;
  const ratio = video.w / video.h;
  const w = Math.min(screen.w, screen.h * ratio);
  const h = w / ratio;
  const z = Math.min(screen.w / (w * Math.min(1, Math.max(0.3, bars.horizontal))), screen.h / (h * Math.min(1, Math.max(0.3, bars.vertical))));
  return z < 1.02 ? 1 : Math.min(2.5, Math.round(z * 1000) / 1000);
}
