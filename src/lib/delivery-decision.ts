import { DECISION_TYPE, DECISION_VALID_HOURS, type DecisionEnvelope, type DecisionPayload } from '@/lib/delivery-approval';

// The owner's decision on a finished delivery. Pure: the database and the signing key are supplied by the
// caller so the rules can be tested. Approvals and rejections are both signed, in the same envelope, and
// only the owner's own action ever produces one.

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
  /** The order is cancelled on the website (retention history). It can be rejected but never approved. */
  cancelled?: boolean;
};

export type DecisionOutcome = 'approved' | 'rejected' | 'not_found' | 'not_staged' | 'not_active' | 'recipient_changed' | 'order_cancelled' | 'signing_unavailable' | 'failed';
export type DecisionResult = { outcome: DecisionOutcome };
export type SignedDecision = { deliveryId: string; adminId: string; nonce: string; issuedAt: string; expiresAt: string; envelope: DecisionEnvelope };

export type DecisionDeps = {
  load: (deliveryId: string) => Promise<DecisionDelivery | null>;
  signingSecret: string | undefined;
  now: () => Date;
  newNonce: () => string;
  sign: (payload: DecisionPayload, secret: string) => Promise<DecisionEnvelope>;
  approve: (input: SignedDecision) => Promise<string>;
  reject: (input: SignedDecision & { reason: string }) => Promise<string>;
};

const known: readonly DecisionOutcome[] = ['approved', 'rejected', 'not_found', 'not_staged', 'not_active', 'recipient_changed', 'order_cancelled'];
const asOutcome = (value: string): DecisionOutcome => ((known as readonly string[]).includes(value) ? (value as DecisionOutcome) : 'failed');
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export async function decideDelivery(input: { deliveryId: string; adminId: string; decision: 'approve' | 'reject'; reason: string }, deps: DecisionDeps): Promise<DecisionResult> {
  const delivery = await deps.load(input.deliveryId);
  if (!delivery) return { outcome: 'not_found' };
  const approving = input.decision === 'approve';
  // Approve: only a version still waiting. Reject: a waiting version, or an approval not yet used (a withdrawal).
  if (approving && delivery.status !== 'staged') return { outcome: 'not_staged' };
  // Same rule as the engine (retention.cancelled_orders): a cancelled order is never approved or dispatched.
  if (approving && delivery.cancelled) return { outcome: 'order_cancelled' };
  if (!approving && delivery.status !== 'staged' && delivery.status !== 'approved') return { outcome: 'not_active' };
  if (approving && !same(delivery.registeredEmail, delivery.recipientEmail)) return { outcome: 'recipient_changed' };
  if (!deps.signingSecret) return { outcome: 'signing_unavailable' };
  if (!/^[1-9]\d{0,8}$/.test(delivery.deliveryVersion)) return { outcome: 'failed' };

  const issued = deps.now();
  const issuedAt = issued.toISOString();
  const expiresAt = new Date(issued.getTime() + DECISION_VALID_HOURS * 3_600_000).toISOString();
  const nonce = deps.newNonce();
  const envelope = await deps.sign(
    {
      type: DECISION_TYPE,
      decision: approving ? 'approved' : 'rejected',
      nonce,
      order_id: delivery.orderId,
      order_reference: delivery.orderReference,
      delivery_version: Number(delivery.deliveryVersion),
      manifest_sha256: delivery.manifestChecksum,
      photo_count: delivery.photoCount,
      // Exactly the address the engine staged the version for.
      recipient_email: delivery.recipientEmail,
      issued_at: issuedAt,
      expires_at: expiresAt,
      actor: `admin:${input.adminId}`,
    },
    deps.signingSecret,
  );
  const signed: SignedDecision = { deliveryId: delivery.id, adminId: input.adminId, nonce, issuedAt, expiresAt, envelope };
  return { outcome: asOutcome(approving ? await deps.approve(signed) : await deps.reject({ ...signed, reason: input.reason })) };
}
