import { Capacitor } from '@capacitor/core';

/**
 * Ouvre une adresse hors de l'app. Sur Android, la WebView confie les liens externes au système :
 * les liens d'applications (Netflix, Prime Video…) ouvrent donc directement l'appli installée.
 */
export function openExternal(url: string): void {
  if (Capacitor.isNativePlatform()) window.location.href = url;
  else window.open(url, '_blank', 'noopener');
}

/** Recherche d'un titre dans l'appli/le site d'un service de streaming, d'après son nom TMDB/JustWatch. */
const SERVICES: [RegExp, (q: string) => string][] = [
  [/netflix/i, (q) => `https://www.netflix.com/search?q=${q}`],
  [/amazon|prime video/i, (q) => `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${q}`],
  [/disney/i, (q) => `https://www.disneyplus.com/search?q=${q}`],
  [/crunchyroll/i, (q) => `https://www.crunchyroll.com/search?q=${q}`],
  [/^(hbo )?max\b|hbo/i, (q) => `https://play.max.com/search?q=${q}`],
  [/paramount/i, (q) => `https://www.paramountplus.com/search/?q=${q}`],
  [/apple tv/i, (q) => `https://tv.apple.com/search?term=${q}`],
  [/canal\+?|mycanal/i, (q) => `https://www.canalplus.com/recherche/?q=${q}`],
  [/youtube/i, (q) => `https://www.youtube.com/results?search_query=${q}`],
  [/google play/i, (q) => `https://play.google.com/store/search?q=${q}&c=movies`],
  [/rakuten/i, (q) => `https://www.rakuten.tv/fr/search?q=${q}`],
  [/adn|animation digital/i, (q) => `https://animationdigitalnetwork.com/video?search=${q}`],
  [/france\.?tv/i, (q) => `https://www.france.tv/recherche/?q=${q}`],
  [/arte/i, (q) => `https://www.arte.tv/fr/search/?q=${q}`],
  [/molotov/i, (q) => `https://www.molotov.tv/search?q=${q}`],
];

export function serviceSearchUrl(service: string, title: string): string | undefined {
  const q = encodeURIComponent(title);
  return SERVICES.find(([re]) => re.test(service))?.[1](q);
}
