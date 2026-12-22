import { httpText } from '../direct/http';
import { langCode } from '../i18n';

/** Météo de l'économiseur d'écran : Open-Meteo, gratuit et sans clé. Seul le nom de la ville est envoyé. */
export interface Weather {
  place: string;
  temp: number;
  code: number;
}

let cache: { key: string; at: number; w: Weather | null } | null = null;

export async function weatherFor(city: string): Promise<Weather | null> {
  const key = city.trim().toLowerCase();
  if (!key) return null;
  if (cache && cache.key === key && Date.now() - cache.at < 30 * 60_000) return cache.w;
  const geo = JSON.parse((await httpText(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=${langCode}&name=${encodeURIComponent(city.trim())}`, { timeoutMs: 10000 })).text) as {
    results?: { name: string; latitude: number; longitude: number }[];
  };
  const g = geo.results?.[0];
  let w: Weather | null = null;
  if (g) {
    const f = JSON.parse((await httpText(`https://api.open-meteo.com/v1/forecast?latitude=${g.latitude}&longitude=${g.longitude}&current=temperature_2m,weather_code`, { timeoutMs: 10000 })).text) as {
      current?: { temperature_2m: number; weather_code: number };
    };
    if (f.current) w = { place: g.name, temp: Math.round(f.current.temperature_2m), code: f.current.weather_code };
  }
  cache = { key, at: Date.now(), w };
  return w;
}

/** Code météo WMO → pictogramme */
export function weatherIcon(code: number, night = false): string {
  if (code === 0) return night ? '🌙' : '☀️';
  if (code <= 2) return night ? '☁️' : '⛅';
  if (code === 3) return '☁️';
  if (code === 45 || code === 48) return '🌫️';
  if (code >= 95) return '⛈️';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '❄️';
  if (code >= 51) return '🌧️';
  return '🌡️';
}
