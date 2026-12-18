// Request authentication for the production engine API. Pure: no database, no environment access.
// ENGINE_API_SECRET proves a request came from the engine and nothing else; it never signs owner approvals.

export const ENGINE_PREFIX = '/api/public/engine/v1';
export const ENGINE_TIMESTAMP_TOLERANCE_SECONDS = 300;
export const ENGINE_MAX_BODY_BYTES = 16_384;

const encoder = new TextEncoder();
const toHex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

/** Compares two strings without stopping at the first difference. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

/** The path and query exactly as sent, cut from the address text so nothing is decoded or tidied first. */
export function splitRawUrl(url: string): { path: string; query: string } | null {
  const match = /^https?:\/\/[^/?#]+(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/.exec(url);
  if (!match) return null;
  return { path: match[1] ?? '/', query: match[2] ?? '' };
}

/**
 * Only plain lowercase segments are accepted. Percent encoding (including %2F), duplicate or trailing
 * slashes, dot segments and uppercase letters are refused rather than normalised.
 */
export function isCanonicalEnginePath(path: string): boolean {
  return /^\/api\/public\/engine\/v1(\/[a-z0-9-]+)+$/.test(path);
}

export type CanonicalParts = { method: string; path: string; query: string; timestamp: string; keyId: string; bodyHash: string };

export function canonicalRequestString(parts: CanonicalParts): string {
  return [parts.method, parts.path, parts.query, parts.timestamp, parts.keyId, parts.bodyHash].join('\n');
}

/** What the engine does before sending; also used by the tests. */
export async function signEngineRequest(secret: string, request: { method: string; path: string; timestamp: number; keyId: string; body: string }): Promise<string> {
  const bodyHash = await sha256Hex(request.body);
  return hmacSha256Hex(secret, canonicalRequestString({ method: request.method, path: request.path, query: '', timestamp: String(request.timestamp), keyId: request.keyId, bodyHash }));
}

export type EngineRequest = {
  method: string;
  /** Full request address, unparsed. */
  url: string;
  /** True when the request arrived over HTTPS. */
  secure: boolean;
  header: (name: string) => string | null;
  rawBody: string;
};

export type AuthResult = { ok: true; path: string; bodyHash: string; keyId: string } | { ok: false; status: number; error: string };

export async function authenticateEngineRequest(request: EngineRequest, secret: string | undefined, nowSeconds: number): Promise<AuthResult> {
  if (!request.secure) return { ok: false, status: 400, error: 'https_required' };
  const raw = splitRawUrl(request.url);
  if (!raw || !isCanonicalEnginePath(raw.path)) return { ok: false, status: 400, error: 'non_canonical_path' };
  // No endpoint takes query parameters, so any query string is refused instead of being signed around.
  if (raw.query !== '' || request.url.includes('?')) return { ok: false, status: 400, error: 'unexpected_query' };
  if (encoder.encode(request.rawBody).length > ENGINE_MAX_BODY_BYTES) return { ok: false, status: 413, error: 'body_too_large' };
  if (!secret) return { ok: false, status: 503, error: 'engine_not_configured' };

  const denied: AuthResult = { ok: false, status: 401, error: 'unauthorized' };
  const keyId = request.header('x-engine-key-id') ?? '';
  const timestamp = request.header('x-engine-timestamp') ?? '';
  const signature = request.header('x-engine-signature') ?? '';
  if (!/^[a-z0-9_]{1,64}$/.test(keyId) || !/^\d{9,11}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) return denied;
  if (Math.abs(nowSeconds - Number(timestamp)) > ENGINE_TIMESTAMP_TOLERANCE_SECONDS) return denied;

  const bodyHash = await sha256Hex(request.rawBody);
  const expected = await hmacSha256Hex(secret, canonicalRequestString({ method: request.method, path: raw.path, query: '', timestamp, keyId, bodyHash }));
  if (!constantTimeEqual(expected, signature)) return denied;
  return { ok: true, path: raw.path, bodyHash, keyId };
}
