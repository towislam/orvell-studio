import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

// Exceptions are read in the browser under the database's admin-only rule. Changing them needs
// server-only access, so each function first checks the caller's own admin role.
type RoleCheck = { rpc: (fn: 'has_role', args: { _user_id: string; _role: 'admin' }) => PromiseLike<{ data: boolean | null; error: unknown }> };
async function requireAdmin(supabase: RoleCheck, userId: string) {
  const { data, error } = await supabase.rpc('has_role', { _user_id: userId, _role: 'admin' });
  if (error || data !== true) throw new Error('Forbidden');
}

const idInput = z.object({ id: z.string().uuid() });

export const reprocessPaymentException = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => idInput.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const { reprocessPaymentException: reprocess } = await import('@/lib/stripe-webhook.server');
    try {
      const result = await reprocess(data.id);
      return { outcome: result.outcome };
    } catch {
      return { outcome: 'failed' as const };
    }
  });

export const setPaymentExceptionStatus = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => idInput.extend({ status: z.enum(['dismissed', 'open']) }).parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const { setPaymentExceptionStatus: setStatus } = await import('@/lib/stripe-webhook.server');
    return { changed: await setStatus(data.id, data.status) };
  });
