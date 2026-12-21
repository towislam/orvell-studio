import { z } from 'zod';

/**
 * Stripe refunds and disputes for existing orders. Pure rules; database and Stripe access are passed in.
 *
 * As for checkouts, the signed event only names an object: its current state is asked from Stripe itself with
 * the secret key of that mode, and the order is found by the payment it belongs to (orders.stripe_payment_reference).
 * Each Stripe event is recorded at most once (its id is unique) with the time Stripe created it, so retries and
 * out-of-order deliveries cannot corrupt the retention history (see order-retention.ts).
 */

export const disputeEventTypes = ['charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed', 'charge.dispute.funds_withdrawn', 'charge.dispute.funds_reinstated'];
export const refundEventTypes = ['refund.created', 'refund.updated', 'refund.failed', 'charge.refund.updated'];
export const orderEventTypes = [...disputeEventTypes, ...refundEventTypes];

const SAFE_ID = /^[A-Za-z0-9_]{1,255}$/;
const lenient = z.string().max(255).nullish().catch(null);

const disputeSchema = z.object({ id: z.string().regex(SAFE_ID), object: z.literal('dispute'), status: z.string().max(50), charge: lenient, payment_intent: lenient, livemode: z.boolean() });
const refundSchema = z.object({ id: z.string().regex(SAFE_ID), object: z.literal('refund'), status: lenient, charge: lenient, payment_intent: lenient });
const chargeSchema = z.object({ id: z.string().regex(SAFE_ID), object: z.literal('charge'), amount: z.number().int(), amount_refunded: z.number().int(), refunded: z.boolean(), payment_intent: lenient, livemode: z.boolean() });

export type OrderEventRecord = {
  stripeEventId: string;
  livemode: boolean;
  /** orders.stripe_payment_reference: the PaymentIntent of the order's checkout. */
  paymentReference: string;
  kind: 'dispute' | 'refund';
  ref: string;
  status: string;
  /** Stripe's own creation time of the event, ISO 8601 UTC. */
  occurredAt: string;
  /** Refund only: Stripe reports the whole charge refunded. */
  fullRefund: boolean | null;
};

export type OrderEventDeps = {
  /** A dispute, refund or charge asked from Stripe with that mode's key; null when Stripe has no such object. */
  retrieveStripeObject: (kind: 'disputes' | 'refunds' | 'charges', id: string, livemode: boolean) => Promise<unknown | null>;
  /** Stores the event once and marks the order changed. 'duplicate' for an event id already stored. */
  recordOrderEvent: (record: OrderEventRecord) => Promise<'recorded' | 'duplicate' | 'order_not_found'>;
};

export type OrderEventResult = { outcome: 'recorded' | 'duplicate' | 'ignored'; reason?: string };

/**
 * One refund or dispute event. `objectId` is the id named by the signed event; `created` is the event's
 * Stripe creation time (seconds). Throws on a temporary failure so Stripe retries.
 */
export async function processOrderEvent(event: { id: string; type: string; livemode: boolean; created: number; objectId: string }, deps: OrderEventDeps): Promise<OrderEventResult> {
  const occurredAt = new Date(event.created * 1000).toISOString();
  let record: Omit<OrderEventRecord, 'stripeEventId' | 'livemode' | 'occurredAt'>;

  if (disputeEventTypes.includes(event.type)) {
    const dispute = disputeSchema.safeParse(await deps.retrieveStripeObject('disputes', event.objectId, event.livemode));
    if (!dispute.success || dispute.data.livemode !== event.livemode) return { outcome: 'ignored', reason: 'dispute_not_found' };
    let paymentReference = dispute.data.payment_intent ?? null;
    if (!paymentReference && dispute.data.charge) {
      const charge = chargeSchema.safeParse(await deps.retrieveStripeObject('charges', dispute.data.charge, event.livemode));
      paymentReference = charge.success ? (charge.data.payment_intent ?? null) : null;
    }
    if (!paymentReference) return { outcome: 'ignored', reason: 'no_payment_reference' };
    record = { paymentReference, kind: 'dispute', ref: dispute.data.id, status: dispute.data.status, fullRefund: null };
  } else if (refundEventTypes.includes(event.type)) {
    const refund = refundSchema.safeParse(await deps.retrieveStripeObject('refunds', event.objectId, event.livemode));
    if (!refund.success || !refund.data.charge) return { outcome: 'ignored', reason: 'refund_not_found' };
    const charge = chargeSchema.safeParse(await deps.retrieveStripeObject('charges', refund.data.charge, event.livemode));
    if (!charge.success || charge.data.livemode !== event.livemode) return { outcome: 'ignored', reason: 'charge_not_found' };
    const paymentReference = refund.data.payment_intent ?? charge.data.payment_intent ?? null;
    if (!paymentReference) return { outcome: 'ignored', reason: 'no_payment_reference' };
    const status = refund.data.status ?? 'unknown';
    const fullRefund = status === 'succeeded' && (charge.data.refunded || charge.data.amount_refunded >= charge.data.amount);
    record = { paymentReference, kind: 'refund', ref: refund.data.id, status, fullRefund };
  } else {
    return { outcome: 'ignored', reason: 'event_type_not_handled' };
  }

  const stored = await deps.recordOrderEvent({ ...record, stripeEventId: event.id, livemode: event.livemode, occurredAt });
  if (stored === 'order_not_found') return { outcome: 'ignored', reason: 'order_not_found' };
  return { outcome: stored };
}

/** Storage extension purchase settings. Empty until the owner creates the product and Payment Link in Stripe. */
export type StorageExtensionProduct = { paymentUrl: string; months: number; pricePence: number } | null;

const ORDER_REFERENCE = /^ORV-20\d{2}-\d{4,6}$/;

/** The order reference a customer typed into the storage-extension checkout's custom field. */
export function storageExtensionOrderReference(customFields: unknown): string | null {
  if (!Array.isArray(customFields)) return null;
  for (const field of customFields) {
    const f = field as { key?: unknown; text?: { value?: unknown } } | null;
    if (f?.key === 'orvell_order_reference' && typeof f.text?.value === 'string') {
      const value = f.text.value.trim().toUpperCase();
      return ORDER_REFERENCE.test(value) ? value : null;
    }
  }
  return null;
}
