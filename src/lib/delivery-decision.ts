import { buildApprovalPayload } from '@/lib/delivery-approval';

// The owner's decision on a finished delivery. Pure: the database and the signing key are supplied by the
// caller so the rules can be tested. Only an approval is ever signed, and only for a version still waiting.

export type DecisionDelivery = {
  id: string;
  orderId: string;
  orderReference: string;
  deliveryVersion: string;
  photoCount: number;
  manifestChecksum: string;
  /** The address the version was prepared for. */
  recipientEmail: string;
  /** The photographer's address on record now. */
  registeredEmail: string;
  status: string;
};

export type DecisionOutcome = 'approved' | 'rejected' | 'not_found' | 'not_staged' | 'not_active' | 'recipient_changed' | 'signing_unavailable' | 'failed';
export type DecisionResult = { outcome: DecisionOutcome };

export type DecisionDeps = {
  load: (deliveryId: string) => Promise<DecisionDelivery | null>;
  signingSecret: string | undefined;
  now: () => Date;
  newNonce: () => string;
  sign: (payload: string, secret: string) => Promise<string>;
  approve: (input: { deliveryId: string; adminId: string; nonce: string; approvedAt: string; payload: string; signature: string }) => Promise<string>;
  reject: (input: { deliveryId: string; adminId: string; reason: string }) => Promise<string>;
};

const known: readonly DecisionOutcome[] = ['approved', 'rejected', 'not_found', 'not_staged', 'not_active', 'recipient_changed'];
const asOutcome = (value: string): DecisionOutcome => ((known as readonly string[]).includes(value) ? (value as DecisionOutcome) : 'failed');

export async function decideDelivery(input: { deliveryId: string; adminId: string; decision: 'approve' | 'reject'; reason: string }, deps: DecisionDeps): Promise<DecisionResult> {
  if (input.decision === 'reject') return { outcome: asOutcome(await deps.reject({ deliveryId: input.deliveryId, adminId: input.adminId, reason: input.reason })) };

  const delivery = await deps.load(input.deliveryId);
  if (!delivery) return { outcome: 'not_found' };
  if (delivery.status !== 'staged') return { outcome: 'not_staged' };
  const recipient = delivery.registeredEmail.toLowerCase();
  if (recipient !== delivery.recipientEmail.toLowerCase()) return { outcome: 'recipient_changed' };
  if (!deps.signingSecret) return { outcome: 'signing_unavailable' };

  const approvedAt = deps.now().toISOString();
  const nonce = deps.newNonce();
  const payload = buildApprovalPayload({
    orderId: delivery.orderId,
    orderReference: delivery.orderReference,
    deliveryVersion: delivery.deliveryVersion,
    manifestChecksum: delivery.manifestChecksum,
    photoCount: delivery.photoCount,
    recipientEmail: recipient,
    approvedAt,
    approvalNonce: nonce,
  });
  const signature = await deps.sign(payload, deps.signingSecret);
  return { outcome: asOutcome(await deps.approve({ deliveryId: delivery.id, adminId: input.adminId, nonce, approvedAt, payload, signature })) };
}
