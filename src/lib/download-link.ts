import { base64Url, fromBase64Url } from '@/lib/delivery-approval';

// The download link the production engine hands over grants access to a customer's photographs, so it is
// only ever stored encrypted (AES-256-GCM). The key is derived on the server from a secret that never leaves
// it, and each sealed link is bound to its own delivery, so a stored value cannot be moved to another one.
// Nothing here logs or returns the address except openDownloadUrl, which only the delivery email uses.

const encoder = new TextEncoder();
const LABEL = 'orvell-download-link/1';
/** Hosts MASV serves download links from. */
const MASV_HOSTS = ['massive.io', 'massive.app', 'masv.io'];

/** Whether a value is an https address on a MASV host, with nothing unusual in it. */
export function isMasvDownloadUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\u0000-\u001f<>"'`\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && MASV_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

async function derive(secret: string, purpose: 'encrypt' | 'fingerprint' | 'access'): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveKey']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(LABEL), info: encoder.encode(purpose) };
  return purpose === 'encrypt'
    ? crypto.subtle.deriveKey(params, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    : crypto.subtle.deriveKey(params, base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
}

/** Encrypts the address for storage. The result is different every time, even for the same address. */
export async function sealDownloadUrl(secret: string, deliveryId: string, url: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(deliveryId) }, await derive(secret, 'encrypt'), encoder.encode(url));
  return `v1.${base64Url(iv)}.${base64Url(new Uint8Array(sealed))}`;
}

/** Recovers the address. Fails for another delivery, another key or a changed value; the error says nothing more. */
export async function openDownloadUrl(secret: string, deliveryId: string, sealed: string): Promise<string> {
  const [version, iv, data] = sealed.split('.');
  if (version !== 'v1' || !iv || !data) throw new Error('download link could not be opened');
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(fromBase64Url(iv)), additionalData: encoder.encode(deliveryId) }, await derive(secret, 'encrypt'), Uint8Array.from(fromBase64Url(data)));
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error('download link could not be opened');
  }
}

/** A keyed fingerprint that recognises the same address again without storing or revealing it. */
export async function downloadUrlFingerprint(secret: string, url: string): Promise<string> {
  const mac = await crypto.subtle.sign('HMAC', await derive(secret, 'fingerprint'), encoder.encode(url));
  return Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The secret part of the tracked ORVELL download page address (/d/<token>) for one delivery. Derived from the
 * delivery id with a key that never leaves the server, so every email attempt carries the same address and
 * nothing needs storing but its hash. It names no order and reveals nothing.
 */
export async function downloadAccessToken(secret: string, deliveryId: string): Promise<string> {
  const mac = await crypto.subtle.sign('HMAC', await derive(secret, 'access'), encoder.encode(deliveryId));
  return base64Url(new Uint8Array(mac));
}

/** How the token is stored and looked up: SHA-256, hex. */
export async function hashAccessToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
