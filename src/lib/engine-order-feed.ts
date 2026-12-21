import { deriveRetentionFacts, parseDeliveryFacts, parseRetentionEvents } from '@/lib/order-retention';
import { engineTermsAcceptance } from '@/lib/terms-acceptance';
import { isTestOrder } from '@/lib/test-orders';

/**
 * Turns one row of `engine_order_changes` into the object the production engine receives. The database adds
 * raw inputs (event history, delivery statuses, acceptance columns, download page opens); this function
 * derives the facts the engine reads and removes everything else, so the feed never carries internal data.
 */
const RAW_KEYS = ['retention_events', 'delivery_facts', 'acceptance_order_type', 'acceptance_customer_id', 'terms_version', 'privacy_version', 'dps_version', 'terms_accepted_at', 'download_page_opens'];

export type DownloadPageOpen = { version: number; first_opened_at: string };

export function toEngineOrder(row: Record<string, unknown>): Record<string, unknown> {
  const facts = deriveRetentionFacts(parseRetentionEvents(row['retention_events']), parseDeliveryFacts(row['delivery_facts']));
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) if (!RAW_KEYS.includes(key)) out[key] = value;
  return {
    ...out,
    ...facts,
    owner_test_order: isTestOrder({ payment_status: String(row['payment_status'] ?? ''), stripe_payment_reference: (row['stripe_payment_reference'] as string | null) ?? null }),
    terms_acceptance: engineTermsAcceptance(row),
    // The tracked download page was opened. This is NOT a completed download and the engine must not treat it as
    // one: `download_confirmations` (verified completion) is never sent from page opens.
    download_page_opens: parseDownloadPageOpens(row['download_page_opens']),
  };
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
