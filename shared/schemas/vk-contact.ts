const vkUrl = /^(https?:\/\/)?(?:www\.)?vk\.(?:com|ru)([/?#].*)?$/i;
const vkHandle = /^[A-Za-z0-9](?:[A-Za-z0-9_]|(?:\.(?!\.))){3,30}[A-Za-z0-9]$/;

/** Keep the original path, query and fragment, including their case and escapes. */
export function normalizeVkContactUrl(value: string): string | null {
  const match = vkUrl.exec(value);
  if (!match || match[0] !== value || /[\s\\\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) return null;
  const [, scheme = '', suffix = ''] = match;
  return scheme.toLowerCase() + 'vk.ru' + suffix;
}

export function isVkContact(value: string): boolean {
  return value.length <= 255 && (vkHandle.test(value) || normalizeVkContactUrl(value) !== null);
}

export function vkContactLink(value: string): string {
  const url = normalizeVkContactUrl(value);
  if (url) return /^https?:\/\//.test(url) ? url : `https://${url}`;
  return vkHandle.test(value) ? `https://vk.ru/${value}` : '';
}
