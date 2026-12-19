/** Diagnostic des images : garde la trace des chargements réussis et des derniers échecs. */
export const imgDiag = { ok: 0, retried: 0, failed: [] as string[] };

export function noteImgOk(): void {
  imgDiag.ok++;
}

export function noteImgFail(url: string): void {
  if (imgDiag.failed.includes(url)) return;
  imgDiag.failed.unshift(url);
  imgDiag.failed.length = Math.min(imgDiag.failed.length, 8);
}

/** Retire les paramètres de redimensionnement côté serveur (Jellyfin/Emby/Plex) pour un second essai. */
export function plainImageUrl(url: string): string | null {
  if (!/[?&](fillWidth|fillHeight|maxWidth|maxHeight|quality|width|height)=/i.test(url)) return null;
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^(fillwidth|fillheight|maxwidth|maxheight|quality|width|height)$/i.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return null;
  }
}

/** Masque les jetons avant affichage */
export function redactUrl(url: string): string {
  return url.replace(/((?:api_key|X-Plex-Token|token|apikey)=)[^&]+/gi, '$1…');
}
