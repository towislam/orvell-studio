import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { untypedRpc } from '@/lib/untyped-rpc.server';

/**
 * The database's authoritative expiry of a delivery's download link (download_link_expiry: the retention period
 * after the delivery was sent, plus every paid storage extension). Null only when the delivery was never sent.
 * A failed lookup throws: the page must never treat an unknown expiry as expired, because expiry erases the
 * sealed link for good (a customer with a paid extension would lose access).
 */
export async function downloadLinkExpiry(orderId: string, dispatchedAt: string | null): Promise<string | null> {
  if (!dispatchedAt) return null;
  const { data, error } = await untypedRpc(supabaseAdmin, 'download_link_expiry', { p_order_id: orderId, p_dispatched_at: dispatchedAt });
  if (error || typeof data !== 'string' || !Number.isFinite(Date.parse(data))) throw new Error(`download link expiry lookup failed: ${error?.code ?? 'unexpected answer'}`);
  return new Date(data).toISOString();
}
