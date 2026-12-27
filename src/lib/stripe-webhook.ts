import { z } from 'zod';
import { freeTrial, packages, previousPackages, storageExtension } from '@/lib/pricing-catalog';
import { trialDiscountPence, trialOffer } from '@/lib/trial-offer';
import { orderTypeFromCustomFields, type OrderType } from '@/lib/terms-acceptance';
import { orderEventTypes, processOrderEvent, storageExtensionOrderReference, type OrderEventDeps } from '@/lib/stripe-order-events';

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

const SAFE_ID = /^[A-Za-z0-9_]{1,255}$/;
const eventSchema = z.object({
  id: z.string().regex(SAFE_ID),
  type: z.string().max(255),
  livemode: z.boolean(),
  created: z.number().int().positive().nullish().catch(null),
  data: z.object({ object: z.unknown() }),
});

/** The event only has to name a session; nothing else in it is used to decide an order. */
const claimedSessionSchema = z.object({ id: z.string().regex(SAFE_ID), payment_status: z.string().max(50).nullish().catch(null) });

const lenientText = z.string().max(500).nullish().catch(null);
/**
 * The session as Stripe returns it when asked directly; every order decision is made from this copy.
 * Only what identifies the session must be well formed: anything else that is odd fails a later check
 * and is recorded for an administrator instead of being dropped.
 */
const retrievedSessionSchema = z.object({
  id: z.string().min(1).max(255),
  livemode: z.boolean(),
  payment_status: z.string().max(50),
  mode: lenientText,
  amount_total: z.number().int().nullish().catch(null),
  amount_subtotal: z.number().int().nullish().catch(null),
  total_details: z.object({ amount_discount: z.number().int().nullish().catch(null), breakdown: z.object({ discounts: z.array(z.unknown()).max(5).nullish().catch(null) }).nullish().catch(null) }).nullish().catch(null),
  /** Discounts Stripe applied: coupon / promotion code ids (or expanded objects). */
  discounts: z.array(z.object({ coupon: z.union([z.string(), z.object({ id: z.string() })]).nullish().catch(null) }).passthrough()).max(5).nullish().catch(null),
  currency: lenientText,
  payment_link: lenientText,
  payment_intent: lenientText,
  customer_details: z.object({ email: lenientText, name: lenientText, phone: lenientText, business_name: lenientText, individual_name: lenientText }).nullish().catch(null),
  /** Stripe's record of the Terms of Service checkbox on the Payment Link ("accepted" when ticked). */
  consent: z.object({ terms_of_service: lenientText }).nullish().catch(null),
  custom_fields: z.array(z.unknown()).max(10).nullish().catch(null),
});

/**
 * The owner's approved single-order discounts. A package payment below its price becomes an order ONLY if Stripe
 * applied exactly one discount, from a coupon listed here, on that coupon's package, for exactly its amount, before
 * its date. Everything else stays a payment exception for an administrator. Add an entry only with the owner's approval.
 */
export const OWNER_DISCOUNTS: readonly { couponId: string; packageName: string; discountPence: number; acceptUntil: string }[] = [
  { couponId: 'orvell-owner-2026-12', packageName: 'CLASSIC', discountPence: 19500, acceptUntil: '2027-01-31T23:59:59Z' },
];

function idOf(value: unknown): string {
  if (typeof value === 'string') return value;
  return value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string' ? (value as { id: string }).id : '';
}

/** The coupon id of each applied discount: from total_details.breakdown (any API version; the coupon sits at
 * discount.coupon in older versions and discount.source.coupon in newer ones), else from the session's discounts. */
function ownerCouponIds(session: z.infer<typeof retrievedSessionSchema>): string[] {
  const breakdown = session.total_details?.breakdown?.discounts;
  if (Array.isArray(breakdown) && breakdown.length > 0) {
    return breakdown.map((entry) => {
      const discount = (entry as { discount?: { coupon?: unknown; source?: { coupon?: unknown } } } | null)?.discount;
      return idOf(discount?.coupon) || idOf(discount?.source?.coupon);
    });
  }
  return (session.discounts ?? []).map((d) => idOf(d.coupon));
}

/** Stripe's own figures for this session must match one approved owner discount exactly (see OWNER_DISCOUNTS). */
export function ownerDiscountFits(session: z.infer<typeof retrievedSessionSchema>, item: { name: string; pricePence: number }, at: Date): boolean {
  const total = session.amount_total, subtotal = session.amount_subtotal, discount = session.total_details?.amount_discount;
  const coupons = ownerCouponIds(session);
  if (coupons.length !== 1) return false;
  const entry = OWNER_DISCOUNTS.find((d) => d.couponId === coupons[0]);
  return Boolean(entry) && entry!.packageName === item.name && at.getTime() <= Date.parse(entry!.acceptUntil)
    && subtotal === item.pricePence && discount === entry!.discountPence
    && typeof total === 'number' && total > 0 && total === subtotal - discount;
}

/**
 * The free trial thank-you code: exactly one discount, from the trial coupon, on any package, for exactly its percentage.
 * Stripe itself limits the code to a customer's first payment.
 */
export function trialDiscountFits(session: z.infer<typeof retrievedSessionSchema>, item: { pricePence: number }): boolean {
  const total = session.amount_total, subtotal = session.amount_subtotal, discount = session.total_details?.amount_discount;
  const coupons = ownerCouponIds(session);
  return item.pricePence > 0 && coupons.length === 1 && coupons[0] === trialOffer.couponId
    && subtotal === item.pricePence && discount === trialDiscountPence(item.pricePence) && total === subtotal - discount;
}

function formatPenceGbp(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}

/** Which Stripe event and Checkout Session a decision is about. These references are not sensitive. */
export type SessionRef = { eventId: string; eventType: string; sessionId: string; livemode: boolean; /** Stripe's creation time of the event, seconds; absent when an administrator reprocesses. */ eventCreated?: number | null };

/** A payment Stripe confirms as paid that could not become an order. Holds no customer details. */
export type PaidException = SessionRef & { amountPence: number | null; currency: string | null; packageName: string | null; reason: string };

export type StripeOrderInput = {
  sessionId: string;
  paymentReference: string;
  customer: { email: string; name: string; business_name: string; phone: string | null };
  packageName: string;
  photographCount: number;
  amountPence: number;
  note: string;
};

export type ProcessDeps = {
  /** The Checkout Session asked from Stripe itself with the secret key of that mode; null when Stripe has no such session. */
  retrieveCheckoutSession: (sessionId: string, livemode: boolean) => Promise<unknown | null>;
  /** The buy.stripe.com address of a live payment link, asked from Stripe itself; null when Stripe has no such link. */
  livePaymentLinkUrl: (paymentLinkId: string) => Promise<string | null>;
  /** Saves photographer, order and note together or not at all. Returns null when this payment already has an order. */
  createOrder: (order: StripeOrderInput) => Promise<{ id: string } | null>;
  /** Whether this email address already has a free trial order other than the one from this same checkout. */
  freeTrialUsed?: (email: string, paymentReference: string) => Promise<boolean>;
  /** Makes a refused paid payment visible to administrators; one record per session. */
  recordPaidException: (exception: PaidException) => Promise<void>;
  /** Runs once, after a new order has been saved (never for a duplicate), with the order type chosen at checkout. Its failure never affects the order or the answer to Stripe. */
  onOrderCreated?: (orderId: string, orderType: OrderType | null) => Promise<void>;
  /** Runs once, after a new order has been saved, with the Checkout Session it came from (terms acceptance). Never throws into the order. */
  onOrderSession?: (orderId: string, session: CheckoutSessionFacts, ref: SessionRef) => Promise<void>;
  /** Records a paid storage extension against an existing order. Absent until the owner configures the product. */
  recordStorageExtension?: (extension: StorageExtensionRecord) => Promise<'recorded' | 'duplicate' | 'order_not_found' | 'email_mismatch'>;
};

/** What the terms-acceptance rules read from Stripe's copy of the session. */
export type CheckoutSessionFacts = { id: string; livemode: boolean; paymentLink: string; consentTermsOfService: string | null; customFields: unknown[] };

export type StorageExtensionRecord = { sessionId: string; stripeEventId: string; livemode: boolean; orderReference: string; email: string; months: number; amountPence: number; occurredAt: string };

export type WebhookDeps = ProcessDeps & Partial<OrderEventDeps> & {
  /** Signing secrets: live for real payments, test only while testing in Stripe test mode. */
  secrets: { live?: string | undefined; test?: string | undefined };
  nowSeconds: number;
};

export type ProcessOutcome = 'order_created' | 'duplicate' | 'ignored' | 'exception_recorded' | 'storage_extension_recorded' | 'recorded';
export type ProcessResult = { outcome: ProcessOutcome; reason?: string };

/** One safe line per delivery: references and outcome only, never secrets, signatures or customer details. */
export type WebhookLog = { status: number; outcome: string; reason?: string; event?: string; session?: string; type?: string; livemode?: boolean; error?: string };
export type WebhookResult = { status: number; body: { received: boolean; outcome: ProcessOutcome | 'rejected'; reason?: string }; log: WebhookLog };

/**
 * Decides what one Checkout Session becomes, from Stripe's own copy of it. Used by the webhook and by an
 * administrator reprocessing an exception, so both follow the same rules and the same duplicate guard.
 * Once Stripe confirms the session as paid, every refusal is recorded for administrators. Throws on a
 * temporary failure so the caller can ask for a retry.
 */
export async function processCheckoutSession(ref: SessionRef, deps: ProcessDeps): Promise<ProcessResult> {
  const retrieved = await deps.retrieveCheckoutSession(ref.sessionId, ref.livemode);
  if (!retrieved) return { outcome: 'ignored', reason: 'checkout_session_not_found' };
  const parsed = retrievedSessionSchema.safeParse(retrieved);
  if (!parsed.success) return { outcome: 'ignored', reason: 'checkout_session_unreadable' };
  const session = parsed.data;
  if (session.id !== ref.sessionId || session.livemode !== ref.livemode) return { outcome: 'ignored', reason: 'checkout_session_mismatch' };
  // A £0 checkout has nothing to pay. Only the free trial link may use it; anything else stays unpaid.
  const free = session.payment_status === 'no_payment_required' && session.mode === 'payment' && session.amount_total === 0;
  if (session.payment_status !== 'paid' && !free) return { outcome: 'ignored', reason: 'not_paid' };

  // Stripe confirms this payment was taken: from here nothing is dropped without a record.
  const amountPence = session.amount_total ?? null;
  const currency = session.currency?.toLowerCase().slice(0, 10) ?? null;
  const base = { eventId: ref.eventId, eventType: ref.eventType, sessionId: ref.sessionId, livemode: ref.livemode };
  const refuse = async (reason: string, packageName: string | null = null): Promise<ProcessResult> => {
    await deps.recordPaidException({ ...base, amountPence, currency, packageName, reason });
    return { outcome: 'exception_recorded', reason };
  };

  if (session.mode !== 'payment' || !session.payment_link) return refuse('not_a_package_payment_link');
  if (currency !== 'gbp') return refuse('unexpected_currency');

  // A paid storage extension for an existing order (its own Payment Link), never a new order.
  if (storageExtension && deps.recordStorageExtension) {
    const isExtension = ref.livemode
      ? (await deps.livePaymentLinkUrl(session.payment_link)) === storageExtension.paymentUrl
      : storageExtensionOrderReference(session.custom_fields) !== null && amountPence === storageExtension.pricePence;
    if (isExtension) {
      if (amountPence !== storageExtension.pricePence) return refuse('storage_extension_amount_mismatch', 'STORAGE EXTENSION');
      const orderReference = storageExtensionOrderReference(session.custom_fields);
      const email = session.customer_details?.email?.trim().toLowerCase() ?? '';
      if (!orderReference) return refuse('storage_extension_no_order_reference', 'STORAGE EXTENSION');
      const stored = await deps.recordStorageExtension({
        sessionId: session.id,
        stripeEventId: ref.eventId,
        livemode: ref.livemode,
        orderReference,
        email,
        months: storageExtension.months,
        amountPence: amountPence ?? 0,
        occurredAt: new Date((ref.eventCreated ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
      });
      // An extension that cannot be matched to the customer's own order is money taken: an administrator decides.
      if (stored === 'order_not_found' || stored === 'email_mismatch') return refuse(`storage_extension_${stored}`, 'STORAGE EXTENSION');
      return { outcome: stored === 'recorded' ? 'storage_extension_recorded' : 'duplicate' };
    }
  }

  let item: { name: string; photographs: number; pricePence: number } | undefined;
  const trialFits = amountPence === 0 && session.amount_subtotal === 0;
  if (ref.livemode) {
    // Live payments must come from one of the five payment links on the website (or the five before the last price change), as Stripe itself reports them.
    const url = await deps.livePaymentLinkUrl(session.payment_link);
    item = url ? (url === freeTrial.paymentUrl ? freeTrial : [...packages, ...previousPackages].find((entry) => entry.paymentUrl === url)) : undefined;
    if (item === freeTrial && !trialFits) return refuse('amount_does_not_match_package', freeTrial.name);
    if (free && item !== freeTrial) return { outcome: 'ignored', reason: 'not_paid' };
    if (!item) return refuse('payment_link_not_a_package');
    if (amountPence !== item.pricePence && !trialDiscountFits(session, item) && !ownerDiscountFits(session, item, new Date((ref.eventCreated ?? Math.floor(Date.now() / 1000)) * 1000))) return refuse('amount_does_not_match_package', item.name);
  } else {
    // Test-mode links have different addresses, so a test payment is matched by its exact package price
    // (or, with an owner discount, by its price before the discount).
    item = trialFits ? freeTrial : packages.find((entry) => entry.pricePence === amountPence) ?? packages.find((entry) => trialDiscountFits(session, entry) || ownerDiscountFits(session, entry, new Date((ref.eventCreated ?? Math.floor(Date.now() / 1000)) * 1000)));
    if (!item) return refuse('amount_does_not_match_package');
  }
  const discounted = amountPence !== item.pricePence;
  const packageName = ref.livemode ? item.name : `${item.name} (TEST)`;

  const email = session.customer_details?.email?.trim().toLowerCase() ?? '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) return refuse('no_customer_email', packageName);

  const paymentReference = session.payment_intent || session.id;
  // One free trial per email address. Asked before saving, and a repeat of the same checkout is not a second trial.
  if (item === freeTrial && (await deps.freeTrialUsed?.(email, paymentReference))) return refuse('free_trial_already_used', packageName);

  // The free trial asks for no billing address, so its name can arrive only as the individual name.
  const name = (item === freeTrial && session.customer_details?.individual_name?.trim()) || session.customer_details?.name?.trim() || email;
  const origin = `Created automatically from a Stripe payment. Checkout session ${session.id}, event ${ref.eventId}.`;
  let order: { id: string } | null;
  try {
    order = await deps.createOrder({
      sessionId: session.id,
      paymentReference,
      customer: { email, name, business_name: session.customer_details?.business_name?.trim() || name, phone: session.customer_details?.phone?.trim() || null },
      packageName,
      photographCount: item.photographs,
      // The amount actually paid. A discount is recorded in the internal note (never shown to the customer).
      amountPence: discounted ? (amountPence ?? 0) : item.pricePence,
      note: `${ref.livemode ? '' : 'STRIPE TEST MODE: not a real payment, delete after testing. '}${origin}${discounted ? ` ${trialDiscountFits(session, item) ? 'Free trial' : 'Owner'} discount ${formatPenceGbp(session.total_details?.amount_discount ?? 0)} on the ${formatPenceGbp(item.pricePence)} package price (coupon ${ownerCouponIds(session).join(', ')}); paid ${formatPenceGbp(amountPence ?? 0)}.` : ''}`,
    });
  } catch (error) {
    // The payment is real, so leave a visible record even though the caller will also ask Stripe to retry.
    try {
      await deps.recordPaidException({ ...base, amountPence, currency, packageName, reason: 'order_creation_failed' });
    } catch {
      // The retry requested by the rethrown error is the remaining safety net.
    }
    throw error;
  }
  if (order && deps.onOrderSession) {
    try {
      await deps.onOrderSession(order.id, { id: session.id, livemode: session.livemode, paymentLink: session.payment_link, consentTermsOfService: session.consent?.terms_of_service ?? null, customFields: session.custom_fields ?? [] }, ref);
    } catch {
      // The order is saved; a missing acceptance record keeps the order local only and shows on the admin page.
    }
  }
  if (order && deps.onOrderCreated) {
    try {
      await deps.onOrderCreated(order.id, orderTypeFromCustomFields(session.custom_fields ?? []));
    } catch {
      // The order is saved; whatever follows it (order emails) can be retried by an administrator.
    }
  }
  return { outcome: order ? 'order_created' : 'duplicate' };
}

const SAFE_TYPE = /^[a-z0-9._]{1,100}$/;

export async function handleStripeWebhook(rawBody: string, signatureHeader: string | null, deps: WebhookDeps): Promise<WebhookResult> {
  const reject = (status: number, reason: string, context: Partial<WebhookLog> = {}): WebhookResult => ({
    status,
    body: { received: false, outcome: 'rejected', reason },
    log: { status, outcome: 'rejected', reason, ...context },
  });
  const accept = (result: ProcessResult, context: Partial<WebhookLog>): WebhookResult => ({
    status: 200,
    body: { received: true, ...result },
    log: { status: 200, ...result, ...context },
  });

  const { live, test } = deps.secrets;
  if (!live && !test) return reject(503, 'webhook_not_configured');

  const signedLive = live ? await verifyStripeSignature(signatureHeader, rawBody, live, deps.nowSeconds) : false;
  const signedTest = !signedLive && test ? await verifyStripeSignature(signatureHeader, rawBody, test, deps.nowSeconds) : false;
  // An unverified body is never read, so nothing from it reaches the log.
  if (!signedLive && !signedTest) return reject(400, 'invalid_signature');

  // Stripe signed this delivery. Anything wrong with it from here is permanent, so it is answered with 200
  // (no pointless retries) unless a retry could genuinely help.
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return accept({ outcome: 'ignored', reason: 'invalid_payload' }, {});
  }
  const event = eventSchema.safeParse(json);
  if (!event.success) return accept({ outcome: 'ignored', reason: 'invalid_payload' }, {});
  const context: Partial<WebhookLog> = { event: event.data.id, type: SAFE_TYPE.test(event.data.type) ? event.data.type : 'unknown', livemode: event.data.livemode };
  // A live event must carry the live signature and a test event the test one; a wrong secret is worth a retry once fixed.
  if (event.data.livemode !== signedLive) return reject(400, 'mode_mismatch', context);
  if (orderEventTypes.includes(event.data.type)) {
    // Refunds and disputes of existing orders: recorded once each, never creating or changing an order's price.
    const named = z.object({ id: z.string().regex(SAFE_ID) }).safeParse(event.data.data.object);
    if (!named.success || !event.data.created) return accept({ outcome: 'ignored', reason: 'invalid_payload' }, context);
    if (!deps.retrieveStripeObject || !deps.recordOrderEvent) return accept({ outcome: 'ignored', reason: 'order_events_not_configured' }, context);
    try {
      const result = await processOrderEvent({ id: event.data.id, type: event.data.type, livemode: event.data.livemode, created: event.data.created, objectId: named.data.id }, { retrieveStripeObject: deps.retrieveStripeObject, recordOrderEvent: deps.recordOrderEvent });
      return accept(result, context);
    } catch (error) {
      return reject(500, 'processing_failed', { ...context, error: safeErrorText(error) });
    }
  }
  if (!handledEventTypes.includes(event.data.type)) return accept({ outcome: 'ignored', reason: 'event_type_not_handled' }, context);

  const claimed = claimedSessionSchema.safeParse(event.data.data.object);
  if (!claimed.success) return accept({ outcome: 'ignored', reason: 'invalid_payload' }, context);
  context.session = claimed.data.id;
  // An event that itself says unpaid needs no question to Stripe; the async success event follows if the payment clears.
  if (claimed.data.payment_status && !['paid', 'no_payment_required'].includes(claimed.data.payment_status)) return accept({ outcome: 'ignored', reason: 'not_paid' }, context);

  try {
    const result = await processCheckoutSession({ eventId: event.data.id, eventType: event.data.type, sessionId: claimed.data.id, livemode: event.data.livemode, eventCreated: event.data.created ?? null }, deps);
    return accept(result, context);
  } catch (error) {
    // Database or Stripe trouble: a 500 makes Stripe deliver the event again later.
    return reject(500, 'processing_failed', { ...context, error: safeErrorText(error) });
  }
}

/** Error text for logs. Messages raised by this integration carry codes only; anything else is trimmed and stripped of email-like text. */
export function safeErrorText(error: unknown): string {
  const text = error instanceof Error ? error.message : 'unknown error';
  return text.replace(/[^\s@]+@[^\s@]+/g, '[email]').replace(/\b(sk|rk|whsec)_[A-Za-z0-9_]+/g, '[secret]').slice(0, 200);
}
