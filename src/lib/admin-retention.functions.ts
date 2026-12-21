import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

// Retention facts an administrator records by hand: cancellation and a retention hold. Each action is a new,
// permanent event (never an edit), so the history stays auditable. Nothing here deletes or moves files.
type AdminContext = { supabase: { rpc: (fn: 'has_role', args: { _user_id: string; _role: 'admin' }) => PromiseLike<{ data: boolean | null; error: unknown }> }; userId: string };
async function requireAdmin(context: AdminContext) {
  const { data: isAdmin, error } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (error || isAdmin !== true) throw new Error('Forbidden');
}

export const adminRetentionActions = ['cancelled', 'cancellation_withdrawn', 'hold_placed', 'hold_released'] as const;
const actionInput = z.object({ orderId: z.string().uuid(), action: z.enum(adminRetentionActions), note: z.string().trim().min(3).max(500) });
const orderInput = z.object({ orderId: z.string().uuid() });

export const recordAdminRetentionEvent = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => actionInput.parse(data))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { recordAdminRetention } = await import('@/lib/order-retention.server');
    return recordAdminRetention(data.orderId, data.action, data.note, context.userId);
  });

export const getOrderRetention = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => orderInput.parse(data))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { loadOrderRetention } = await import('@/lib/order-retention.server');
    return loadOrderRetention(data.orderId);
  });

export const getTermsAcceptance = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => orderInput.parse(data))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { loadTermsAcceptance } = await import('@/lib/terms-acceptance.server');
    return loadTermsAcceptance(data.orderId);
  });
