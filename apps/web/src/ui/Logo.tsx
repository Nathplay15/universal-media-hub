import { useId } from 'react';

/** Logo de l'app : trois cartes empilées (film, musique, livre) avec le bouton lecture */
export function Logo({ size = 34 }: { size?: number }) {
  const g = `lg${useId().replace(/:/g, '')}`;
  return (
    <svg width={size} height={size} viewBox="20 16 62 66" aria-hidden="true" className="logo">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7c5cff" />
          <stop offset="1" stopColor="#ff4fa3" />
        </linearGradient>
      </defs>
      <rect x="30" y="22" width="44" height="52" rx="9" fill="#ff4fa3" opacity=".55" transform="rotate(14 52 48)" />
      <rect x="28" y="24" width="44" height="52" rx="9" fill="#a56bff" opacity=".8" transform="rotate(6 50 50)" />
      <rect x="26" y="26" width="44" height="52" rx="9" fill={`url(#${g})`} />
      <path d="M42 42 Q42 40.8 43.2 41.5 L58.2 50.8 Q59.5 52 58.2 53.2 L43.2 62.5 Q42 63.2 42 62 Z" fill="#fff" />
    </svg>
  );
}
