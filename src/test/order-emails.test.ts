import { describe, expect, it } from 'vitest';
import { adminEmailData, confirmationEmailData, orderEmailKey, sendOrderEmails, type OrderEmailDeps, type OrderEmailKind, type OrderForEmail } from '@/lib/order-emails';
import { handleStripeWebhook, signStripePayload, type WebhookDeps } from '@/lib/stripe-webhook';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';

function setup(overrides: Partial<OrderForEmail> = {}) {
  const order: OrderForEmail = {
    id: ORDER_ID,
    orderReference: 'ORV-2026-0001',
    packageName: 'SIGNATURE',
    photographCount: 800,
    amountPence: 32000,
    currency: 'gbp',
    stylePreferences: '',
    paidThroughStripe: true,
    customer: { name: 'Emma Clarke', businessName: 'Emma Clarke Photography', email: 'emma@example.com', phone: null },
    sentAt: { confirmation: null, admin: null },
    ...overrides,
  };
  const state = { adminEnabled: true, sendFailures: 0, markFailures: 0, suppressed: false, errorCode: 'domain_not_verified' };
  const sent: OrderEmailKind[] = [];
  const deps: OrderEmailDeps = {
    loadOrder: async (id) => (id === order.id ? order : null),
    adminNotificationsEnabled: async () => state.adminEnabled,
    send: async (kind) => {
      if (state.sendFailures > 0) {
        state.sendFailures -= 1;
        throw Object.assign(new Error('refused'), { code: state.errorCode });
      }
      if (state.suppressed) return 'suppressed';
      sent.push(kind);
      return 'sent';
    },
    markSent: async (kind) => {
      if (state.markFailures > 0) {
        state.markFailures -= 1;
        throw new Error('database unavailable');
      }
      order.sentAt[kind] = '2026-12-13T23:00:00.000Z';
    },
  };
  return { order, state, sent, deps };
}

describe('order emails', () => {
  it('sends the customer confirmation and the admin notification once for a new paid order', async () => {
    const { deps, sent, order } = setup();
    const results = await sendOrderEmails(ORDER_ID, ['confirmation', 'admin'], deps);
    expect(results).toEqual({ confirmation: { outcome: 'sent' }, admin: { outcome: 'sent' } });
    expect(sent).toEqual(['confirmation', 'admin']);
    expect(order.sentAt.confirmation && order.sentAt.admin).toBeTruthy();
  });

  it('never sends an email a second time once it is recorded as sent', async () => {
    const { deps, sent } = setup();
    await sendOrderEmails(ORDER_ID, ['confirmation', 'admin'], deps);
    const again = await sendOrderEmails(ORDER_ID, ['confirmation', 'admin'], deps);
    expect(again).toEqual({ confirmation: { outcome: 'already_sent' }, admin: { outcome: 'already_sent' } });
    expect(sent).toHaveLength(2);
  });

  it('sends nothing for an order that is not a paid Stripe order', async () => {
    const { deps, sent } = setup({ paidThroughStripe: false });
    const results = await sendOrderEmails(ORDER_ID, ['confirmation', 'admin'], deps);
    expect(results.confirmation?.outcome).toBe('not_eligible');
    expect(results.admin?.outcome).toBe('not_eligible');
    expect(sent).toHaveLength(0);
  });

  it('sends an owner test order only the customer confirmation, in its no-payment wording', async () => {
    const { deps, sent } = setup({ paidThroughStripe: false, ownerTest: true });
    const results = await sendOrderEmails(ORDER_ID, ['confirmation', 'admin'], deps);
    expect(results.confirmation?.outcome).toBe('sent');
    expect(results.admin?.outcome).toBe('not_eligible');
    expect(sent).toHaveLength(1);
    expect(confirmationEmailData({ orderReference: 'ORV-2026-0001', packageName: 'SIGNATURE', photographCount: 800, amountPence: 0, currency: 'gbp', customer: { name: 'Owner', email: 'owner@example.com' }, ownerTest: true } as unknown as OrderForEmail)).toMatchObject({ ownerTest: true });
  });

  it('still sends the customer confirmation when admin notifications are switched off', async () => {
    const { deps, sent, state } = setup();
    state.adminEnabled = false;
    const results = await sendOrderEmails(ORDER_ID, ['confirmation', 'admin'], deps);
    expect(results).toEqual({ confirmation: { outcome: 'sent' }, admin: { outcome: 'switched_off' } });
    expect(sent).toEqual(['confirmation']);
  });

  it('reports a failed send without throwing, leaves it unsent, and a manual retry then sends it once', async () => {
    const { deps, sent, state, order } = setup();
    state.sendFailures = 1;
    const first = await sendOrderEmails(ORDER_ID, ['confirmation', 'admin'], deps);
    expect(first.confirmation).toEqual({ outcome: 'failed', reason: 'domain_not_verified' });
    expect(first.admin).toEqual({ outcome: 'sent' });
    expect(order.sentAt.confirmation).toBeNull();
    const retry = await sendOrderEmails(ORDER_ID, ['confirmation'], deps);
    expect(retry).toEqual({ confirmation: { outcome: 'sent' } });
    expect((await sendOrderEmails(ORDER_ID, ['confirmation'], deps)).confirmation?.outcome).toBe('already_sent');
    expect(sent).toEqual(['admin', 'confirmation']);
  });

  it('does not treat a blocked address as a failure and does not mark it sent', async () => {
    const { deps, state, order } = setup();
    state.suppressed = true;
    const results = await sendOrderEmails(ORDER_ID, ['confirmation'], deps);
    expect(results.confirmation?.outcome).toBe('suppressed');
    expect(order.sentAt.confirmation).toBeNull();
  });

  it('answers for an unknown order without sending', async () => {
    const { deps, sent } = setup();
    const results = await sendOrderEmails('22222222-2222-4222-8222-222222222222', ['confirmation'], deps);
    expect(results.confirmation?.outcome).toBe('order_not_found');
    expect(sent).toHaveLength(0);
  });

  it('uses one fixed key per order and email, with no customer details in it', () => {
    expect(orderEmailKey('confirmation', ORDER_ID)).toBe(`order-confirmation-${ORDER_ID}`);
    expect(orderEmailKey('admin', ORDER_ID)).toBe(`new-order-admin-${ORDER_ID}`);
  });

  it('fills the emails from the order: reference, package, photographs, amount and admin link', () => {
    const { order } = setup();
    expect(confirmationEmailData(order)).toEqual({ name: 'Emma Clarke', orderReference: 'ORV-2026-0001', packageName: 'SIGNATURE', photographs: '800', amountPaid: '£320.00' });
    expect(confirmationEmailData({ ...order, customer: { ...order.customer, name: 'emma@example.com' } })).not.toHaveProperty('name');
    const admin = adminEmailData(order);
    expect(admin.orderUrl).toBe(`https://orvellstudio.com/admin/orders/${ORDER_ID}`);
    expect(admin).toMatchObject({ customerEmail: 'emma@example.com', businessName: 'Emma Clarke Photography', amountPaid: '£320.00' });
    expect(admin).not.toHaveProperty('stylePreferences');
  });
});

describe('order emails and the Stripe webhook', () => {
  const SECRET = 'whsec_unit_test_live';
  const NOW = 1_800_000_000;
  const session = { id: 'cs_1', livemode: true, mode: 'payment', payment_status: 'paid', amount_total: 32000, currency: 'gbp', payment_link: 'plink_1', payment_intent: 'pi_1', customer_details: { email: 'emma@example.com', name: 'Emma Clarke' } };

  function webhook(onOrderCreated: (orderId: string) => Promise<void>, paymentStatus = 'paid') {
    const orders: string[] = [];
    const deps: WebhookDeps = {
      secrets: { live: SECRET },
      nowSeconds: NOW,
      retrieveCheckoutSession: async () => ({ ...session, payment_status: paymentStatus }),
      livePaymentLinkUrl: async () => 'https://buy.stripe.com/bJe7sKahWfQ97j66i51Fe02',
      createOrder: async (order) => {
        if (orders.includes(order.paymentReference)) return null;
        orders.push(order.paymentReference);
        return { id: ORDER_ID };
      },
      recordPaidException: async () => {},
      onOrderCreated,
    };
    const deliver = async (eventId = 'evt_1', type = 'checkout.session.completed') => {
      const body = JSON.stringify({ id: eventId, type, livemode: true, data: { object: { id: 'cs_1', payment_status: 'paid' } } });
      return handleStripeWebhook(body, `t=${NOW},v1=${await signStripePayload(SECRET, String(NOW), body)}`, deps);
    };
    return { deliver, orders };
  }

  it('asks for the emails once when the order is created and not again when Stripe repeats the event', async () => {
    const calls: string[] = [];
    const { deliver } = webhook(async (id) => void calls.push(id));
    expect((await deliver()).body.outcome).toBe('order_created');
    expect((await deliver()).body.outcome).toBe('duplicate');
    expect((await deliver('evt_2', 'checkout.session.async_payment_succeeded')).body.outcome).toBe('duplicate');
    expect(calls).toEqual([ORDER_ID]);
  });

  it('asks for no emails when Stripe says the payment is not paid', async () => {
    const calls: string[] = [];
    const { deliver, orders } = webhook(async (id) => void calls.push(id), 'unpaid');
    expect((await deliver()).body.outcome).toBe('ignored');
    expect(orders).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('keeps the order and answers Stripe with success even when the emails fail', async () => {
    const { deliver, orders } = webhook(async () => {
      throw new Error('email service unavailable');
    });
    const result = await deliver();
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ received: true, outcome: 'order_created' });
    expect(orders).toHaveLength(1);
  });
});
