import { describe, expect, it } from 'vitest';
import { deriveRetentionFacts, type RetentionEvent } from '@/lib/order-retention';
import { processOrderEvent, storageExtensionOrderReference, type OrderEventRecord } from '@/lib/stripe-order-events';
import { handleStripeWebhook, signStripePayload } from '@/lib/stripe-webhook';

const ev = (kind: RetentionEvent['kind'], at: string, extra: Partial<RetentionEvent> = {}): RetentionEvent => ({ kind, ref: extra.ref ?? `${kind}-1`, status: null, occurred_at: at, event_id: `evt_${kind}_${at}`, ...extra });

describe('retention facts from the event history', () => {
  it('protects nothing by default', () => {
    expect(deriveRetentionFacts([], [])).toEqual({ dispute: false, refund_in_progress: false, retention_hold: false, correction_requested: false, cancelled_at: null, storage_extended_until: null });
  });

  it('follows each dispute to its newest status whatever order the events arrive in', () => {
    const opened = ev('dispute', '2027-02-01T10:00:00Z', { ref: 'dp_1', status: 'needs_response', event_id: 'evt_a' });
    const won = ev('dispute', '2027-02-20T10:00:00Z', { ref: 'dp_1', status: 'won', event_id: 'evt_b' });
    expect(deriveRetentionFacts([opened], []).dispute).toBe(true);
    expect(deriveRetentionFacts([won, opened], []).dispute).toBe(false);
    expect(deriveRetentionFacts([opened, won], []).dispute).toBe(false);
    // A lost dispute keeps the order protected for the owner to decide.
    expect(deriveRetentionFacts([opened, { ...won, status: 'lost' }], []).dispute).toBe(true);
  });

  it('flags refunds under way, failed or partial; a completed full refund is left to the payment status', () => {
    const pending = ev('refund', '2027-02-01T10:00:00Z', { ref: 're_1', status: 'pending' });
    const done = ev('refund', '2027-02-02T10:00:00Z', { ref: 're_1', status: 'succeeded', full_refund: true, event_id: 'evt_z' });
    expect(deriveRetentionFacts([pending], []).refund_in_progress).toBe(true);
    expect(deriveRetentionFacts([done, pending], []).refund_in_progress).toBe(false);
    expect(deriveRetentionFacts([{ ...done, full_refund: false }], []).refund_in_progress).toBe(true);
    expect(deriveRetentionFacts([{ ...done, status: 'failed' }], []).refund_in_progress).toBe(true);
  });

  it('records cancellation and holds as the newest action says', () => {
    const cancelled = ev('cancelled', '2027-02-01T10:00:00Z');
    const withdrawn = ev('cancellation_withdrawn', '2027-02-03T10:00:00Z');
    expect(deriveRetentionFacts([cancelled], []).cancelled_at).toBe('2027-02-01T10:00:00.000Z');
    expect(deriveRetentionFacts([withdrawn, cancelled], []).cancelled_at).toBeNull();
    const placed = ev('hold_placed', '2027-02-01T10:00:00Z');
    const released = ev('hold_released', '2027-02-05T10:00:00Z');
    expect(deriveRetentionFacts([placed], []).retention_hold).toBe(true);
    expect(deriveRetentionFacts([released, placed], []).retention_hold).toBe(false);
  });

  it('stacks paid storage extensions from the later of payment and the current end', () => {
    const first = ev('storage_extension', '2027-03-31T12:00:00Z', { status: 'paid', months: 12, ref: 'cs_1' });
    const second = ev('storage_extension', '2027-04-10T12:00:00Z', { status: 'paid', months: 12, ref: 'cs_2' });
    expect(deriveRetentionFacts([first], []).storage_extended_until).toBe('2028-03-31T12:00:00.000Z');
    expect(deriveRetentionFacts([second, first], []).storage_extended_until).toBe('2029-03-31T12:00:00.000Z');
    expect(deriveRetentionFacts([{ ...first, months: 0 }], []).storage_extended_until).toBeNull();
    // A later refunded, failed or unknown record takes the months away; the other extension still counts.
    const refunded = { ...second, status: 'refunded', occurred_at: '2027-05-01T12:00:00Z', event_id: 'evt_refund' };
    expect(deriveRetentionFacts([first, second, refunded], []).storage_extended_until).toBe('2028-03-31T12:00:00.000Z');
    expect(deriveRetentionFacts([{ ...first, status: 'mystery' }], []).storage_extended_until).toBeNull();
  });

  it('marks a correction while a rejected version is newer than every sent one', () => {
    expect(deriveRetentionFacts([], [{ version: 1, status: 'rejected' }]).correction_requested).toBe(true);
    expect(deriveRetentionFacts([], [{ version: 1, status: 'rejected' }, { version: 2, status: 'dispatched' }]).correction_requested).toBe(false);
    expect(deriveRetentionFacts([], [{ version: 1, status: 'dispatched' }, { version: 2, status: 'rejected' }]).correction_requested).toBe(true);
  });
});

describe('Stripe refund and dispute events', () => {
  const objects: Record<string, unknown> = {
    'disputes/dp_1': { id: 'dp_1', object: 'dispute', status: 'needs_response', charge: 'ch_1', payment_intent: 'pi_1', livemode: true },
    'refunds/re_1': { id: 're_1', object: 'refund', status: 'succeeded', charge: 'ch_1', payment_intent: 'pi_1' },
    'charges/ch_1': { id: 'ch_1', object: 'charge', amount: 12000, amount_refunded: 12000, refunded: true, payment_intent: 'pi_1', livemode: true },
  };
  const deps = (stored: OrderEventRecord[], seen = new Set<string>()) => ({
    retrieveStripeObject: async (kind: string, id: string) => objects[`${kind}/${id}`] ?? null,
    recordOrderEvent: async (record: OrderEventRecord) => {
      if (seen.has(record.stripeEventId)) return 'duplicate' as const;
      seen.add(record.stripeEventId);
      stored.push(record);
      return record.paymentReference === 'pi_1' ? ('recorded' as const) : ('order_not_found' as const);
    },
  });

  it('records a dispute from Stripe’s own copy, at the event’s Stripe time, once', async () => {
    const stored: OrderEventRecord[] = [];
    const d = deps(stored);
    const event = { id: 'evt_d1', type: 'charge.dispute.created', livemode: true, created: 1_800_000_000, objectId: 'dp_1' };
    expect(await processOrderEvent(event, d)).toEqual({ outcome: 'recorded' });
    expect(await processOrderEvent(event, d)).toEqual({ outcome: 'duplicate' });
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ kind: 'dispute', ref: 'dp_1', status: 'needs_response', paymentReference: 'pi_1', occurredAt: new Date(1_800_000_000_000).toISOString() });
  });

  it('records a full refund as full, and ignores objects Stripe does not know', async () => {
    const stored: OrderEventRecord[] = [];
    expect(await processOrderEvent({ id: 'evt_r1', type: 'refund.created', livemode: true, created: 1_800_000_000, objectId: 're_1' }, deps(stored))).toEqual({ outcome: 'recorded' });
    expect(stored[0]).toMatchObject({ kind: 'refund', fullRefund: true });
    expect(await processOrderEvent({ id: 'evt_r2', type: 'refund.created', livemode: true, created: 1_800_000_000, objectId: 're_missing' }, deps([]))).toMatchObject({ outcome: 'ignored' });
  });

  it('goes through the signed webhook and refuses an unsigned one', async () => {
    const stored: OrderEventRecord[] = [];
    const body = JSON.stringify({ id: 'evt_d2', type: 'charge.dispute.created', livemode: true, created: 1_800_000_000, data: { object: { id: 'dp_1' } } });
    const now = 1_800_000_010;
    const header = `t=${now},v1=${await signStripePayload('whsec_live', String(now), body)}`;
    const base = { secrets: { live: 'whsec_live' }, nowSeconds: now, retrieveCheckoutSession: async () => null, livePaymentLinkUrl: async () => null, createOrder: async () => null, recordPaidException: async () => undefined, ...deps(stored) };
    expect((await handleStripeWebhook(body, header, base)).body).toMatchObject({ outcome: 'recorded' });
    expect((await handleStripeWebhook(body, 't=1,v1=bad', base)).status).toBe(400);
    expect(stored).toHaveLength(1);
  });

  it('reads the storage-extension order reference only from its own field and format', () => {
    expect(storageExtensionOrderReference([{ key: 'orvell_order_reference', text: { value: ' orv-2027-0042 ' } }])).toBe('ORV-2027-0042');
    expect(storageExtensionOrderReference([{ key: 'other', text: { value: 'ORV-2027-0042' } }])).toBeNull();
    expect(storageExtensionOrderReference([{ key: 'orvell_order_reference', text: { value: 'ORV-27-1' } }])).toBeNull();
  });
});
