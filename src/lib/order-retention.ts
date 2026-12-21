/**
 * Retention facts for the ORVELL production engine, derived from an append-only event history.
 *
 * Nothing here deletes anything. The engine's retention rules keep an order protected while any of these facts
 * says so (dispute, refund, correction, hold, cancellation) and use storage_extended_until as a later due date.
 *
 * Order and duplicates: every fact is recomputed from the whole history, sorted by the time Stripe (or the
 * administrator's action) says it happened, never by arrival. A Stripe event is stored once (its event id is
 * unique), so a repeated or late delivery can never undo a newer fact.
 */

export const retentionEventKinds = ['dispute', 'refund', 'storage_extension', 'cancelled', 'cancellation_withdrawn', 'hold_placed', 'hold_released'] as const;
export type RetentionEventKind = (typeof retentionEventKinds)[number];

export type RetentionEvent = {
  kind: RetentionEventKind;
  /** The Stripe object (dispute, refund, checkout session) or admin action it is about. */
  ref: string;
  /** Stripe's status of that object (dispute and refund), or 'paid' for a storage extension. */
  status: string | null;
  occurred_at: string;
  /** Unique per event; Stripe event id or admin action id. Ties at the same moment are broken by it. */
  event_id: string;
  /** Storage extension only. */
  months?: number | null;
  /** Refund only: whether Stripe reports the whole charge as refunded after this refund. */
  full_refund?: boolean | null;
};

export type DeliveryFact = { version: number; status: string };

export type RetentionFacts = {
  dispute: boolean;
  refund_in_progress: boolean;
  retention_hold: boolean;
  correction_requested: boolean;
  cancelled_at: string | null;
  storage_extended_until: string | null;
};

/** Dispute statuses after which a dispute no longer protects the order. A lost dispute keeps protecting it. */
const DISPUTE_SETTLED = new Set(['won', 'warning_closed']);
/** Refund statuses that are still under way. */
const REFUND_OPEN = new Set(['pending', 'requires_action']);

function byTime(a: RetentionEvent, b: RetentionEvent): number {
  const t = Date.parse(a.occurred_at) - Date.parse(b.occurred_at);
  return t !== 0 ? t : a.event_id < b.event_id ? -1 : a.event_id > b.event_id ? 1 : 0;
}

function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/**
 * The facts the engine reads (`dispute`, `refund_in_progress`, `retention_hold`, `correction_requested`,
 * `cancelled_at`, `storage_extended_until`), from the order's events and deliveries.
 * Malformed events are skipped; the engine treats anything it cannot read as "keep protected".
 */
export function deriveRetentionFacts(events: readonly RetentionEvent[], deliveries: readonly DeliveryFact[]): RetentionFacts {
  const valid = events.filter((e) => (retentionEventKinds as readonly string[]).includes(e.kind) && Number.isFinite(Date.parse(e.occurred_at)) && typeof e.event_id === 'string');
  const sorted = [...valid].sort(byTime);

  const disputes = new Map<string, string>();
  const refunds = new Map<string, { status: string; full: boolean }>();
  let cancelledAt: string | null = null;
  let hold = false;
  const extensions = new Map<string, RetentionEvent>();

  for (const e of sorted) {
    switch (e.kind) {
      case 'dispute':
        disputes.set(e.ref, e.status ?? 'unknown');
        break;
      case 'refund':
        refunds.set(e.ref, { status: e.status ?? 'unknown', full: e.full_refund === true });
        break;
      case 'cancelled':
        cancelledAt = cancelledAt ?? new Date(e.occurred_at).toISOString();
        break;
      case 'cancellation_withdrawn':
        cancelledAt = null;
        break;
      case 'hold_placed':
        hold = true;
        break;
      case 'hold_released':
        hold = false;
        break;
      case 'storage_extension':
        // The newest record of each extension decides (as paid_storage_months does in the database): a later
        // refunded, failed or cancelled record takes its months away again.
        extensions.set(e.ref, e);
        break;
    }
  }

  // Only extensions whose newest status is 'paid' count; any other or unknown status grants nothing. They stack:
  // each adds its months to the later of its payment time and the current end.
  let extendedUntil: Date | null = null;
  for (const e of [...extensions.values()].sort(byTime)) {
    const months = e.months;
    if (e.status !== 'paid' || typeof months !== 'number' || !Number.isInteger(months) || months < 1 || months > 60) continue;
    const paidAt = new Date(e.occurred_at);
    extendedUntil = addMonths(extendedUntil && extendedUntil > paidAt ? extendedUntil : paidAt, months);
  }

  const dispute = [...disputes.values()].some((status) => !DISPUTE_SETTLED.has(status));
  // A refund under way, a failed or cancelled one, or a partial refund all need the owner's eye before anything
  // is removed. A completed full refund turns the order's payment status to `refunded` instead.
  const refundInProgress = [...refunds.values()].some((r) => REFUND_OPEN.has(r.status) || r.status === 'failed' || (r.status === 'succeeded' && !r.full));

  const sent = deliveries.filter((d) => d.status === 'dispatched' || d.status === 'downloaded').map((d) => d.version);
  const rejected = deliveries.filter((d) => d.status === 'rejected').map((d) => d.version);
  const newestSent = sent.length ? Math.max(...sent) : 0;
  const correctionRequested = rejected.some((version) => version > newestSent);

  return {
    dispute,
    refund_in_progress: refundInProgress,
    retention_hold: hold,
    correction_requested: correctionRequested,
    cancelled_at: cancelledAt,
    storage_extended_until: extendedUntil ? extendedUntil.toISOString() : null,
  };
}

/** Raw event rows as the database returns them; anything unexpected is dropped rather than trusted. */
export function parseRetentionEvents(raw: unknown): RetentionEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: RetentionEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r['kind'] !== 'string' || typeof r['ref'] !== 'string' || typeof r['occurred_at'] !== 'string' || typeof r['event_id'] !== 'string') continue;
    out.push({
      kind: r['kind'] as RetentionEventKind,
      ref: r['ref'],
      status: typeof r['status'] === 'string' ? r['status'] : null,
      occurred_at: r['occurred_at'],
      event_id: r['event_id'],
      months: typeof r['months'] === 'number' ? r['months'] : null,
      full_refund: typeof r['full_refund'] === 'boolean' ? r['full_refund'] : null,
    });
  }
  return out;
}

export function parseDeliveryFacts(raw: unknown): DeliveryFact[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const r = item as Record<string, unknown> | null;
    const version = Number(r?.['version']);
    return r && Number.isInteger(version) && version > 0 && typeof r['status'] === 'string' ? [{ version, status: r['status'] }] : [];
  });
}
