import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { testOrderInputSchema } from '@/lib/test-orders';

// Owner test orders. Only an administrator reaches this, and only the server saves the order: the browser
// names a package and a recipient, never a price, a status or a reference.
type AdminContext = { supabase: { rpc: (fn: 'has_role', args: { _user_id: string; _role: 'admin' }) => PromiseLike<{ data: boolean | null; error: unknown }> }; userId: string };
async function requireAdmin(context: AdminContext) {
  const { data: isAdmin, error } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (error || isAdmin !== true) throw new Error('Forbidden');
}

export const createOwnerTestOrder = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => testOrderInputSchema.parse(data))
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { createTestOrder } = await import('@/lib/test-orders.server');
    return createTestOrder(data, context.userId);
  });
