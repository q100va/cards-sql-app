import { normalizeVkContactUrl } from './vk-contact.js';
const websiteParts = /^(https?:\/\/)?([^/]+)(\/.*)?$/iu;
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const topLevelDomain = /^(?:[a-z]{2,}|xn--[a-z0-9-]+)$/;
/** Normalize only the scheme and hostname. Retain the optional scheme and the original path. */
export function normalizeWebsiteUrl(value) {
    const vk = normalizeVkContactUrl(value);
    if (vk)
        return vk;
    if (/[\s\\\p{Cc}\p{Cs}]/u.test(value) || /\p{Cf}/u.test(value.replace(/[\u200c\u200d]/gu, '')))
        return null;
    const parts = websiteParts.exec(value);
    if (!parts)
        return null;
    const [, scheme = '', host, path = ''] = parts;
    // Reject authority syntax that URL parsing could otherwise accept or normalize away.
    if (/[:@%?#\[\]]/.test(host))
        return null;
    let hostname;
    try {
        // The WHATWG host parser performs Unicode ToASCII.
        hostname = new URL('https://' + host).hostname;
    }
    catch {
        return null;
    }
    const labels = hostname.split('.');
    if (hostname.length > 253 || labels.length < 2 || labels.some(label => !dnsLabel.test(label)) ||
        !topLevelDomain.test(labels[labels.length - 1]))
        return null;
    if (labels.some(label => label.startsWith('xn--'))) {
        try {
            // WHATWG allows ASCII-only fallback on IDNA errors. An equivalent Unicode
            // dot invokes the non-ASCII check while preserving the same DNS labels.
            const unicodeDomain = hostname.replace('.', '\u3002');
            if (new URL('https://' + unicodeDomain).hostname !== hostname)
                return null;
        }
        catch {
            return null;
        }
    }
    return scheme.toLowerCase() + hostname + path;
}
export function isWebsiteUrl(value) {
    return normalizeWebsiteUrl(value) !== null;
}
