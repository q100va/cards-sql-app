import { environment } from '../../../environments/environment';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sha256 = /^[0-9a-f]{64}$/;

export type ImportEntity = 'users' | 'homes' | 'seniors' | 'volunteers' | 'birthdays';
export type PendingImport = { key: string; fingerprint?: string };

function storageKey(entity: ImportEntity, actorId: number): string {
  return `cards.${entity}-import.pending.v1:${environment.apiUrl}:${actorId}`;
}

export function readPendingImport(actorId: number, entity: ImportEntity = 'users'): PendingImport | null {
  const stored = sessionStorage.getItem(storageKey(entity, actorId));
  if (!stored) return null;
  if (uuid.test(stored)) return { key: stored };
  const pending: unknown = JSON.parse(stored);
  if (typeof pending !== 'object' || pending === null || !('key' in pending) ||
      typeof pending.key !== 'string' || !uuid.test(pending.key)) return null;
  const fingerprint = 'fingerprint' in pending && typeof pending.fingerprint === 'string' && sha256.test(pending.fingerprint)
    ? pending.fingerprint : undefined;
  return { key: pending.key, fingerprint };
}

export function storePendingImport(actorId: number, pending: Required<PendingImport>, entity: ImportEntity = 'users'): void {
  const { key, fingerprint } = pending;
  sessionStorage.setItem(storageKey(entity, actorId), JSON.stringify({ key, fingerprint }));
}

export function clearPendingImport(actorId: number, key: string, entity: ImportEntity = 'users'): void {
  if (readPendingImport(actorId, entity)?.key === key) sessionStorage.removeItem(storageKey(entity, actorId));
}

export async function fingerprintImportFile(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
