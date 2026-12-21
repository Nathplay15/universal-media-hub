import { useEffect, useRef } from 'react';

/**
 * Bouton Retour d'Android : ferme d'abord ce qui est ouvert par-dessus la page (feuille, lecteur plein écran)
 * au lieu de changer de page en dessous. Chaque calque ajoute une entrée d'historique sans changer l'adresse ;
 * Retour la retire et ferme le calque du dessus.
 */
const stack: string[] = [];

export function useBackClose(active: boolean, onClose: () => void): void {
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    if (!active) return;
    const id = Math.random().toString(36).slice(2);
    const base = (history.state && typeof history.state === 'object' ? history.state : {}) as Record<string, unknown>;
    history.pushState({ ...base, umhOverlay: id }, '');
    stack.push(id);
    let popped = false;
    const onPop = () => {
      // Seul le calque du dessus réagit, et seulement si son entrée vient d'être retirée
      if (stack[stack.length - 1] !== id || (history.state as { umhOverlay?: string } | null)?.umhOverlay === id) return;
      popped = true;
      stack.pop();
      cb.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (popped) return;
      const i = stack.indexOf(id);
      if (i >= 0) stack.splice(i, 1);
      // Fermé à la main : retirer l'entrée ajoutée, sauf si une autre page a été ouverte entre-temps
      if ((history.state as { umhOverlay?: string } | null)?.umhOverlay === id) history.back();
    };
  }, [active]);
}
