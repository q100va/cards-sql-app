import { environment } from '../../../environments/environment';

const keyPrefix = `cards.users-import.pending.v1:${environment.apiUrl}:`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function readPendingImport(actorId: number): string | null {
  const key = sessionStorage.getItem(keyPrefix + actorId);
  return key && uuid.test(key) ? key : null;
}

export function storePendingImport(actorId: number, key: string): void {
  sessionStorage.setItem(keyPrefix + actorId, key);
}

export function clearPendingImport(actorId: number, key: string): void {
  if (readPendingImport(actorId) === key) sessionStorage.removeItem(keyPrefix + actorId);
}
