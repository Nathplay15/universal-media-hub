import { highlightsStore, toMarkdown, toReadwise } from './highlights';
import { saveText } from './saveText';
import { dayKey } from './store';
import { tr } from '../i18n';

/** Passages d'un livre, ou de tous, dans un fichier */
export function exportPassages(as: 'md' | 'csv', ref?: string, title?: string): void {
  const all = highlightsStore.get();
  const base = `${(title ?? 'passages').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'passages'}-${dayKey()}`;
  const done = tr("Passages enregistrés dans Téléchargements › MediaHub");
  if (as === 'md') void saveText(`${base}.md`, toMarkdown(all, (n) => `${tr("Chapitre")} ${n}`, ref), 'text/markdown', done);
  else void saveText(`${base}.csv`, `\ufeff${toReadwise(all, ref)}`, 'text/csv', done);
}
