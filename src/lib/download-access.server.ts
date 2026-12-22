import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { downloadLinkExpiry } from '@/lib/download-expiry.server';
import { hashAccessToken, isMasvDownloadUrl, openDownloadUrl } from '@/lib/download-link';
import type { DownloadAccessDeps } from '@/lib/download-access';
import { eraseDownloadLink } from '@/lib/notifications.server';
import { untypedFrom, untypedRpc } from '@/lib/untyped-rpc.server';

// Database access for the tracked download page. Logs carry the delivery id and an outcome only: never the
// token or the address.
export function createDownloadAccessDeps(): DownloadAccessDeps {
  return {
    hashToken: hashAccessToken,
    async findLink(tokenHash) {
      const { data, error } = await untypedFrom(supabaseAdmin, 'delivery_download_links').select('delivery_id, url_ciphertext, delivery:order_deliveries!inner(order_id, status, dispatched_at)').eq('access_token_hash', tokenHash).maybeSingle();
      if (error) throw new Error(`download page lookup failed: ${error.code ?? 'unknown'}`);
      const row = data as { delivery_id: string; url_ciphertext: string | null; delivery: { order_id: string; status: string; dispatched_at: string | null } } | null;
      if (!row) return null;
      const expiresAt = await downloadLinkExpiry(row.delivery.order_id, row.delivery.dispatched_at);
      return { deliveryId: row.delivery_id, status: row.delivery.status, dispatchedAt: row.delivery.dispatched_at, hasLink: Boolean(row.url_ciphertext), expiresAt };
    },
    async recordOpen(deliveryId, at) {
      const { error } = await untypedRpc(supabaseAdmin, 'record_download_page_open', { p_delivery_id: deliveryId, p_at: at });
      if (error) console.error('[download-page]', JSON.stringify({ delivery: deliveryId, outcome: 'open_not_recorded' }));
    },
    async openLink(deliveryId) {
      const secret = process.env['DELIVERY_SIGNING_PRIVATE_KEY'];
      const { data } = await supabaseAdmin.from('delivery_download_links').select('url_ciphertext').eq('delivery_id', deliveryId).maybeSingle();
      if (!secret || !data?.url_ciphertext) return null;
      try {
        const url = await openDownloadUrl(secret, deliveryId, data.url_ciphertext);
        return isMasvDownloadUrl(url) ? url : null;
      } catch {
        return null;
      }
    },
    eraseLink: eraseDownloadLink,
    async linkProtection(deliveryId) {
      // Any failure to get the answer keeps the link: only a clear "not protected" lets the page erase it.
      const { data: delivery, error } = await supabaseAdmin.from('order_deliveries').select('order_id').eq('id', deliveryId).maybeSingle();
      if (error || !delivery) return 'unknown';
      const { data, error: protectionError } = await untypedRpc(supabaseAdmin, 'download_link_protection', { p_order_id: delivery.order_id, p_delivery_id: deliveryId });
      if (protectionError) return 'unknown';
      if (data === null) return null;
      return typeof data === 'string' ? data : 'unknown';
    },
  };
}
