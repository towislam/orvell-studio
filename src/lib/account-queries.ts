import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

// A photographer's own view. Reads run as the signed-in user, so the database's access rules return
// only their own record and orders; internal notes and delivery review records are never requested.
export type AccountOrder = Pick<Tables<'orders'>, 'id' | 'order_reference' | 'package_name' | 'photograph_count' | 'amount_pence' | 'currency' | 'payment_status' | 'workflow_status' | 'masv_upload_link' | 'upload_received_at' | 'delivered_at' | 'created_at'> & { download_available_until: string | null };
export type AccountData = { photographer: Pick<Tables<'photographers'>, 'name' | 'business_name' | 'email'> | null; orders: AccountOrder[] };

async function customerDownloadExpiry(orderId: string): Promise<string | null> {
  const rpc = supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
  const { data, error } = await rpc.call(supabase, 'customer_download_expiry', { p_order_id: orderId });
  return !error && typeof data === 'string' && Number.isFinite(Date.parse(data)) ? data : null;
}

export const accountQuery = (userId: string) =>
  queryOptions({
    queryKey: ['account', userId],
    queryFn: async (): Promise<AccountData> => {
      const { data: photographer, error } = await supabase.from('photographers').select('id, name, business_name, email').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      if (!photographer) return { photographer: null, orders: [] };
      const { data: orders, error: ordersError } = await supabase
        .from('orders')
        .select('id, order_reference, package_name, photograph_count, amount_pence, currency, payment_status, workflow_status, masv_upload_link, upload_received_at, delivered_at, created_at')
        .eq('photographer_id', photographer.id)
        .order('created_at', { ascending: false })
        .limit(200);
      if (ordersError) throw ordersError;
      // The download link's last day for delivered orders (the customer's own orders only, checked by the
      // database). If the database cannot answer, the date is simply not shown.
      const withExpiry = await Promise.all((orders ?? []).map(async (order) => ({
        ...order,
        download_available_until: order.delivered_at ? await customerDownloadExpiry(order.id) : null,
      })));
      return { photographer, orders: withExpiry };
    },
  });
