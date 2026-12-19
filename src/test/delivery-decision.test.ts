import { describe, expect, it, vi } from 'vitest';
import { deliveryPublicKeyHex, signApproval, verifyApproval } from '@/lib/delivery-approval';
import { decideDelivery, type DecisionDelivery, type DecisionDeps } from '@/lib/delivery-decision';
import { approvalIsValid } from '@/lib/engine-api';

const SECRET = 'test-signing-secret';
const staged: DecisionDelivery = {
  id: '11111111-1111-4111-8111-111111111111', orderId: '22222222-2222-4222-8222-222222222222', orderReference: 'ORV-2026-0001', deliveryVersion: 'v1',
  photoCount: 800, manifestChecksum: 'a'.repeat(64), recipientEmail: 'emma@example.com', registeredEmail: 'Emma@Example.com', status: 'staged',
};
const ADMIN = '33333333-3333-4333-8333-333333333333';

function deps(delivery: DecisionDelivery | null, over: Partial<DecisionDeps> = {}) {
  const approve = vi.fn<DecisionDeps['approve']>(async () => 'approved');
  const reject = vi.fn<DecisionDeps['reject']>(async () => 'rejected');
  const sign = vi.fn(signApproval);
  const all: DecisionDeps = { load: async () => delivery, signingSecret: SECRET, now: () => new Date('2026-12-20T10:00:00.000Z'), newNonce: () => '44444444-4444-4444-8444-444444444444', sign, approve, reject, ...over };
  return { all, approve, reject, sign };
}
const approveInput = { deliveryId: staged.id, adminId: ADMIN, decision: 'approve' as const, reason: '' };

describe('Owner delivery decision', () => {
  it('approving a waiting delivery stores a signature the engine check accepts', async () => {
    const { all, approve } = deps(staged);
    expect(await decideDelivery(approveInput, all)).toEqual({ outcome: 'approved' });
    const saved = approve.mock.calls[0]?.[0];
    expect(saved).toBeDefined();
    if (!saved) return;
    const publicKey = await deliveryPublicKeyHex(SECRET);
    const record = { ...staged, stagedAt: '2026-12-20T09:00:00.000Z', rejectionReason: null, rejectedAt: null, status: 'approved', approvedAt: saved.approvedAt, approvalNonce: saved.nonce, approvalPayload: saved.payload, approvalSignature: saved.signature };
    expect(await approvalIsValid(record, async (payload, signature) => verifyApproval(payload, signature, publicKey))).toBe(true);
    // The same approval stops working for a different file list.
    expect(await approvalIsValid({ ...record, manifestChecksum: 'b'.repeat(64) }, async (payload, signature) => verifyApproval(payload, signature, publicKey))).toBe(false);
  });

  it.each(['approved', 'rejected', 'superseded', 'dispatched', 'downloaded'])('never signs a delivery that is %s', async (status) => {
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

  it('refuses to approve without the signing key or an existing delivery', async () => {
    expect(await decideDelivery(approveInput, deps(staged, { signingSecret: undefined }).all)).toEqual({ outcome: 'signing_unavailable' });
    expect(await decideDelivery(approveInput, deps(null).all)).toEqual({ outcome: 'not_found' });
  });

  it('rejecting releases nothing: no signature and no approval', async () => {
    const { all, approve, reject, sign } = deps(staged);
    expect(await decideDelivery({ deliveryId: staged.id, adminId: ADMIN, decision: 'reject', reason: 'Skin tones too warm' }, all)).toEqual({ outcome: 'rejected' });
    expect(reject).toHaveBeenCalledWith({ deliveryId: staged.id, adminId: ADMIN, reason: 'Skin tones too warm' });
    expect(sign).not.toHaveBeenCalled();
    expect(approve).not.toHaveBeenCalled();
  });
});
