import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

// The customer's download page address opens their photographs, so it is only worked out on the server, after the
// caller's own administrator role has been confirmed.
export const getDeliveryLinks = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ orderId: z.string().uuid().optional() }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: isAdmin, error } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
    if (error || isAdmin !== true) throw new Error('Forbidden');
    const { loadDeliveryLinks } = await import('@/lib/order-delivery-link.server');
    return loadDeliveryLinks(data.orderId);
  });
