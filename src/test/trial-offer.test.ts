import React from 'react';
import { render } from '@react-email/render';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rows: {} as Record<string, { data: unknown; error: unknown }>, sent: [] as unknown[][], alerts: 0, fail: false }));
vi.mock('@/integrations/supabase/client.server', () => ({
  supabaseAdmin: { from: (table: string) => {
    let key = table;
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'gt', 'not', 'neq', 'limit']) q[m] = () => { if (m === 'neq') key = 'earlier'; return q; };
    q['maybeSingle'] = async () => h.rows[key];
    q['then'] = (ok: (v: unknown) => unknown) => Promise.resolve(h.rows[key]).then(ok);
    return q;
  } },
}));
vi.mock('@/lib/email-templates/send-email', () => ({ sendTemplateEmail: async (...args: unknown[]) => { if (h.fail) throw new Error('x'); h.sent.push(args); return { sent: false, reason: 'scheduled' }; } }));
vi.mock('@/lib/notifications.server', () => ({ alertOwner: async () => { h.alerts += 1; } }));

import { TEMPLATES } from '@/lib/email-templates/registry';
import { freeTrial, packages } from '@/lib/pricing-catalog';
import { processCheckoutSession, type StripeOrderInput } from '@/lib/stripe-webhook';
import { scheduleTrialOffer } from '@/lib/trial-offer.server';
import { trialOffer, trialOfferPackages } from '@/lib/trial-offer';

async function pay(item: { paymentUrl: string | null; pricePence: number }, changes: Record<string, unknown>, livemode = true) {
  const orders: StripeOrderInput[] = [];
  const refused: string[] = [];
  const off = item.pricePence * 0.15;
  const session = { id: 'cs_1', livemode, payment_status: 'paid', mode: 'payment', currency: 'gbp', payment_link: 'plink_1', payment_intent: 'pi_1', customer_details: { email: 'sam@example.com', name: 'Sam Lee' }, amount_subtotal: item.pricePence, amount_total: item.pricePence - off, total_details: { amount_discount: off }, discounts: [{ coupon: trialOffer.couponId }], ...changes };
  await processCheckoutSession({ eventId: 'evt_1', eventType: 'checkout.session.completed', sessionId: 'cs_1', livemode }, {
    retrieveCheckoutSession: async () => session, livePaymentLinkUrl: async () => item.paymentUrl,
    createOrder: async (order) => { orders.push(order); return { id: 'o1' }; }, recordPaidException: async (e) => { refused.push(e.reason); }, freeTrialUsed: async () => false,
  });
  return { orders, refused };
}

describe('paying with the free trial discount', () => {
  it.each(packages.map((item) => [item.name, item] as const))('accepts exactly 15%% off %s, live and in test mode', async (name, item) => {
    for (const live of [true, false]) {
      const { orders, refused } = await pay(item, {}, live);
      expect(refused).toEqual([]);
      expect(orders[0]).toMatchObject({ packageName: live ? name : `${name} (TEST)`, photographCount: item.photographs, amountPence: item.pricePence * 0.85 });
      expect(orders[0]?.note).toContain('Free trial discount');
    }
  });
  it('refuses another coupon, another amount, two discounts and the free trial link', async () => {
    const classic = packages[1]!;
    for (const changes of [
      { discounts: [{ coupon: 'SPRING15' }] }, { discounts: [] }, { discounts: [{ coupon: trialOffer.couponId }, { coupon: trialOffer.couponId }] },
      { amount_total: 12000, total_details: { amount_discount: 3000 } }, { amount_total: 12000 }, { amount_subtotal: 30000 },
    ]) expect(await pay(classic, changes)).toEqual({ orders: [], refused: ['amount_does_not_match_package'] });
    expect((await pay(freeTrial, { amount_subtotal: 9000, amount_total: 7650, total_details: { amount_discount: 1350 } })).orders).toEqual([]);
  });
});

describe('the offer email', () => {
  it('shows the right prices and opens each checkout with the code', async () => {
    expect(trialOfferPackages().map((x) => x.offerPence)).toEqual([7650, 12750, 20400, 25500, 38250]);
    const html = await render(React.createElement(TEMPLATES['trial-offer']!.component, { name: 'Emma' }));
    for (const item of packages) expect(html).toContain(`${item.paymentUrl}?prefilled_promo_code=FIRST15`);
    expect(html).toContain('https://orvellstudio.com/services');
    for (const price of ['£76.50', '£127.50', '£204', '£255', '£382.50']) expect(html).toContain(price);
  });
});

describe('booking the offer', () => {
  const none = { data: [], error: null };
  const delivery = (package_name: string) => ({ data: { order_id: 'o1', order: { package_name, photographer: { id: 'p1', name: 'Emma', email: 'emma@example.com' } } }, error: null });
  beforeEach(() => { h.sent = []; h.alerts = 0; h.fail = false; h.rows = { order_deliveries: delivery('FREE TRIAL'), earlier: none, orders: none }; });

  it('books one email for the next day, once per order and open to unsubscribing', async () => {
    const before = Date.now();
    await scheduleTrialOffer('d1');
    const [name, to, options] = h.sent[0] as [string, string, { idempotencyKey: string; essential?: boolean; sendAt: Date }];
    expect([name, to, options.idempotencyKey, options.essential]).toEqual(['trial-offer', 'emma@example.com', 'trial-offer-o1', undefined]);
    expect(options.sendAt.getTime() - before).toBeGreaterThanOrEqual(24 * 3_600_000);
  });
  it('sends nothing for a paid order, a second delivery, or someone who has already paid', async () => {
    h.rows['order_deliveries'] = delivery('CLASSIC'); await scheduleTrialOffer('d1');
    h.rows['order_deliveries'] = delivery('FREE TRIAL'); h.rows['earlier'] = { data: [{ id: 'd0' }], error: null }; await scheduleTrialOffer('d1');
    h.rows['earlier'] = none; h.rows['orders'] = { data: [{ id: 'o2' }], error: null }; await scheduleTrialOffer('d1');
    expect(h.sent).toEqual([]);
    expect(h.alerts).toBe(0);
  });
  it('never disturbs the delivery when it fails, and tells the owner', async () => {
    h.fail = true;
    await expect(scheduleTrialOffer('d1')).resolves.toBeUndefined();
    expect(h.alerts).toBe(1);
  });
});
