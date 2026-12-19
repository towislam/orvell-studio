import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

// Sending an order email again needs server-only access, so the caller's own admin role is checked first.
// The browser only names an order and which of the fixed order emails; it never supplies a recipient or content.
const input = z.object({ orderId: z.string().uuid(), kind: z.enum(['confirmation', 'admin', 'upload']) });

export const resendOrderEmail = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => input.parse(data))
  .handler(async ({ data, context }) => {
    const { data: isAdmin, error } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
    if (error || isAdmin !== true) throw new Error('Forbidden');
    const { sendOrderEmailsFor } = await import('@/lib/order-emails.server');
    const results = await sendOrderEmailsFor(data.orderId, [data.kind], 'admin_resend');
    const result = results[data.kind];
    return { outcome: result?.outcome ?? ('failed' as const), reason: result?.reason ?? null };
  });
