import { describe, expect, it } from 'vitest';
import { isProductionOrder, isTestOrder, planTestOrder, TEST_ORDER_PAYMENT_STATUS, testOrderInputSchema } from '@/lib/test-orders';
import { summariseOrders } from '@/lib/order-workflow';
import { handleStripeWebhook } from '@/lib/stripe-webhook';

const input = { packageName: 'ESSENTIAL', email: 'Owner@Example.com ', name: 'Owner', businessName: 'ORVELL Test Studio', purpose: 'First full-gallery production test' };

describe('owner test orders', () => {
  it('uses the real package from the catalogue, a zero amount and no payment claim', () => {
    const plan = planTestOrder(input, 'admin-1', new Date('2027-01-05T10:00:00Z'));
    expect(plan).toMatchObject({ packageName: 'ESSENTIAL', photographCount: 300, amountPence: 0, email: 'owner@example.com' });
    expect(plan.packageName).not.toContain('(TEST)');
    expect(plan.note).toContain('No payment was taken or recorded');
    expect(plan.note).toContain('admin-1');
  });

  it('refuses an unknown package, a bad email or a missing purpose', () => {
    expect(testOrderInputSchema.safeParse({ ...input, packageName: 'FREE' }).success).toBe(false);
    expect(testOrderInputSchema.safeParse({ ...input, email: 'nope' }).success).toBe(false);
    expect(testOrderInputSchema.safeParse({ ...input, purpose: ' ' }).success).toBe(false);
    // The browser can never name a price, status or reference: unknown keys are dropped.
    const parsed = testOrderInputSchema.parse({ ...input, amountPence: 99, payment_status: 'paid' });
    expect(parsed).not.toHaveProperty('amountPence');
    expect(parsed).not.toHaveProperty('payment_status');
  });

  it('is a production order without being paid, and only without a Stripe reference', () => {
    expect(isProductionOrder({ payment_status: TEST_ORDER_PAYMENT_STATUS, stripe_payment_reference: null })).toBe(true);
    expect(isTestOrder({ payment_status: TEST_ORDER_PAYMENT_STATUS, stripe_payment_reference: 'pi_1' })).toBe(false);
    expect(isProductionOrder({ payment_status: 'paid', stripe_payment_reference: 'pi_1' })).toBe(true);
    expect(isProductionOrder({ payment_status: 'paid', stripe_payment_reference: null })).toBe(false);
    expect(isProductionOrder({ payment_status: 'pending', stripe_payment_reference: null })).toBe(false);
  });

  it('is never counted as revenue', () => {
    const summary = summariseOrders([
      { workflow_status: 'awaiting_file_upload', payment_status: 'paid', amount_pence: 12000 },
      { workflow_status: 'awaiting_file_upload', payment_status: 'waived_test' as 'paid', amount_pence: 0 },
    ]);
    expect(summary.paidRevenuePence).toBe(12000);
  });

  it('leaves Stripe validation unchanged: an unpaid or £0 checkout still creates nothing', async () => {
    const created: unknown[] = [];
    const body = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', livemode: true, data: { object: { id: 'cs_live_1', payment_status: 'no_payment_required' } } });
    const { signStripePayload } = await import('@/lib/stripe-webhook');
    const now = 1_800_000_000;
    const header = `t=${now},v1=${await signStripePayload('whsec_live', String(now), body)}`;
    const result = await handleStripeWebhook(body, header, {
      secrets: { live: 'whsec_live' }, nowSeconds: now,
      retrieveCheckoutSession: async () => ({ id: 'cs_live_1', livemode: true, payment_status: 'no_payment_required', amount_total: 0, currency: 'gbp', mode: 'payment', payment_link: 'plink_1' }),
      livePaymentLinkUrl: async () => null,
      createOrder: async (order) => { created.push(order); return { id: 'x' }; },
      recordPaidException: async () => undefined,
    });
    expect(result.body).toMatchObject({ outcome: 'ignored', reason: 'not_paid' });
    expect(created).toHaveLength(0);
  });
});
