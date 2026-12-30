import type { ReactNode } from 'react';
import { useSettings } from '../lib/store';

/** Ce que le mode simple cache */
export function Extra({ children }: { children: ReactNode }) {
  return useSettings().simpleMode ? null : <>{children}</>;
}
