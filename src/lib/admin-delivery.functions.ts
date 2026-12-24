import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

// The owner's approve or reject decision. The browser names a delivery and a decision only; the signature
// is made on the server, after the caller's own administrator role has been confirmed.
const input = z.object({ deliveryId: z.string().uuid(), decision: z.enum(['approve', 'reject']), reason: z.string().trim().max(2000).default('') });

export const decideOrderDelivery = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => input.parse(data))
  .handler(async ({ data, context }) => {
    const { data: isAdmin, error } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
    if (error || isAdmin !== true) throw new Error('Forbidden');
    const { decideDeliveryAsAdmin } = await import('@/lib/delivery-decision.server');
    return decideDeliveryAsAdmin({ deliveryId: data.deliveryId, adminId: context.userId, decision: data.decision, reason: data.reason });
  });
