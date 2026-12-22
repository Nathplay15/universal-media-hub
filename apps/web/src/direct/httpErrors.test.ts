import { describe, expect, it } from 'vitest';
import { readableError } from './http';

describe('messages système', () => {
  it('traduit les délais dépassés', () => {
    for (const m of ['timeout', 'Read timed out', 'signal timed out', 'The operation timed out.', 'signal is aborted without reason', 'The user aborted a request.', 'java.net.SocketTimeoutException: timeout', 'failed to connect to /192.168.1.2 (port 8096) after 20000ms'])
      expect(readableError(m), m).toBe('Le serveur a mis trop de temps à répondre');
  });
  it('laisse les autres textes', () => {
    for (const m of ['Accès refusé (HTTP 401)', 'Chromecast : délai dépassé', 'Lecture interrompue']) expect(readableError(m)).toBe(m);
  });
});
