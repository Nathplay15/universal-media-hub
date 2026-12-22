import type { MediaItem } from '@umh/types';
import { profileSettings, setProfileSetting } from './profiles';

/** Titres autorisés un par un dans un profil enfant, choisis depuis le profil du parent */
export const kidTitles = (profileId: string): MediaItem[] => (profileSettings(profileId).kidsTitles as MediaItem[] | undefined) ?? [];

export function setKidTitle(profileId: string, it: MediaItem, on: boolean): void {
  const rest = kidTitles(profileId).filter((x) => x.id !== it.id);
  const slim: MediaItem = { id: it.id, provider: it.provider, type: it.type, title: it.title, year: it.year, poster: it.poster, backdrop: it.backdrop, isFolder: it.isFolder };
  setProfileSetting(profileId, 'kidsTitles', on ? [slim, ...rest].slice(0, 200) : rest);
}
