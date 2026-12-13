import { z } from 'zod';
import { packages } from '@/lib/pricing-catalog';

/**
 * Stripe Checkout webhook rules, free of any database or network code so they can be tested.
 * Nothing here trusts the browser: the package, photograph count and amount of an order come
 * from the pricing catalogue, and only after the signed Stripe event agrees with it.
 */

export const handledEventTypes = ['checkout.session.completed', 'checkout.session.async_payment_succeeded'];
const SIGNATURE_TOLERANCE_SECONDS = 300;
const encoder = new TextEncoder();

export async function signStripePayload(secret: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${body}`));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

/** Checks the Stripe-Signature header against the raw request body; old timestamps are refused to stop replays. */
export async function verifyStripeSignature(header: string | null, body: string, secret: string, nowSeconds: number): Promise<boolean> {
  if (!header || !secret) return false;
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === 't') timestamp = value;
    if (key === 'v1' && value) signatures.push(value);
  }
  if (!/^\d{1,12}$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = await signStripePayload(secret, timestamp, body);
  return signatures.some((signature) => constantTimeEqual(signature, expected));
}

const eventSchema = z.object({
  id: z.string().min(1).max(255),
  type: z.string().max(255),
  livemode: z.boolean(),
  data: z.object({ object: z.unknown() }),
});

const optionalText = z.string().max(500).nullish();
const sessionSchema = z.object({
  id: z.string().min(1).max(255),
  object: z.literal('checkout.session'),
  mode: optionalText,
  payment_status: z.string().max(50),
  amount_total: z.number().int().nullish(),
  currency: optionalText,
  payment_link: optionalText,
  payment_intent: optionalText,
  customer_details: z.object({ email: optionalText, name: optionalText, phone: optionalText, business_name: optionalText }).nullish(),
});
/** The session as Stripe returns it when asked directly; every order decision is made from this, not from the event. */
const retrievedSessionSchema = sessionSchema.extend({ livemode: z.boolean() });

export type NewStripeOrder = {
  photographer_id: string;
  package_name: string;
  photograph_count: number;
  amount_pence: number;
  currency: 'gbp';
  stripe_payment_reference: string;
  payment_status: 'paid';
};

export type WebhookDeps = {
  /** Signing secrets: live for real payments, test only while testing in Stripe test mode. */
  secrets: { live?: string | undefined; test?: string | undefined };
  nowSeconds: number;
  /** The Checkout Session asked from Stripe itself with the secret key of that mode; null when Stripe has no such session. */
  retrieveCheckoutSession: (sessionId: string, livemode: boolean) => Promise<unknown | null>;
  /** The buy.stripe.com address of a live payment link, asked from Stripe itself; null when Stripe has no such link. */
  livePaymentLinkUrl: (paymentLinkId: string) => Promise<string | null>;
  orderExists: (paymentReference: string) => Promise<boolean>;
  findOrCreatePhotographer: (customer: { email: string; name: string; business_name: string; phone: string | null }) => Promise<string>;
  /** Returns null when an order with this payment reference already exists. */
  createOrder: (order: NewStripeOrder) => Promise<{ id: string } | null>;
  addInternalNote: (orderId: string, note: string) => Promise<void>;
};

export type WebhookResult = { status: number; body: { received: boolean; outcome: 'order_created' | 'duplicate' | 'ignored' | 'rejected'; reason?: string } };

const ignored = (reason: string): WebhookResult => ({ status: 200, body: { received: true, outcome: 'ignored', reason } });
const rejected = (status: number, reason: string): WebhookResult => ({ status, body: { received: false, outcome: 'rejected', reason } });

export async function handleStripeWebhook(rawBody: string, signatureHeader: string | null, deps: WebhookDeps): Promise<WebhookResult> {
  const { live, test } = deps.secrets;
  if (!live && !test) return rejected(503, 'webhook_not_configured');

  const signedLive = live ? await verifyStripeSignature(signatureHeader, rawBody, live, deps.nowSeconds) : false;
  const signedTest = !signedLive && test ? await verifyStripeSignature(signatureHeader, rawBody, test, deps.nowSeconds) : false;
  if (!signedLive && !signedTest) return rejected(400, 'invalid_signature');

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return rejected(400, 'invalid_payload');
  }
  const event = eventSchema.safeParse(json);
  if (!event.success) return rejected(400, 'invalid_payload');
  // A live event must carry the live signature and a test event the test one.
  if (event.data.livemode !== signedLive) return rejected(400, 'mode_mismatch');
  if (!handledEventTypes.includes(event.data.type)) return ignored('event_type_not_handled');

  const claimed = sessionSchema.safeParse(event.data.data.object);
  if (!claimed.success) return rejected(400, 'invalid_payload');
  // An event that itself says unpaid needs no question to Stripe; the async success event follows if the payment clears.
  if (claimed.data.payment_status !== 'paid') return ignored('not_paid');

  // From here on only Stripe's own copy of the session is used: the event only told us which session to ask about.
  const retrieved = await deps.retrieveCheckoutSession(claimed.data.id, event.data.livemode);
  if (!retrieved) return ignored('checkout_session_not_found');
  const parsed = retrievedSessionSchema.safeParse(retrieved);
  if (!parsed.success) return ignored('checkout_session_unreadable');
  const session = parsed.data;
  if (session.id !== claimed.data.id || session.livemode !== event.data.livemode) return ignored('checkout_session_mismatch');

  if (session.payment_status !== 'paid') return ignored('not_paid');
  if (session.mode !== 'payment' || !session.payment_link) return ignored('not_a_package_payment_link');
  if (session.currency?.toLowerCase() !== 'gbp') return ignored('unexpected_currency');

  let item: (typeof packages)[number] | undefined;
  if (event.data.livemode) {
    // Live payments must come from one of the five payment links on the website, as Stripe itself reports them.
    const url = await deps.livePaymentLinkUrl(session.payment_link);
    item = url ? packages.find((entry) => entry.paymentUrl === url) : undefined;
    if (!item) return ignored('payment_link_not_a_package');
    if (session.amount_total !== item.pricePence) return ignored('amount_does_not_match_package');
  } else {
    // Test-mode links have different addresses, so a test payment is matched by its exact package price.
    item = packages.find((entry) => entry.pricePence === session.amount_total);
    if (!item) return ignored('amount_does_not_match_package');
  }

  const email = session.customer_details?.email?.trim().toLowerCase() ?? '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) return ignored('no_customer_email');

  const paymentReference = session.payment_intent || session.id;
  if (await deps.orderExists(paymentReference)) return { status: 200, body: { received: true, outcome: 'duplicate' } };

  const name = session.customer_details?.name?.trim() || email;
  const photographerId = await deps.findOrCreatePhotographer({
    email,
    name,
    business_name: session.customer_details?.business_name?.trim() || name,
    phone: session.customer_details?.phone?.trim() || null,
  });

  const order = await deps.createOrder({
    photographer_id: photographerId,
    package_name: event.data.livemode ? item.name : `${item.name} (TEST)`,
    photograph_count: item.photographs,
    amount_pence: item.pricePence,
    currency: 'gbp',
    stripe_payment_reference: paymentReference,
    payment_status: 'paid',
  });
  if (!order) return { status: 200, body: { received: true, outcome: 'duplicate' } };

  const origin = `Created automatically from a Stripe payment. Checkout session ${session.id}, event ${event.data.id}.`;
  try {
    await deps.addInternalNote(order.id, event.data.livemode ? origin : `STRIPE TEST MODE: not a real payment, delete after testing. ${origin}`);
  } catch (error) {
    console.error('[stripe-webhook] order created but the internal note could not be saved', error);
  }
  return { status: 200, body: { received: true, outcome: 'order_created' } };
}
