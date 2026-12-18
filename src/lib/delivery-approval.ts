import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex, hexToBytes } from '@noble/curves/utils.js';

// Owner approvals are signed with a private key only the website's server holds. The production engine
// holds the matching public key, so it can check an approval but can never write one for itself.

export type ApprovalFields = {
  orderId: string;
  orderReference: string;
  deliveryVersion: string;
  manifestChecksum: string;
  photoCount: number;
  recipientEmail: string;
  /** ISO 8601 in UTC with milliseconds, e.g. 2026-12-17T01:20:00.000Z */
  approvedAt: string;
  approvalNonce: string;
};

/** The exact text that is signed: nine lines joined by a single line feed, no trailing line feed, UTF-8. */
export function buildApprovalPayload(fields: ApprovalFields): string {
  const lines = [
    'ORVELL_DELIVERY_APPROVAL_V2',
    `order_id:${fields.orderId}`,
    `order_reference:${fields.orderReference}`,
    `delivery_version:${fields.deliveryVersion}`,
    `manifest_checksum:${fields.manifestChecksum}`,
    `photo_count:${fields.photoCount}`,
    `recipient_email:${fields.recipientEmail}`,
    `approved_at:${fields.approvedAt}`,
    `approval_nonce:${fields.approvalNonce}`,
  ];
  if (lines.some((line) => /[\r\n]/.test(line))) throw new Error('approval field contains a line break');
  return lines.join('\n');
}

const encoder = new TextEncoder();

/** The stored secret is random text; its SHA-256 is the 32-byte Ed25519 private key. */
async function privateKey(secret: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(secret)));
}

export async function deliveryPublicKeyHex(secret: string): Promise<string> {
  return bytesToHex(ed25519.getPublicKey(await privateKey(secret)));
}

export async function signApproval(payload: string, secret: string): Promise<string> {
  return bytesToHex(ed25519.sign(encoder.encode(payload), await privateKey(secret)));
}

export function verifyApproval(payload: string, signatureHex: string, publicKeyHex: string): boolean {
  try {
    return ed25519.verify(hexToBytes(signatureHex), encoder.encode(payload), hexToBytes(publicKeyHex), { zip215: false });
  } catch {
    return false;
  }
}
