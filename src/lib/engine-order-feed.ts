import { engineAiConsent } from '@/lib/ai-objection';
import { deriveRetentionFacts, parseDeliveryFacts, parseRetentionEvents } from '@/lib/order-retention';
import { authorisedAcceptance, externalAiAuthorisation } from '@/lib/external-ai-authorisation';
import { engineTermsAcceptance, type OrderType } from '@/lib/terms-acceptance';
import { portfolioPermissionStatus, type PermissionRecord, type PermissionStatus } from '@/lib/portfolio-permission';
import { isTestOrder } from '@/lib/test-orders';

/**
 * Turns one row of `engine_order_changes` into the object the production engine receives. The database adds
 * raw inputs (event history, delivery statuses, acceptance columns, download page opens); this function
 * derives the facts the engine reads and removes everything else, so the feed never carries internal data.
 */
const RAW_KEYS = ['ai_objections', 'authoritative_link_expiry', 'retention_events', 'delivery_facts', 'acceptance_order_type', 'acceptance_customer_id', 'terms_version', 'privacy_version', 'dps_version', 'terms_accepted_at', 'download_page_opens', 'portfolio_answer'];

export type DownloadPageOpen = { version: number; first_opened_at: string };

export function toEngineOrder(row: Record<string, unknown>, authorisation: Readonly<Record<OrderType, boolean>> = externalAiAuthorisation): Record<string, unknown> {
  const facts = deriveRetentionFacts(parseRetentionEvents(row['retention_events']), parseDeliveryFacts(row['delivery_facts']));
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) if (!RAW_KEYS.includes(key)) out[key] = value;
  // storage_extended_until is the database's authoritative expiry (14 days after the newest sent delivery plus every
  // extension whose latest status is paid), never a figure computed here or on the Mac. With no paid extension, or
  // before anything is sent, it is null and the engine keeps its normal rules.
  const authoritative = typeof row['authoritative_link_expiry'] === 'string' && Number.isFinite(Date.parse(row['authoritative_link_expiry'] as string)) ? new Date(row['authoritative_link_expiry'] as string).toISOString() : null;
  return {
    ...out,
    ...facts,
    storage_extended_until: facts.storage_extended_until && authoritative ? authoritative : null,
    // The customer's objection control, in the engine's existing ai_processing_consent contract (null = never used).
    ai_processing_consent: engineAiConsent(row['ai_objections']),
    owner_test_order: isTestOrder({ payment_status: String(row['payment_status'] ?? ''), stripe_payment_reference: (row['stripe_payment_reference'] as string | null) ?? null }),
    // Null unless the acceptance is complete AND the owner has authorised outside AI for this order type.
    terms_acceptance: authorisedAcceptance(engineTermsAcceptance(row), authorisation),
    // The tracked download page was opened. This is NOT a completed download and the engine must not treat it as
    // one: `download_confirmations` (verified completion) is never sent from page opens.
    download_page_opens: parseDownloadPageOpens(row['download_page_opens']),
    // Whether the customer allows portfolio and marketing use. Only 'yes' permits it; anything else, or null, does not.
    marketing_permission: engineMarketingPermission(row['portfolio_answer']),
  };
}

/** The order's answer as it stands now: yes, no, withdrawn or unanswered. Null when it could not be read. */
export function engineMarketingPermission(raw: unknown): { status: PermissionStatus; answered_at: string | null } | null {
  if (!raw || typeof raw !== 'object') return null;
  const answer = raw as PermissionRecord;
  return { status: portfolioPermissionStatus(answer), answered_at: answer.portfolio_permission_at ?? null };
}

export function parseDownloadPageOpens(raw: unknown): DownloadPageOpen[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const r = item as Record<string, unknown> | null;
    const version = Number(r?.['version']);
    const at = typeof r?.['first_opened_at'] === 'string' ? (r['first_opened_at'] as string) : '';
    return Number.isInteger(version) && version > 0 && Number.isFinite(Date.parse(at)) ? [{ version, first_opened_at: new Date(at).toISOString() }] : [];
  });
}
