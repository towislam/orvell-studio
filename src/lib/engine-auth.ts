// Request and response authentication for the production engine API, exactly as the engine's contract
// (website_contract.json) defines it. Pure: no database, no environment access.
// ENGINE_API_SECRET proves a request came from the engine and nothing else; it never signs owner approvals.

export const ENGINE_PREFIX = '/api/public/engine/v1';
export const ENGINE_TIMESTAMP_TOLERANCE_SECONDS = 300;
export const ENGINE_MAX_BODY_BYTES = 65_536;

const encoder = new TextEncoder();
const toHex = (bytes: ArrayBuffer | Uint8Array) => Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
const bytesOf = (data: string | Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> => (typeof data === 'string' ? encoder.encode(data) : data);

export async function sha256Hex(data: string | Uint8Array<ArrayBuffer>): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', bytesOf(data)));
}

/** The shared key is used as its UTF-8 bytes, as in the contract's "key_utf8". */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

/** Compares two strings without stopping at the first difference. */
export function constantTimeEqual(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  return difference === 0;
}

/** The path and query exactly as sent, cut from the address text so nothing is decoded or tidied first. */
export function splitRawUrl(url: string): { path: string; query: string } | null {
  const match = /^https?:\/\/[^/?#]+(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/.exec(url);
  if (!match) return null;
  return { path: match[1] ?? '/', query: match[2] ?? '' };
}

export function requestCanonical(parts: { method: string; path: string; timestamp: string; nonce: string; bodyHash: string }): string {
  return ['v1', parts.method, parts.path, parts.timestamp, parts.nonce, parts.bodyHash].join('\n');
}

export function responseCanonical(parts: { status: number; path: string; nonce: string; bodyHash: string }): string {
  return ['v1-response', String(parts.status), parts.path, parts.nonce, parts.bodyHash].join('\n');
}

/** The X-Orvell-Signature value. What the engine does before sending; also used by the tests. */
export async function signEngineRequest(secret: string, request: { method: string; path: string; timestamp: string; nonce: string; body: string | Uint8Array<ArrayBuffer> }): Promise<string> {
  return `v1=${await hmacSha256Hex(secret, requestCanonical({ method: request.method, path: request.path, timestamp: request.timestamp, nonce: request.nonce, bodyHash: await sha256Hex(request.body) }))}`;
}

/** The X-Orvell-Response-Signature value: the exact response body, bound to the nonce of the request it answers. */
export async function signEngineResponse(secret: string, response: { status: number; path: string; nonce: string; body: string }): Promise<string> {
  return `v1=${await hmacSha256Hex(secret, responseCanonical({ status: response.status, path: response.path, nonce: response.nonce, bodyHash: await sha256Hex(response.body) }))}`;
}

/** RFC 4122 name-based UUID (version 5, SHA-1). */
export async function uuidV5(namespace: string, name: string): Promise<string> {
  const ns = namespace.replace(/-/g, '');
  const nsBytes = new Uint8Array(16);
  for (let index = 0; index < 16; index += 1) nsBytes[index] = Number.parseInt(ns.slice(index * 2, index * 2 + 2), 16);
  const nameBytes = encoder.encode(name);
  const input = new Uint8Array(16 + nameBytes.length);
  input.set(nsBytes, 0);
  input.set(nameBytes, 16);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', input)).slice(0, 16);
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x50;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = toHex(hash);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The Idempotency-Key the engine sends with a report: uuid5(namespace, report key + "\n" + sha256 of the body). */
export async function engineIdempotencyKey(namespace: string, reportKey: string, body: string): Promise<string> {
  return uuidV5(namespace, `${reportKey}\n${await sha256Hex(body)}`);
}

export type EngineRequest = {
  method: string;
  /** Full request address, unparsed. */
  url: string;
  /** True when the request arrived over HTTPS. */
  secure: boolean;
  header: (name: string) => string | null;
  /** The body bytes exactly as received. */
  rawBody: Uint8Array<ArrayBuffer>;
};

export type AuthResult = { ok: true; bodyHash: string } | { ok: false };

/**
 * Timestamp within 300 seconds, signature over the exact bytes received, and a nonce never seen before.
 * The nonce is only recorded once the signature has been verified, so strangers cannot fill the record.
 */
export async function authenticateEngineRequest(request: EngineRequest, path: string, secret: string, nowSeconds: number, claimNonce: (nonce: string) => Promise<boolean>): Promise<AuthResult> {
  const timestamp = request.header('x-orvell-timestamp') ?? '';
  const nonce = request.header('x-orvell-nonce') ?? '';
  const signature = request.header('x-orvell-signature') ?? '';
  if (!/^\d{1,12}$/.test(timestamp) || Math.abs(Number(timestamp) - nowSeconds) > ENGINE_TIMESTAMP_TOLERANCE_SECONDS) return { ok: false };
  if (!/^[\x21-\x7e]{1,128}$/.test(nonce)) return { ok: false };
  const bodyHash = await sha256Hex(request.rawBody);
  const expected = `v1=${await hmacSha256Hex(secret, requestCanonical({ method: request.method, path, timestamp, nonce, bodyHash }))}`;
  if (!constantTimeEqual(expected, signature)) return { ok: false };
  if (!(await claimNonce(nonce))) return { ok: false };
  return { ok: true, bodyHash };
}
