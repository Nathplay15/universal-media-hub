import type { StreamInfo } from '@umh/types';
import { useImageSrc } from '../lib/nativeImage';

const W = 168;

/** Vignette de l'instant `t` : découpée dans la planche d'images Jellyfin, ou image Plex de cet instant. */
export function TrickThumb({ tp, t }: { tp: NonNullable<StreamInfo['trickplay']>; t: number }) {
  const n = Math.max(0, Math.min(tp.count - 1, Math.floor((t * 1000) / tp.interval)));
  const per = tp.cols * tp.rows;
  const k = n % per;
  // Jellyfin : planches numérotées {i} ; Plex : une image par instant {ms}
  const src = useImageSrc(tp.url.replace('{i}', String(Math.floor(n / per))).replace('{ms}', String(n * tp.interval)), false);
  const s = W / tp.width;
  const h = Math.round(tp.height * s);
  return (
    <div
      className="seek-thumb"
      style={{
        width: W,
        height: h,
        backgroundImage: src ? `url("${src}")` : undefined,
        backgroundSize: `${tp.cols * W}px ${tp.rows * tp.height * s}px`,
        backgroundPosition: `-${(k % tp.cols) * W}px -${Math.floor(k / tp.cols) * tp.height * s}px`,
      }}
    />
  );
}
