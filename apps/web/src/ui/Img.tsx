import { useEffect, useState, type ReactNode } from 'react';
import { noteImgFail, noteImgOk, plainImageUrl } from '../lib/imgDiag';

/** Image paresseuse avec fondu à l'apparition, second essai sans redimensionnement serveur, puis repli. */
export function Img({ src, alt = '', className, fallback, eager }: { src?: string; alt?: string; className?: string; fallback?: ReactNode; eager?: boolean }) {
  const [state, setState] = useState<'loading' | 'ok' | 'err'>('loading');
  const [url, setUrl] = useState(src);
  useEffect(() => {
    setUrl(src);
    setState('loading');
  }, [src]);
  if (!url || state === 'err') return <>{fallback ?? null}</>;
  return (
    <img
      src={url}
      alt={alt}
      className={`${className ?? ''} ${state === 'ok' ? 'loaded' : ''}`}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onLoad={() => {
        noteImgOk();
        setState('ok');
      }}
      onError={() => {
        noteImgFail(url);
        const plain = url === src ? plainImageUrl(url) : null;
        if (plain) setUrl(plain);
        else setState('err');
      }}
    />
  );
}
