import { describe, expect, it } from 'vitest';
import { handleStripeWebhook, signStripePayload, type NewStripeOrder, type WebhookDeps } from '@/lib/stripe-webhook';

const LIVE = 'whsec_unit_test_live';
const TEST = 'whsec_unit_test_test';
const NOW = 1_800_000_000;
const SIGNATURE_LINK = 'https://buy.stripe.com/bJe7sKahWfQ97j66i51Fe02';

// What "Stripe" answers when asked for a session: by default the session of the last delivered event,
// or the override a test sets to make Stripe disagree with the event.
let lastDelivered: Record<string, unknown> | null = null;

function setup(linkUrl: string | null = SIGNATURE_LINK, stripeSession?: Record<string, unknown> | null) {
  const orders: NewStripeOrder[] = [];
  const photographers: string[] = [];
  const notes: string[] = [];
  const deps: WebhookDeps = {
    secrets: { live: LIVE, test: TEST },
    nowSeconds: NOW,
    retrieveCheckoutSession: async () => (stripeSession !== undefined ? stripeSession : lastDelivered),
    livePaymentLinkUrl: async () => linkUrl,
    orderExists: async (reference) => orders.some((order) => order.stripe_payment_reference === reference),
    findOrCreatePhotographer: async ({ email }) => {
      if (!photographers.includes(email)) photographers.push(email);
      return `photographer-${photographers.indexOf(email)}`;
    },
    createOrder: async (order) => {
      if (orders.some((existing) => existing.stripe_payment_reference === order.stripe_payment_reference)) return null;
      orders.push(order);
      return { id: `order-${orders.length}` };
    },
    addInternalNote: async (_orderId, note) => {
      notes.push(note);
    },
  };
  return { deps, orders, photographers, notes };
}

function event(overrides: Record<string, unknown> = {}, session: Record<string, unknown> = {}) {
  return JSON.stringify({
    id: 'evt_1',
    type: 'checkout.session.completed',
    livemode: true,
    data: {
      object: {
        id: 'cs_1',
        object: 'checkout.session',
        mode: 'payment',
        payment_status: 'paid',
        amount_total: 32000,
        currency: 'gbp',
        payment_link: 'plink_1',
        payment_intent: 'pi_1',
        customer_details: { email: 'Anna@Example.com', name: 'Anna Photo' },
        ...session,
      },
    },
    ...overrides,
  });
}

async function deliver(deps: WebhookDeps, body: string, secret = LIVE, timestamp = NOW) {
  const sent = JSON.parse(body) as { livemode: boolean; data: { object: Record<string, unknown> } };
  lastDelivered = { ...sent.data.object, livemode: sent.livemode };
  const signature = await signStripePayload(secret, String(timestamp), body);
  return handleStripeWebhook(body, `t=${timestamp},v1=${signature}`, deps);
}

describe('Stripe checkout webhook', () => {
  it('creates a paid SIGNATURE order from the catalogue for a verified live payment', async () => {
    const { deps, orders, photographers } = setup();
    const result = await deliver(deps, event());
    expect(result).toEqual({ status: 200, body: { received: true, outcome: 'order_created' } });
    expect(orders).toEqual([{ photographer_id: 'photographer-0', package_name: 'SIGNATURE', photograph_count: 800, amount_pence: 32000, currency: 'gbp', stripe_payment_reference: 'pi_1', payment_status: 'paid' }]);
    expect(photographers).toEqual(['anna@example.com']);
  });

  it('refuses a missing, wrong or tampered signature and creates nothing', async () => {
    const { deps, orders } = setup();
    const body = event();
    const signature = await signStripePayload(LIVE, String(NOW), body);
    expect((await handleStripeWebhook(body, null, deps)).status).toBe(400);
    expect((await deliver(deps, body, 'whsec_someone_else')).status).toBe(400);
    expect((await handleStripeWebhook(body.replace('32000', '12000'), `t=${NOW},v1=${signature}`, deps)).status).toBe(400);
    expect(orders).toHaveLength(0);
  });

  it('refuses a replayed delivery older than five minutes', async () => {
    const { deps, orders } = setup();
    expect((await deliver(deps, event(), LIVE, NOW - 301)).status).toBe(400);
    expect(orders).toHaveLength(0);
  });

  it('answers 503 while no signing secret is configured', async () => {
    const { deps } = setup();
    const result = await handleStripeWebhook(event(), 't=1,v1=x', { ...deps, secrets: {} });
    expect(result.status).toBe(503);
  });

  it('creates one order when both events arrive for the same payment', async () => {
    const { deps, orders } = setup();
    await deliver(deps, event());
    const again = await deliver(deps, event());
    const asyncEvent = await deliver(deps, event({ id: 'evt_2', type: 'checkout.session.async_payment_succeeded' }));
    expect(again.body.outcome).toBe('duplicate');
    expect(asyncEvent.body.outcome).toBe('duplicate');
    expect(orders).toHaveLength(1);
  });

  it('creates the order from the async success event after an unpaid completion', async () => {
    const { deps, orders } = setup();
    const unpaid = await deliver(deps, event({}, { payment_status: 'unpaid' }));
    expect(unpaid.body).toMatchObject({ outcome: 'ignored', reason: 'not_paid' });
    expect(orders).toHaveLength(0);
    await deliver(deps, event({ id: 'evt_2', type: 'checkout.session.async_payment_succeeded' }));
    expect(orders).toHaveLength(1);
  });

  it('ignores other event types', async () => {
    const { deps, orders } = setup();
    expect((await deliver(deps, event({ type: 'checkout.session.expired' }))).body.outcome).toBe('ignored');
    expect(orders).toHaveLength(0);
  });

  it('ignores a live payment whose link is not one of the five package links', async () => {
    const other = setup('https://buy.stripe.com/somethingElse');
    expect((await deliver(other.deps, event())).body.reason).toBe('payment_link_not_a_package');
    const missing = setup(null);
    expect((await deliver(missing.deps, event())).body.reason).toBe('payment_link_not_a_package');
    expect(other.orders.length + missing.orders.length).toBe(0);
  });

  it('ignores a live payment whose amount or currency differs from the package', async () => {
    const { deps, orders } = setup();
    expect((await deliver(deps, event({}, { amount_total: 12000 }))).body.reason).toBe('amount_does_not_match_package');
    expect((await deliver(deps, event({}, { currency: 'usd' }))).body.reason).toBe('unexpected_currency');
    expect(orders).toHaveLength(0);
  });

  it('refuses a live event signed with the test secret and a test event signed with the live secret', async () => {
    const { deps, orders } = setup();
    expect((await deliver(deps, event(), TEST)).body.reason).toBe('mode_mismatch');
    expect((await deliver(deps, event({ livemode: false }), LIVE)).body.reason).toBe('mode_mismatch');
    expect(orders).toHaveLength(0);
  });

  it.each([[12000, 'ESSENTIAL', 300], [20000, 'CLASSIC', 500], [32000, 'SIGNATURE', 800], [40000, 'PREMIUM', 1000], [60000, 'ULTIMATE', 1500]] as const)(
    'labels a test-mode payment of %i pence as %s (TEST)',
    async (amount, name, photographs) => {
      const { deps, orders, notes } = setup(null);
      await deliver(deps, event({ livemode: false }, { amount_total: amount }), TEST);
      expect(orders[0]).toMatchObject({ package_name: `${name} (TEST)`, photograph_count: photographs, amount_pence: amount });
      expect(notes[0]).toContain('STRIPE TEST MODE');
    },
  );

  const stripeCopy = (changes: Record<string, unknown> = {}) => ({ ...(JSON.parse(event()) as { data: { object: Record<string, unknown> } }).data.object, livemode: true, ...changes });

  it('creates nothing when Stripe has no such Checkout Session', async () => {
    const { deps, orders } = setup(SIGNATURE_LINK, null);
    expect((await deliver(deps, event())).body).toMatchObject({ outcome: 'ignored', reason: 'checkout_session_not_found' });
    expect(orders).toHaveLength(0);
  });

  it.each([
    ['is unpaid', { payment_status: 'unpaid' }, 'not_paid'],
    ['is not in GBP', { currency: 'usd' }, 'unexpected_currency'],
    ['has no payment link', { payment_link: null }, 'not_a_package_payment_link'],
    ['has a total that differs from the package price', { amount_total: 38400 }, 'amount_does_not_match_package'],
    ['is a different session', { id: 'cs_other' }, 'checkout_session_mismatch'],
    ['belongs to test mode', { livemode: false }, 'checkout_session_mismatch'],
  ] as const)('creates nothing when the event looks valid but the session Stripe returns %s', async (_label, changes, reason) => {
    const { deps, orders } = setup(SIGNATURE_LINK, stripeCopy(changes));
    expect((await deliver(deps, event())).body).toMatchObject({ outcome: 'ignored', reason });
    expect(orders).toHaveLength(0);
  });

  it('creates nothing when the session Stripe returns uses a link that is not a package link', async () => {
    const { deps, orders } = setup('https://buy.stripe.com/somethingElse', stripeCopy());
    expect((await deliver(deps, event())).body.reason).toBe('payment_link_not_a_package');
    expect(orders).toHaveLength(0);
  });

  it('takes the customer and payment reference from Stripe, not from the event', async () => {
    const { deps, orders, photographers } = setup(SIGNATURE_LINK, stripeCopy({ payment_intent: 'pi_from_stripe', customer_details: { email: 'real@example.com', name: 'Real Customer' } }));
    await deliver(deps, event({}, { payment_intent: 'pi_from_event', customer_details: { email: 'other@example.com' } }));
    expect(orders.map((order) => order.stripe_payment_reference)).toEqual(['pi_from_stripe']);
    expect(photographers).toEqual(['real@example.com']);
  });

  it('does not create a second order for a session Stripe confirms but which was already processed', async () => {
    const { deps, orders } = setup(SIGNATURE_LINK, stripeCopy());
    await deliver(deps, event());
    expect((await deliver(deps, event({ id: 'evt_9' }))).body.outcome).toBe('duplicate');
    expect(orders).toHaveLength(1);
  });

  it('ignores a test-mode amount that is not a package price', async () => {
    const { deps, orders } = setup();
    expect((await deliver(deps, event({ livemode: false }, { amount_total: 31999 }), TEST)).body.outcome).toBe('ignored');
    expect(orders).toHaveLength(0);
  });
});
