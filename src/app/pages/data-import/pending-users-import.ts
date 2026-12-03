import { environment } from '../../../environments/environment';

const keyPrefix = `cards.users-import.pending.v1:${environment.apiUrl}:`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sha256 = /^[0-9a-f]{64}$/;

export type PendingImport = { key: string; fingerprint?: string };

export function readPendingImport(actorId: number): PendingImport | null {
  const stored = sessionStorage.getItem(keyPrefix + actorId);
  if (!stored) return null;
  if (uuid.test(stored)) return { key: stored };
  const pending: unknown = JSON.parse(stored);
  if (typeof pending !== 'object' || pending === null || !('key' in pending) ||
      typeof pending.key !== 'string' || !uuid.test(pending.key)) return null;
  const fingerprint = 'fingerprint' in pending && typeof pending.fingerprint === 'string' && sha256.test(pending.fingerprint)
    ? pending.fingerprint : undefined;
  return { key: pending.key, fingerprint };
}

export function storePendingImport(actorId: number, pending: Required<PendingImport>): void {
  const { key, fingerprint } = pending;
  sessionStorage.setItem(keyPrefix + actorId, JSON.stringify({ key, fingerprint }));
}

export function clearPendingImport(actorId: number, key: string): void {
  if (readPendingImport(actorId)?.key === key) sessionStorage.removeItem(keyPrefix + actorId);
}

export async function fingerprintImportFile(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
