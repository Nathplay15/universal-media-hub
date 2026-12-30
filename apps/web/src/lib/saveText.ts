import { Capacitor } from '@capacitor/core';
import { Downloads } from '../plugins';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/** Enregistre un fichier texte dans Téléchargements › MediaHub, et propose de le partager */
export async function saveText(name: string, text: string, mime: string, done: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    return;
  }
  try {
    const r = await Downloads.saveFile({ name, text, mime });
    const share = { label: tr("Partager"), run: () => void Downloads.shareFile({ uri: r.uri, mime, title: name }).catch((e: Error) => toast(e.message, 'err')) };
    if (r.public) toast(done, 'ok', share, 6000);
    else void share.run();
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}
