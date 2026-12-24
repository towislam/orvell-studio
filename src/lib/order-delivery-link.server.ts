import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { downloadLinkExpiry } from '@/lib/download-expiry.server';
import { downloadAccessToken, hashAccessToken } from '@/lib/download-link';
import { newestSentDeliveries, resolveDeliveryLink, type OrderDeliveryLink } from '@/lib/order-delivery-link';
import { PUBLIC_SITE_ORIGIN } from '@/lib/site-url';

/** Each order's current download page address, by order id. Callers must have confirmed an administrator first. Never logged. */
export async function loadDeliveryLinks(orderId?: string): Promise<Record<string, OrderDeliveryLink>> {
  let query = supabaseAdmin.from('order_deliveries').select('id, order_id, status, dispatched_at, link:delivery_download_links(url_ciphertext, access_token_hash)').in('status', ['dispatched', 'downloaded']).order('dispatched_at', { ascending: false }).limit(500);
  if (orderId) query = query.eq('order_id', orderId);
  const { data, error } = await query;
  if (error) throw new Error(`delivery link lookup failed: ${error.code}`);
  const newest = newestSentDeliveries(data.map((row) => ({ id: row.id, orderId: row.order_id, status: row.status, dispatchedAt: row.dispatched_at, hasLink: Boolean(row.link?.url_ciphertext), accessTokenHash: row.link?.access_token_hash ?? null })));
  const secret = process.env['DELIVERY_SIGNING_PRIVATE_KEY'];
  const deps = { origin: PUBLIC_SITE_ORIGIN, now: new Date(), token: async (id: string) => (secret ? downloadAccessToken(secret, id) : null), hash: hashAccessToken, expiry: downloadLinkExpiry };
  return Object.fromEntries(await Promise.all([...newest].map(async ([id, delivery]) => [id, await resolveDeliveryLink(delivery, deps)] as const)));
}
