import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const LINK = 'https://buy.stripe.com/freeTrialLinkForTests';
vi.mock('@/lib/pricing-catalog', async (original) => {
  const real = await original<typeof import('@/lib/pricing-catalog')>();
  return { ...real, freeTrial: { ...real.freeTrial, paymentUrl: 'https://buy.stripe.com/freeTrialLinkForTests' } };
});

import { confirmationEmailData, type OrderForEmail } from '@/lib/order-emails';
import { packages } from '@/lib/pricing-catalog';
import { processCheckoutSession, type ProcessDeps, type StripeOrderInput } from '@/lib/stripe-webhook';
import { fileCountAllowed } from '@/lib/upload-invitations';

const ref = { eventId: 'evt_1', eventType: 'checkout.session.completed', sessionId: 'cs_1', livemode: true };
const trial = { id: 'cs_1', livemode: true, payment_status: 'no_payment_required', mode: 'payment', amount_total: 0, amount_subtotal: 0, currency: 'gbp', payment_link: 'plink_1', payment_intent: null, customer_details: { email: 'Sam@Example.com', name: 'Sam Lee' } };

function run(session: Record<string, unknown>, url: string, used = false) {
  const orders: StripeOrderInput[] = [];
  const refused: string[] = [];
  const deps: ProcessDeps = {
    retrieveCheckoutSession: async () => session,
    livePaymentLinkUrl: async () => url,
    createOrder: async (order) => { orders.push(order); return { id: 'o1' }; },
    recordPaidException: async (e) => { refused.push(e.reason); },
    freeTrialUsed: async (email, reference) => { expect([email, reference]).toEqual(['sam@example.com', 'cs_1']); return used; },
  };
  return processCheckoutSession({ ...ref, livemode: session['livemode'] as boolean }, deps).then((result) => ({ result, orders, refused }));
}

describe('free trial checkout', () => {
  it.each(['no_payment_required', 'paid'])('creates a £0 order of 20 photographs (%s)', async (payment_status) => {
    const { result, orders } = await run({ ...trial, payment_status }, LINK);
    expect(result.outcome).toBe('order_created');
    expect(orders[0]).toMatchObject({ packageName: 'FREE TRIAL', photographCount: 20, amountPence: 0, paymentReference: 'cs_1' });
  });
  it('uses the full name typed at checkout, also when Stripe sends no billing name', async () => {
    const { orders } = await run({ ...trial, customer_details: { email: 'Sam@Example.com', name: null, individual_name: 'Sam Lee', business_name: 'Lee Studio' } }, LINK);
    expect(orders[0]?.customer).toMatchObject({ name: 'Sam Lee', business_name: 'Lee Studio' });
  });
  it('never turns a £0 checkout of a paid package into an order', async () => {
    const classic = packages[1]!.paymentUrl;
    expect(await run(trial, classic)).toMatchObject({ result: { outcome: 'ignored', reason: 'not_paid' }, orders: [] });
    expect(await run({ ...trial, payment_status: 'paid' }, classic)).toMatchObject({ refused: ['amount_does_not_match_package'], orders: [] });
    expect((await run(trial, 'https://buy.stripe.com/other')).orders).toEqual([]);
  });
  it('refuses a trial link that is not £0, and a second trial for the same person', async () => {
    expect((await run({ ...trial, payment_status: 'paid', amount_total: 0, amount_subtotal: 500 }, LINK)).refused).toEqual(['amount_does_not_match_package']);
    expect(await run(trial, LINK, true)).toMatchObject({ refused: ['free_trial_already_used'], orders: [] });
  });
  it('still ignores an unpaid checkout', async () => {
    expect((await run({ ...trial, payment_status: 'unpaid' }, LINK)).result).toEqual({ outcome: 'ignored', reason: 'not_paid' });
  });
});

describe('free trial upload and emails', () => {
  it('takes 20 to 100 files and leaves paid orders without a limit', () => {
    expect([19, 20, 100, 101].map((n) => fileCountAllowed('FREE TRIAL', n))).toEqual([false, true, true, false]);
    expect(fileCountAllowed('CLASSIC', 5000)).toBe(true);
  });
  it('marks only a trial email as free', () => {
    const order = { packageName: 'FREE TRIAL', photographCount: 20, amountPence: 0, currency: 'gbp', orderReference: 'ORV-2026-0100', customer: { name: 'Sam', email: 's@example.com' } } as OrderForEmail;
    expect(confirmationEmailData(order)).toMatchObject({ free: true });
    expect(confirmationEmailData({ ...order, packageName: 'CLASSIC' })).not.toHaveProperty('free');
  });
});

describe('free trial page', () => {
  it('stays out of the price list, menus and search, and does not name an audience', () => {
    expect(packages.map((p) => p.name)).not.toContain('FREE TRIAL');
    const page = readFileSync('src/routes/free-trial.tsx', 'utf8');
    expect(page).toContain('noindex');
    expect(page).not.toMatch(/couple|direct customer|photographer/i);
    for (const file of ['src/routes/index.tsx', 'src/components/studio-layout.tsx', 'src/components/studio-pricing.tsx']) expect(readFileSync(file, 'utf8')).not.toMatch(/free-trial|freeTrial/);
  });
});
