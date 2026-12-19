import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

// A photographer's own view. Reads run as the signed-in user, so the database's access rules return
// only their own record and orders; internal notes and delivery review records are never requested.
export type AccountOrder = Pick<Tables<'orders'>, 'id' | 'order_reference' | 'package_name' | 'photograph_count' | 'amount_pence' | 'currency' | 'payment_status' | 'workflow_status' | 'masv_upload_link' | 'upload_received_at' | 'delivered_at' | 'created_at'>;
export type AccountData = { photographer: Pick<Tables<'photographers'>, 'name' | 'business_name' | 'email'> | null; orders: AccountOrder[] };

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
      return { photographer, orders };
    },
  });
