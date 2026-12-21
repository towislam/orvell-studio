import { describe, expect, it, vi } from 'vitest';
import { approvalKeyInfo, seedFromSecret, signDecision, verifyDecision } from '@/lib/delivery-approval';
import { decideDelivery, type DecisionDelivery, type DecisionDeps } from '@/lib/delivery-decision';

// A key generated for these tests only; never a production or contract key.
const SECRET = 'test-signing-secret';
const staged: DecisionDelivery = {
  id: '11111111-1111-4111-8111-111111111111', orderId: '22222222-2222-4222-8222-222222222222', orderReference: 'ORV-2026-0001', deliveryVersion: '1',
  photoCount: 800, manifestChecksum: 'a'.repeat(64), recipientEmail: 'emma@example.com', registeredEmail: 'Emma@Example.com', status: 'staged',
};
const ADMIN = '33333333-3333-4333-8333-333333333333';

function deps(delivery: DecisionDelivery | null, over: Partial<DecisionDeps> = {}) {
  const approve = vi.fn<DecisionDeps['approve']>(async () => 'approved');
  const reject = vi.fn<DecisionDeps['reject']>(async () => 'rejected');
  const sign = vi.fn<DecisionDeps['sign']>(async (payload, secret) => signDecision(payload, await seedFromSecret(secret)));
  const all: DecisionDeps = { load: async () => delivery, signingSecret: SECRET, now: () => new Date('2026-12-20T10:00:00.000Z'), newNonce: () => '44444444-4444-4444-8444-444444444444', sign, approve, reject, ...over };
  return { all, approve, reject, sign };
}
const approveInput = { deliveryId: staged.id, adminId: ADMIN, decision: 'approve' as const, reason: '' };
const rejectInput = { deliveryId: staged.id, adminId: ADMIN, decision: 'reject' as const, reason: 'Skin tones too warm' };
const publicKey = async () => (await approvalKeyInfo(await seedFromSecret(SECRET))).publicKeyB64;

describe('Owner delivery decision', () => {
  it('approving a waiting delivery stores an envelope that verifies and expires after exactly 72 hours', async () => {
    const { all, approve } = deps(staged);
    expect(await decideDelivery(approveInput, all)).toEqual({ outcome: 'approved' });
    const saved = approve.mock.calls[0]?.[0];
    expect(saved?.envelope.format).toBe('orvell-approval/1');
    if (!saved) return;
    expect(verifyDecision(saved.envelope, await publicKey())).toEqual({
      type: 'orvell.delivery.decision', decision: 'approved', nonce: '44444444-4444-4444-8444-444444444444', order_id: staged.orderId, order_reference: 'ORV-2026-0001',
      delivery_version: 1, manifest_sha256: 'a'.repeat(64), photo_count: 800, recipient_email: 'emma@example.com',
      issued_at: '2026-12-20T10:00:00.000Z', expires_at: '2026-12-23T10:00:00.000Z', actor: `admin:${ADMIN}`,
    });
    // A changed envelope no longer verifies.
    expect(verifyDecision({ ...saved.envelope, payload: `${saved.envelope.payload.slice(0, -2)}AA` }, await publicKey())).toBeNull();
  });

  it.each(['approved', 'approval_invalid', 'rejected', 'superseded', 'dispatched', 'downloaded'])('never signs an approval for a delivery that is %s', async (status) => {
    const { all, approve, sign } = deps({ ...staged, status });
    expect(await decideDelivery(approveInput, all)).toEqual({ outcome: 'not_staged' });
    expect(sign).not.toHaveBeenCalled();
    expect(approve).not.toHaveBeenCalled();
  });

  it('refuses to approve when the photographer email has changed', async () => {
    const { all, sign } = deps({ ...staged, registeredEmail: 'other@example.com' });
    expect(await decideDelivery(approveInput, all)).toEqual({ outcome: 'recipient_changed' });
    expect(sign).not.toHaveBeenCalled();
  });

  it('refuses to approve a cancelled order, still allows rejecting it, and approves again once reinstated', async () => {
    const cancelled = deps({ ...staged, cancelled: true });
    expect(await decideDelivery(approveInput, cancelled.all)).toEqual({ outcome: 'order_cancelled' });
    expect(cancelled.sign).not.toHaveBeenCalled();
    expect(cancelled.approve).not.toHaveBeenCalled();
    expect(await decideDelivery(rejectInput, cancelled.all)).toEqual({ outcome: 'rejected' });
    expect(await decideDelivery(approveInput, deps({ ...staged, cancelled: false }).all)).toEqual({ outcome: 'approved' });
  });

  it('refuses to decide without the signing key or an existing delivery', async () => {
    expect(await decideDelivery(approveInput, deps(staged, { signingSecret: undefined }).all)).toEqual({ outcome: 'signing_unavailable' });
    expect(await decideDelivery(rejectInput, deps(staged, { signingSecret: undefined }).all)).toEqual({ outcome: 'signing_unavailable' });
    expect(await decideDelivery(approveInput, deps(null).all)).toEqual({ outcome: 'not_found' });
  });

  it.each(['staged', 'approved'])('rejecting a %s delivery signs a rejection in the same envelope and never an approval', async (status) => {
    const { all, approve, reject } = deps({ ...staged, status });
    expect(await decideDelivery(rejectInput, all)).toEqual({ outcome: 'rejected' });
    expect(approve).not.toHaveBeenCalled();
    const saved = reject.mock.calls[0]?.[0];
    expect(saved?.reason).toBe('Skin tones too warm');
    if (!saved) return;
    const payload = verifyDecision(saved.envelope, await publicKey());
    expect(payload?.decision).toBe('rejected');
    // Twelve fields, the same as an approval: the reason stays on the website.
    expect(Object.keys(payload ?? {}).sort()).toEqual(['actor', 'decision', 'delivery_version', 'expires_at', 'issued_at', 'manifest_sha256', 'nonce', 'order_id', 'order_reference', 'photo_count', 'recipient_email', 'type']);
  });

  it.each(['rejected', 'superseded', 'dispatched', 'downloaded'])('cannot reject a delivery that is %s', async (status) => {
    const { all, reject, sign } = deps({ ...staged, status });
    expect(await decideDelivery(rejectInput, all)).toEqual({ outcome: 'not_active' });
    expect(sign).not.toHaveBeenCalled();
    expect(reject).not.toHaveBeenCalled();
  });
});
