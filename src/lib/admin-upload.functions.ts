import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { withdrawPortfolioPermission } from '@/lib/portfolio-permission';

// Administrator actions on upload invitations. The browser names an order only; the personal link is made
// on the server and goes straight into the customer's email, never back to the browser.
const order = z.object({ orderId: z.string().uuid() });

type AdminContext = { supabase: { rpc: (fn: 'has_role', args: { _user_id: string; _role: 'admin' }) => PromiseLike<{ data: boolean | null; error: unknown }> }; userId: string };
async function requireAdmin(context: AdminContext) {
  const { data: isAdmin, error } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (error || isAdmin !== true) throw new Error('Forbidden');
}

export const issueOrderUploadInvitation = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => order.parse(data))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { issueInvitationForOrder } = await import('@/lib/upload-invitations.server');
    const result = await issueInvitationForOrder(data.orderId, 'admin_issue', context.userId);
    return { outcome: result.outcome, detail: result.detail ?? null };
  });

export const revokeOrderUploadInvitation = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => order.parse(data))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { revokeInvitationForOrder } = await import('@/lib/upload-invitations.server');
    return revokeInvitationForOrder(data.orderId);
  });

export const recheckOrderUploadsWithMasv = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => order.parse(data))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { recheckOrderUploads } = await import('@/lib/upload-invitations.server');
    return recheckOrderUploads(data.orderId);
  });

export const checkUploadPortal = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { checkPortalWithMasv } = await import('@/lib/upload-invitations.server');
    return checkPortalWithMasv();
  });

/** Records a customer's withdrawal of portfolio and marketing permission. It can only turn a standing YES into NO. */
export const withdrawOrderPortfolioPermission = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => order.parse(data))
  .handler(async ({ data, context }) => {
    const result = await withdrawPortfolioPermission(context.supabase, context.userId, data.orderId);
    if (result.outcome === 'forbidden') throw new Error('Forbidden');
    return result;
  });
