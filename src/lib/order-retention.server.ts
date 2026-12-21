import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { deriveRetentionFacts, parseDeliveryFacts, parseRetentionEvents, type RetentionEvent, type RetentionFacts } from '@/lib/order-retention';
import { untypedFrom, untypedRpc } from '@/lib/untyped-rpc.server';

export type LinkProtection = { version: string; status: string; linkStored: boolean; expiresAt: string | null; protection: string | null };
export type OrderRetentionView = { facts: RetentionFacts; events: (RetentionEvent & { source: string; note: string | null })[]; links: LinkProtection[] };

/** Stores one administrator action as a new event and marks the order changed for the engine feed. */
export async function recordAdminRetention(orderId: string, kind: 'cancelled' | 'cancellation_withdrawn' | 'hold_placed' | 'hold_released', note: string, adminId: string): Promise<{ outcome: string }> {
  const { data, error } = await untypedRpc(supabaseAdmin, 'record_admin_retention_event', { p_order_id: orderId, p_kind: kind, p_note: note, p_admin_id: adminId });
  if (error) throw new Error(`retention event could not be recorded: ${error.code ?? 'unknown'}`);
  console.info('[order-retention]', JSON.stringify({ order: orderId, kind, outcome: data }));
  return { outcome: typeof data === 'string' ? data : 'recorded' };
}

/** The order's retention history (newest first) and the facts the engine receives. */
export async function loadOrderRetention(orderId: string): Promise<OrderRetentionView> {
  const { data: events, error } = await untypedFrom(supabaseAdmin, 'order_retention_events').select('kind, ref, status, occurred_at, event_id, months, full_refund, source, note').eq('order_id', orderId);
  if (error) throw new Error(`retention lookup failed: ${error.code ?? 'unknown'}`);
  const { data: deliveries, error: deliveryError } = await supabaseAdmin.from('order_deliveries').select('id, delivery_version, status, dispatched_at').eq('order_id', orderId);
  if (deliveryError) throw new Error(`delivery lookup failed: ${deliveryError.code}`);
  const parsed = parseRetentionEvents(events);
  const facts = deriveRetentionFacts(parsed, parseDeliveryFacts((deliveries ?? []).map((d) => ({ version: d.delivery_version, status: d.status }))));
  const extra = new Map((Array.isArray(events) ? events : []).map((e: { event_id: string; source: string; note: string | null }) => [e.event_id, e]));
  const rows = parsed
    .map((e) => ({ ...e, source: extra.get(e.event_id)?.source ?? 'unknown', note: extra.get(e.event_id)?.note ?? null }))
    .sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at));
  // Why each stored download link is kept: the same database rules the daily cleanup uses.
  const links: LinkProtection[] = [];
  for (const d of deliveries ?? []) {
    if (!d.dispatched_at) continue;
    const [{ data: protection }, { data: expiry }, { data: link }] = await Promise.all([
      untypedRpc(supabaseAdmin, 'download_link_protection', { p_order_id: orderId, p_delivery_id: d.id }),
      untypedRpc(supabaseAdmin, 'download_link_expiry', { p_order_id: orderId, p_dispatched_at: d.dispatched_at }),
      untypedFrom(supabaseAdmin, 'delivery_download_links').select('url_ciphertext').eq('delivery_id', d.id).maybeSingle(),
    ]);
    links.push({ version: d.delivery_version, status: d.status, linkStored: Boolean((link as { url_ciphertext?: string | null } | null)?.url_ciphertext), expiresAt: typeof expiry === 'string' ? expiry : null, protection: typeof protection === 'string' ? protection : null });
  }
  return { facts, events: rows, links };
}
