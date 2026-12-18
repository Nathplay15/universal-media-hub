import { useState, type ReactNode } from 'react';

/** Image paresseuse avec fondu à l'apparition et repli si erreur. */
export function Img({ src, alt = '', className, fallback, eager }: { src?: string; alt?: string; className?: string; fallback?: ReactNode; eager?: boolean }) {
  const [state, setState] = useState<'loading' | 'ok' | 'err'>('loading');
  if (!src || state === 'err') return <>{fallback ?? null}</>;
  return (
    <img
      src={src}
      alt={alt}
      className={`${className ?? ''} ${state === 'ok' ? 'loaded' : ''}`}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onLoad={() => setState('ok')}
      onError={() => setState('err')}
    />
  );
}
