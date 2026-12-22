import { useEffect, useRef } from 'react';

/**
 * Bouton Retour d'Android : ferme d'abord ce qui est ouvert par-dessus la page (feuille, lecteur plein écran)
 * au lieu de changer de page en dessous. Chaque calque ajoute une entrée d'historique sans changer l'adresse ;
 * Retour la retire et ferme le calque du dessus.
 */
interface Layer {
  id: string;
  close: () => void;
  pushed: boolean;
}
const stack: Layer[] = [];
/** Retours lancés par l'app elle-même (calque fermé à la main) : à ignorer */
let skip = 0;
let listening = false;
/** Calques ouverts pendant qu'un retour de l'app est en cours : leur entrée est ajoutée juste après */
let waiting: Layer[] = [];

/** Changements de page demandés pendant qu'un calque se ferme : faits juste après, sinon le retour les annulerait */
let after: (() => void)[] = [];
export function whenSettled(fn: () => void): void {
  if (skip === 0) return fn();
  after.push(fn);
  // Garde-fou : si le retour n'arrive jamais, on change quand même de page
  window.setTimeout(() => {
    if (!after.includes(fn)) return;
    after = after.filter((f) => f !== fn);
    skip = 0;
    fn();
  }, 400);
}

function push(layer: Layer): void {
  const base = (history.state && typeof history.state === 'object' ? history.state : {}) as Record<string, unknown>;
  history.pushState({ ...base, umhOverlay: layer.id }, '');
  layer.pushed = true;
}

const overlayOf = (): string | undefined => (history.state as { umhOverlay?: string } | null)?.umhOverlay;

function onPop(): void {
  if (skip > 0) {
    skip--;
    if (skip === 0) {
      const w = waiting;
      waiting = [];
      const go = after;
      after = [];
      if (go.length) go.forEach((f) => f());
      w.filter((l) => stack.includes(l)).forEach(push);
    }
    return;
  }
  const top = stack[stack.length - 1];
  if (!top || overlayOf() === top.id) return;
  stack.pop();
  top.close();
}

export function useBackClose(active: boolean, onClose: () => void): void {
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    if (!active) return;
    if (!listening) {
      window.addEventListener('popstate', onPop);
      listening = true;
    }
    const id = Math.random().toString(36).slice(2);
    const layer: Layer = { id, close: () => cb.current(), pushed: false };
    stack.push(layer);
    // Chrome résout un retour en attente par rapport à l'entrée courante au moment de l'appel :
    // ajouter une entrée avant qu'il ait eu lieu ferait remonter d'une page de trop
    if (skip > 0) waiting.push(layer);
    else push(layer);
    return () => {
      const i = stack.indexOf(layer);
      if (i < 0) return; // déjà fermé par Retour
      stack.splice(i, 1);
      if (!layer.pushed) {
        waiting = waiting.filter((l) => l !== layer);
        return;
      }
      // Fermé à la main : retirer l'entrée ajoutée si elle n'appartient plus à aucun calque ouvert
      // (une autre page ouverte entre-temps n'a pas cette marque, et on n'y touche pas)
      const cur = overlayOf();
      if (cur && !stack.some((l) => l.id === cur)) {
        skip++;
        history.back();
      }
    };
  }, [active]);
}
