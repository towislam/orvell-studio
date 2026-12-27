import { describe, expect, it } from 'vitest';
import { handleStripeWebhook, processCheckoutSession, signStripePayload, type PaidException, type StripeOrderInput, type WebhookDeps } from '@/lib/stripe-webhook';
import { packages, previousPackages } from '@/lib/pricing-catalog';

const LIVE = 'whsec_unit_test_live';
const TEST = 'whsec_unit_test_test';
const NOW = 1_800_000_000;
const SIGNATURE_LINK = 'https://buy.stripe.com/bJe7sKahWfQ97j66i51Fe02';

// What "Stripe" answers when asked for a session: by default the session of the last delivered event,
// or the override a test sets to make Stripe disagree with the event.
let lastDelivered: Record<string, unknown> | null = null;

type Recorded = PaidException & { status: 'open' | 'resolved'; attempts: number };

/** An in-memory stand-in for the database routine: everything for an order is saved together or not at all. */
function setup(linkUrl: string | null = SIGNATURE_LINK, stripeSession?: Record<string, unknown> | null) {
  const orders: StripeOrderInput[] = [];
  const photographers: string[] = [];
  const notes: string[] = [];
  const exceptions: Recorded[] = [];
  const failures = { orderWrites: 0, exceptionWrites: 0, stripe: 0 };
  const deps: WebhookDeps = {
    secrets: { live: LIVE, test: TEST },
    nowSeconds: NOW,
    retrieveCheckoutSession: async () => {
      if (failures.stripe > 0) {
        failures.stripe -= 1;
        throw new Error('Stripe checkout session lookup failed: 503');
      }
      return stripeSession !== undefined ? stripeSession : lastDelivered;
    },
    livePaymentLinkUrl: async () => linkUrl,
    createOrder: async (order) => {
      if (failures.orderWrites > 0) {
        failures.orderWrites -= 1;
        throw new Error('order could not be created: 57014');
      }
      const resolve = () => exceptions.filter((item) => item.sessionId === order.sessionId).forEach((item) => (item.status = 'resolved'));
      if (orders.some((existing) => existing.paymentReference === order.paymentReference)) {
        resolve();
        return null;
      }
      if (!photographers.includes(order.customer.email)) photographers.push(order.customer.email);
      orders.push(order);
      notes.push(order.note);
      resolve();
      return { id: `order-${orders.length}` };
    },
    recordPaidException: async (exception) => {
      if (failures.exceptionWrites > 0) {
        failures.exceptionWrites -= 1;
        throw new Error('payment exception could not be recorded: 57014');
      }
      const existing = exceptions.find((item) => item.sessionId === exception.sessionId);
      if (existing) Object.assign(existing, exception, { attempts: existing.attempts + 1 });
      else exceptions.push({ ...exception, status: 'open', attempts: 1 });
    },
  };
  return { deps, orders, photographers, notes, exceptions, failures };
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

const stripeCopy = (changes: Record<string, unknown> = {}) => ({ ...(JSON.parse(event()) as { data: { object: Record<string, unknown> } }).data.object, livemode: true, ...changes });
const REF = { eventId: 'evt_1', eventType: 'checkout.session.completed', sessionId: 'cs_1', livemode: true };

describe('Stripe checkout webhook: orders', () => {
  it('creates a paid SIGNATURE order, its photographer and its note together for a verified live payment', async () => {
    const { deps, orders, photographers, notes, exceptions } = setup();
    const result = await deliver(deps, event());
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ received: true, outcome: 'order_created' });
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ packageName: 'SIGNATURE', photographCount: 800, amountPence: 32000, paymentReference: 'pi_1', sessionId: 'cs_1' });
    expect(photographers).toEqual(['anna@example.com']);
    expect(notes[0]).toContain('Checkout session cs_1, event evt_1');
    expect(exceptions).toHaveLength(0);
  });

  it('creates one order when the same event is retried and when both event types arrive', async () => {
    const { deps, orders, photographers } = setup();
    await deliver(deps, event());
    const again = await deliver(deps, event());
    const asyncEvent = await deliver(deps, event({ id: 'evt_2', type: 'checkout.session.async_payment_succeeded' }));
    expect(again.body.outcome).toBe('duplicate');
    expect(asyncEvent.body.outcome).toBe('duplicate');
    expect([again.status, asyncEvent.status]).toEqual([200, 200]);
    expect(orders).toHaveLength(1);
    expect(photographers).toHaveLength(1);
  });

  it('creates the order from the async success event after an unpaid completion', async () => {
    const { deps, orders, exceptions } = setup();
    const unpaid = await deliver(deps, event({}, { payment_status: 'unpaid' }));
    expect(unpaid.body).toMatchObject({ outcome: 'ignored', reason: 'not_paid' });
    expect(orders).toHaveLength(0);
    expect(exceptions).toHaveLength(0);
    await deliver(deps, event({ id: 'evt_2', type: 'checkout.session.async_payment_succeeded' }));
    expect(orders).toHaveLength(1);
  });

  it('takes the customer and payment reference from Stripe, not from the event', async () => {
    const { deps, orders, photographers } = setup(SIGNATURE_LINK, stripeCopy({ payment_intent: 'pi_from_stripe', customer_details: { email: 'real@example.com', name: 'Real Customer' } }));
    await deliver(deps, event({}, { payment_intent: 'pi_from_event', customer_details: { email: 'other@example.com' } }));
    expect(orders.map((order) => order.paymentReference)).toEqual(['pi_from_stripe']);
    expect(photographers).toEqual(['real@example.com']);
  });

  it.each([[9000, 'ESSENTIAL', 300], [15000, 'CLASSIC', 500], [24000, 'SIGNATURE', 800], [30000, 'PREMIUM', 1000], [45000, 'ULTIMATE', 1500]] as const)(
    'labels a test-mode payment of %i pence as %s (TEST)',
    async (amount, name, photographs) => {
      const { deps, orders, notes } = setup(null);
      await deliver(deps, event({ livemode: false }, { amount_total: amount }), TEST);
      expect(orders[0]).toMatchObject({ packageName: `${name} (TEST)`, photographCount: photographs, amountPence: amount });
      expect(notes[0]).toContain('STRIPE TEST MODE');
    },
  );

  it('makes an order from the current link at £0.30 and from the previous link at £0.40, never the two mixed', async () => {
    for (const [now, before] of packages.map((item, i) => [item, previousPackages[i]!] as const)) {
      expect(before).toMatchObject({ name: now.name, photographs: now.photographs });
      for (const [item, other] of [[now, before], [before, now]] as const) {
        const right = setup(item.paymentUrl), wrong = setup(item.paymentUrl);
        await deliver(right.deps, event({}, { amount_total: item.pricePence }));
        expect(right.orders[0]).toMatchObject({ packageName: item.name, photographCount: item.photographs, amountPence: item.pricePence });
        await deliver(wrong.deps, event({}, { amount_total: other.pricePence }));
        expect(wrong.orders).toHaveLength(0);
        expect(wrong.exceptions[0]).toMatchObject({ reason: 'amount_does_not_match_package' });
      }
    }
  });
});

describe('Stripe checkout webhook: refusals that create nothing', () => {
  it('refuses a missing, wrong or tampered signature', async () => {
    const { deps, orders, exceptions } = setup();
    const body = event();
    const signature = await signStripePayload(LIVE, String(NOW), body);
    expect((await handleStripeWebhook(body, null, deps)).status).toBe(400);
    expect((await deliver(deps, body, 'whsec_someone_else')).status).toBe(400);
    expect((await handleStripeWebhook(body.replace('32000', '12000'), `t=${NOW},v1=${signature}`, deps)).status).toBe(400);
    expect(orders.length + exceptions.length).toBe(0);
  });

  it('refuses a replayed delivery older than five minutes', async () => {
    const { deps, orders } = setup();
    expect((await deliver(deps, event(), LIVE, NOW - 301)).status).toBe(400);
    expect(orders).toHaveLength(0);
  });

  it('answers 503 while no signing secret is configured', async () => {
    const { deps } = setup();
    expect((await handleStripeWebhook(event(), 't=1,v1=x', { ...deps, secrets: {} })).status).toBe(503);
  });

  it('refuses a live event signed with the test secret and a test event signed with the live secret', async () => {
    const { deps, orders } = setup();
    expect((await deliver(deps, event(), TEST)).body.reason).toBe('mode_mismatch');
    expect((await deliver(deps, event({ livemode: false }), LIVE)).body.reason).toBe('mode_mismatch');
    expect(orders).toHaveLength(0);
  });

  it('answers 200 to unsupported or unreadable signed events so Stripe does not keep retrying them', async () => {
    const { deps, orders, exceptions } = setup();
    for (const body of [event({ type: 'checkout.session.expired' }), event({ type: 'checkout.session.async_payment_failed' }), event({ id: 12 }), event({}, { id: null })]) {
      const result = await deliver(deps, body);
      expect(result.status).toBe(200);
      expect(result.body.outcome).toBe('ignored');
    }
    expect(orders.length + exceptions.length).toBe(0);
  });

  it.each([
    ['does not exist', null, 'checkout_session_not_found'],
    ['is unpaid', stripeCopy({ payment_status: 'unpaid' }), 'not_paid'],
    ['is a different session', stripeCopy({ id: 'cs_other' }), 'checkout_session_mismatch'],
    ['belongs to test mode', stripeCopy({ livemode: false }), 'checkout_session_mismatch'],
  ] as const)('creates no order and no exception when the event claims paid but the session in Stripe %s', async (_label, session, reason) => {
    const { deps, orders, exceptions } = setup(SIGNATURE_LINK, session);
    const result = await deliver(deps, event());
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ outcome: 'ignored', reason });
    expect(orders.length + exceptions.length).toBe(0);
  });
});

describe('Stripe checkout webhook: paid payments that cannot become an order', () => {
  it.each([
    ['a total that differs from the package price', SIGNATURE_LINK, { amount_total: 38400 }, 'amount_does_not_match_package', 'SIGNATURE', 38400],
    ['the amount of another package', SIGNATURE_LINK, { amount_total: 12000 }, 'amount_does_not_match_package', 'SIGNATURE', 12000],
    ['no customer email', SIGNATURE_LINK, { customer_details: { email: null, name: 'No Email' } }, 'no_customer_email', 'SIGNATURE', 32000],
    ['a currency other than GBP', SIGNATURE_LINK, { currency: 'usd' }, 'unexpected_currency', null, 32000],
    ['no payment link', SIGNATURE_LINK, { payment_link: null }, 'not_a_package_payment_link', null, 32000],
    ['a payment link that is not a package link', 'https://buy.stripe.com/somethingElse', {}, 'payment_link_not_a_package', null, 32000],
    ['a payment link Stripe does not know', null, {}, 'payment_link_not_a_package', null, 32000],
  ] as const)('records an exception instead of an order for a paid session with %s', async (_label, link, changes, reason, packageName, amount) => {
    const { deps, orders, photographers, exceptions } = setup(link, stripeCopy(changes));
    const result = await deliver(deps, event());
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ received: true, outcome: 'exception_recorded', reason });
    expect(orders.length + photographers.length).toBe(0);
    expect(exceptions).toEqual([{ eventId: 'evt_1', eventType: 'checkout.session.completed', sessionId: 'cs_1', livemode: true, amountPence: amount, currency: changes && 'currency' in changes ? 'usd' : 'gbp', packageName, reason, status: 'open', attempts: 1 }]);
  });

  it('accepts only the approved owner discount: one coupon, CLASSIC, exactly £195 off, paid £5, once', async () => {
    const CLASSIC_LINK = 'https://buy.stripe.com/8x28wO75K9rL7j60XL1Fe01';
    const owner = { amount_total: 500, amount_subtotal: 20000, total_details: { amount_discount: 19500 }, discounts: [{ coupon: 'orvell-owner-2026-12', promotion_code: 'promo_1' }] };
    const ok = setup(CLASSIC_LINK, stripeCopy(owner));
    expect((await deliver(ok.deps, event())).body.outcome).not.toBe('exception_recorded');
    await deliver(ok.deps, event({ id: 'evt_2', type: 'checkout.session.async_payment_succeeded' }));   // duplicate delivery
    expect(ok.orders).toHaveLength(1);
    expect(ok.orders[0]).toMatchObject({ amountPence: 500, packageName: 'CLASSIC', photographCount: 500 });
    expect(String((ok.orders[0] as { note?: string }).note)).toContain('Owner discount £195.00 on the £200.00 package price');
    const refused: [string, string, Record<string, unknown>][] = [
      ['another coupon', CLASSIC_LINK, { ...owner, discounts: [{ coupon: 'SPRING10' }] }],
      ['a look-alike owner coupon', CLASSIC_LINK, { ...owner, discounts: [{ coupon: 'orvell-owner-2027-01' }] }],
      ['two discounts', CLASSIC_LINK, { ...owner, discounts: [{ coupon: 'orvell-owner-2026-12' }, { coupon: 'orvell-owner-2026-12' }] }],
      ['no discount record', CLASSIC_LINK, { ...owner, discounts: [] }],
      ['a partial discount', CLASSIC_LINK, { ...owner, amount_total: 10000, total_details: { amount_discount: 10000 } }],
      ['figures that do not add up', CLASSIC_LINK, { ...owner, amount_total: 400 }],
      ['the owner coupon on another package', SIGNATURE_LINK, { amount_total: 12500, amount_subtotal: 32000, total_details: { amount_discount: 19500 }, discounts: owner.discounts }],
      ['nothing paid', CLASSIC_LINK, { ...owner, amount_total: 0, total_details: { amount_discount: 20000 } }],
    ];
    for (const [label, link, changes] of refused) {
      const r = setup(link, stripeCopy(changes));
      expect((await deliver(r.deps, event())).body, label).toMatchObject({ outcome: 'exception_recorded', reason: 'amount_does_not_match_package' });
      expect(r.orders, label).toHaveLength(0);
    }
    for (const discount of [{ coupon: { id: 'orvell-owner-2026-12' } }, { source: { coupon: 'orvell-owner-2026-12' } }]) {   // breakdown, old and new API shapes
      const viaBreakdown = setup(CLASSIC_LINK, stripeCopy({ ...owner, discounts: undefined, total_details: { amount_discount: 19500, breakdown: { discounts: [{ amount: 19500, discount }] } } }));
      await deliver(viaBreakdown.deps, event());
      expect(viaBreakdown.orders).toHaveLength(1);
    }
    const sneaky = setup(CLASSIC_LINK, stripeCopy({ ...owner, total_details: { amount_discount: 19500, breakdown: { discounts: [{ amount: 19500, discount: { coupon: { id: 'SPRING10' } } }] } } }));
    await deliver(sneaky.deps, event());                                                 // breakdown wins over discounts
    expect(sneaky.orders).toHaveLength(0);
    const late = setup(CLASSIC_LINK, stripeCopy(owner));                                 // after the approved date
    expect((await deliver(late.deps, event({ created: Date.parse('2027-02-01T00:00:00Z') / 1000 }))).body).toMatchObject({ outcome: 'exception_recorded' });
    const usd = setup(CLASSIC_LINK, stripeCopy({ ...owner, currency: 'usd' }));
    expect((await deliver(usd.deps, event())).body).toMatchObject({ reason: 'unexpected_currency' });
  });

  it('keeps one exception per session when both events arrive, and stores no customer details in it', async () => {
    const { deps, exceptions } = setup(SIGNATURE_LINK, stripeCopy({ amount_total: 38400 }));
    await deliver(deps, event());
    await deliver(deps, event({ id: 'evt_2', type: 'checkout.session.async_payment_succeeded' }));
    expect(exceptions).toHaveLength(1);
    expect(exceptions[0]?.attempts).toBe(2);
    expect(JSON.stringify(exceptions)).not.toMatch(/anna|example\.com/i);
  });

  it('asks Stripe to retry when a paid payment could not even be recorded as an exception', async () => {
    const { deps, exceptions, failures } = setup(SIGNATURE_LINK, stripeCopy({ amount_total: 38400 }));
    failures.exceptionWrites = 1;
    expect((await deliver(deps, event())).status).toBe(500);
    expect((await deliver(deps, event())).body.outcome).toBe('exception_recorded');
    expect(exceptions).toHaveLength(1);
  });
});

describe('Stripe checkout webhook: failures and recovery', () => {
  it('answers 500 when the order cannot be saved, leaves nothing half-created and records an exception', async () => {
    const { deps, orders, photographers, notes, exceptions, failures } = setup();
    failures.orderWrites = 1;
    const result = await deliver(deps, event());
    expect(result.status).toBe(500);
    expect(result.body).toEqual({ received: false, outcome: 'rejected', reason: 'processing_failed' });
    expect(orders.length + photographers.length + notes.length).toBe(0);
    expect(exceptions).toMatchObject([{ sessionId: 'cs_1', reason: 'order_creation_failed', packageName: 'SIGNATURE', status: 'open' }]);
  });

  it("creates exactly one order when Stripe's retry arrives after a failure, and resolves the exception", async () => {
    const { deps, orders, photographers, notes, exceptions, failures } = setup();
    failures.orderWrites = 1;
    await deliver(deps, event());
    const retry = await deliver(deps, event());
    const secondRetry = await deliver(deps, event());
    expect(retry.body.outcome).toBe('order_created');
    expect(secondRetry.body.outcome).toBe('duplicate');
    expect([orders.length, photographers.length, notes.length]).toEqual([1, 1, 1]);
    expect(exceptions.map((item) => item.status)).toEqual(['resolved']);
  });

  it('answers 500 when Stripe cannot be reached, so the delivery is retried', async () => {
    const { deps, orders, failures } = setup();
    failures.stripe = 1;
    const failed = await deliver(deps, event());
    expect(failed.status).toBe(500);
    expect(failed.log.error).toBe('Stripe checkout session lookup failed: 503');
    expect((await deliver(deps, event())).body.outcome).toBe('order_created');
    expect(orders).toHaveLength(1);
  });

  it('lets an administrator reprocess a failed payment into exactly one order', async () => {
    const { deps, orders, exceptions, failures } = setup(SIGNATURE_LINK, stripeCopy());
    failures.orderWrites = 1;
    await deliver(deps, event());
    expect(await processCheckoutSession(REF, deps)).toEqual({ outcome: 'order_created' });
    expect(await processCheckoutSession(REF, deps)).toEqual({ outcome: 'duplicate' });
    expect(orders).toHaveLength(1);
    expect(exceptions.map((item) => item.status)).toEqual(['resolved']);
  });

  it('keeps a payment as an exception when reprocessing finds the same problem', async () => {
    const { deps, orders, exceptions } = setup(SIGNATURE_LINK, stripeCopy({ amount_total: 38400 }));
    await deliver(deps, event());
    expect(await processCheckoutSession(REF, deps)).toEqual({ outcome: 'exception_recorded', reason: 'amount_does_not_match_package' });
    expect(orders).toHaveLength(0);
    expect(exceptions).toMatchObject([{ status: 'open', attempts: 2 }]);
  });
});

describe('Stripe checkout webhook: logging', () => {
  it('logs the event, session, type and outcome for successes, exceptions and failures', async () => {
    const created = setup();
    expect((await deliver(created.deps, event())).log).toEqual({ status: 200, outcome: 'order_created', event: 'evt_1', session: 'cs_1', type: 'checkout.session.completed', livemode: true });
    const refused = setup(SIGNATURE_LINK, stripeCopy({ amount_total: 38400 }));
    expect((await deliver(refused.deps, event())).log).toEqual({ status: 200, outcome: 'exception_recorded', reason: 'amount_does_not_match_package', event: 'evt_1', session: 'cs_1', type: 'checkout.session.completed', livemode: true });
    const failed = setup();
    failed.failures.orderWrites = 1;
    expect((await deliver(failed.deps, event())).log).toEqual({ status: 500, outcome: 'rejected', reason: 'processing_failed', event: 'evt_1', session: 'cs_1', type: 'checkout.session.completed', livemode: true, error: 'order could not be created: 57014' });
  });

  it('never puts customer details, secrets or signatures in a log line', async () => {
    const lines: string[] = [];
    for (const prepare of [() => setup(), () => setup(SIGNATURE_LINK, stripeCopy({ customer_details: { email: null } })), () => { const s = setup(); s.failures.orderWrites = 1; return s; }]) {
      lines.push(JSON.stringify((await deliver(prepare().deps, event())).log));
    }
    const unsigned = await handleStripeWebhook(event(), 't=1,v1=deadbeef', setup().deps);
    lines.push(JSON.stringify(unsigned.log));
    expect(unsigned.log).toEqual({ status: 400, outcome: 'rejected', reason: 'invalid_signature' });
    expect(lines.join('\n')).not.toMatch(/anna|example\.com|Anna Photo|whsec_|deadbeef|pi_1|plink_1/i);
  });
});
