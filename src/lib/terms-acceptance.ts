import { currentLegalVersion } from '@/lib/legal-versions';

/**
 * Recording, per order, which Terms & Conditions, Privacy Policy and (photographer orders) Data Processing
 * Schedule the customer accepted at checkout. Pure rules; the database and Stripe are passed in.
 *
 * The facts come only from Stripe's own copy of the Checkout Session and Payment Link, asked server-side:
 * - Stripe's Terms of Service checkbox on the Payment Link (`consent.terms_of_service === "accepted"`);
 * - the order type. The Payment Links sell to direct customers only (owner decision, 23 December 2026): they have no
 *   order-type question, and the accepted Terms say the order is not made as a professional photographer or business. A link that still asks (dropdown custom field `ordertype`) is read by its answer;
 * - the Payment Link's metadata `terms_version`, `privacy_version` and (photographer orders) `dps_version`,
 *   which must name the versions in force now;
 * - the time Stripe created the checkout-completed event.
 * Marketing permission is a separate, optional choice and is never read from, or implied by, this acceptance.
 * A missing or doubtful fact never blocks or refunds the order: it records a rejected acceptance, and the
 * engine keeps the order local only.
 */

export type OrderType = 'photographer' | 'direct';
export type AcceptanceDecision =
  | { outcome: 'recorded'; orderType: OrderType; termsVersion: string; privacyVersion: string; dpsVersion: string | null; acceptedAt: string }
  | { outcome: 'rejected'; reason: string; orderType: OrderType | null };

export function orderTypeFromCustomFields(customFields: readonly unknown[]): OrderType | null {
  // Asked but not clearly answered stays unknown (null); not asked at all is the direct-only checkout.
  for (const field of customFields) {
    const f = field as { key?: unknown; dropdown?: { value?: unknown } } | null;
    // Stripe allows only letters and digits in a custom field key, so the links use `ordertype`.
    if (f?.key === 'ordertype' || f?.key === 'order_type') {
      const value = f.dropdown?.value;
      return value === 'photographer' || value === 'direct' ? value : null;
    }
  }
  return 'direct';
}

const LABEL = /^[A-Za-z0-9._-]{1,32}$/;

export function decideAcceptance(input: {
  consentTermsOfService: string | null;
  customFields: readonly unknown[];
  linkMetadata: Record<string, unknown> | null;
  eventCreatedSeconds: number | null | undefined;
}): AcceptanceDecision {
  const orderType = orderTypeFromCustomFields(input.customFields);
  const reject = (reason: string): AcceptanceDecision => ({ outcome: 'rejected', reason, orderType });
  if (input.consentTermsOfService !== 'accepted') return reject('no_terms_consent');
  if (!orderType) return reject('missing_order_type');
  if (!input.eventCreatedSeconds) return reject('no_acceptance_time');

  const meta = input.linkMetadata ?? {};
  const named = (key: string) => (typeof meta[key] === 'string' && LABEL.test(meta[key] as string) ? (meta[key] as string) : null);
  const terms = named('terms_version');
  const privacy = named('privacy_version');
  if (!terms || !privacy) return reject('link_versions_missing');
  if (terms !== currentLegalVersion('terms') || privacy !== currentLegalVersion('privacy')) return reject('version_not_current');
  let dps: string | null = null;
  if (orderType === 'photographer') {
    dps = named('dps_version');
    if (dps !== currentLegalVersion('dps')) return reject(dps ? 'version_not_current' : 'link_versions_missing');
  }
  return { outcome: 'recorded', orderType, termsVersion: terms, privacyVersion: privacy, dpsVersion: dps, acceptedAt: new Date(input.eventCreatedSeconds * 1000).toISOString() };
}

/** The engine feed's `terms_acceptance`: the complete object, or null. Never a partial object. */
export type EngineTermsAcceptance = {
  order_reference: string;
  order_type: OrderType;
  customer_id: string;
  terms_version: string;
  privacy_version: string;
  dps_version?: string;
  accepted_at: string;
};

export function engineTermsAcceptance(row: Record<string, unknown>): EngineTermsAcceptance | null {
  const text = (key: string) => (typeof row[key] === 'string' && (row[key] as string).length > 0 ? (row[key] as string) : null);
  const reference = text('order_reference');
  const type = row['acceptance_order_type'];
  const customer = text('acceptance_customer_id');
  const terms = text('terms_version');
  const privacy = text('privacy_version');
  const dps = text('dps_version');
  const at = text('terms_accepted_at');
  if (!reference || (type !== 'photographer' && type !== 'direct') || !customer || !terms || !privacy || !at) return null;
  if (!Number.isFinite(Date.parse(at))) return null;
  if (type === 'photographer' && !dps) return null;
  const orderType: OrderType = type;
  const base = { order_reference: reference, order_type: orderType, customer_id: customer, terms_version: terms, privacy_version: privacy };
  const acceptedAt = new Date(at).toISOString().replace('.000Z', 'Z');
  return type === 'photographer' ? { ...base, dps_version: dps as string, accepted_at: acceptedAt } : { ...base, accepted_at: acceptedAt };
}
