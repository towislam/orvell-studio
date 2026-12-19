import { ed25519 } from '@noble/curves/ed25519.js';

// The owner's decision on a delivery, in the engine's "orvell-approval/1" format. Approvals and rejections
// share one envelope and differ only in the "decision" field. The private key exists only on the website's
// server; the production engine holds the matching public key, so it can check a decision but never write one.

export const ENVELOPE_FORMAT = 'orvell-approval/1';
export const DECISION_TYPE = 'orvell.delivery.decision';
/** A decision is valid for at most 72 hours from the moment the owner makes it. */
export const DECISION_VALID_HOURS = 72;

export type DecisionPayload = {
  type: typeof DECISION_TYPE;
  decision: 'approved' | 'rejected';
  nonce: string;
  order_id: string;
  order_reference: string;
  delivery_version: number;
  manifest_sha256: string;
  photo_count: number;
  recipient_email: string;
  /** ISO 8601 in UTC with milliseconds, e.g. 2026-12-18T12:00:00.000Z */
  issued_at: string;
  expires_at: string;
  /** "admin:" followed by the administrator's account id. */
  actor: string;
};

export type DecisionEnvelope = { format: typeof ENVELOPE_FORMAT; kid: string; payload: string; signature: string };

const encoder = new TextEncoder();

/** Canonical JSON: keys in sorted order at every level, no spaces, UTF-8. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const binary = (bytes: Uint8Array) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
export const base64 = (bytes: Uint8Array) => btoa(binary(bytes));
/** URL-safe base64 without padding. */
export const base64Url = (bytes: Uint8Array) => base64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function fromBase64Url(text: string): Uint8Array {
  const raw = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

/** The stored secret is random text; its SHA-256 is the 32-byte Ed25519 seed. */
export async function seedFromSecret(secret: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(secret)));
}

/** What the engine needs to check decisions: the key name and the raw public key in base64. Not secret. */
export async function approvalKeyInfo(seed: Uint8Array): Promise<{ kid: string; publicKeyB64: string }> {
  const publicKey = ed25519.getPublicKey(seed);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(publicKey)));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return { kid: `web-${hex.slice(0, 12)}`, publicKeyB64: base64(publicKey) };
}

export async function signDecision(payload: DecisionPayload, seed: Uint8Array): Promise<DecisionEnvelope> {
  const data = encoder.encode(canonicalJson(payload));
  const { kid } = await approvalKeyInfo(seed);
  return { format: ENVELOPE_FORMAT, kid, payload: base64Url(data), signature: base64Url(ed25519.sign(data, seed)) };
}

/** Returns the signed payload when the envelope verifies against the public key, otherwise null. */
export function verifyDecision(envelope: DecisionEnvelope, publicKeyB64: string): DecisionPayload | null {
  try {
    if (envelope.format !== ENVELOPE_FORMAT) return null;
    const data = fromBase64Url(envelope.payload);
    const publicKey = Uint8Array.from(atob(publicKeyB64), (char) => char.charCodeAt(0));
    if (!ed25519.verify(fromBase64Url(envelope.signature), data, publicKey, { zip215: false })) return null;
    return JSON.parse(new TextDecoder().decode(data)) as DecisionPayload;
  } catch {
    return null;
  }
}
