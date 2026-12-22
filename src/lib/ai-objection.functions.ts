import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { AI_OBJECTION_POLICY_VERSION, aiObjectionInputSchema, latestObjection, parseAiObjections } from '@/lib/ai-objection';

// The signed-in photographer (or an administrator acting on a written request) records or withdraws an objection.
// record_ai_objection checks in the database that the user owns the order or is an admin, appends a permanent row
// and marks the order changed so the Mac engine reads it on its next sync. Nothing is ever edited or deleted.
export const setAiObjection = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => aiObjectionInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { untypedRpc } = await import('@/lib/untyped-rpc.server');
    const { data: outcome, error } = await untypedRpc(supabaseAdmin, 'record_ai_objection', { p_order_id: data.orderId, p_actor_id: context.userId, p_objected: data.objected, p_policy_version: AI_OBJECTION_POLICY_VERSION });
    if (error) throw new Error('Could not record your choice. Please try again.');
    if (outcome === 'forbidden' || outcome === 'order_not_found') throw new Error('Forbidden');
    console.info('[ai-objection]', JSON.stringify({ order: data.orderId, objected: data.objected, outcome }));
    if (outcome === 'recorded') {
      // The owner is told about every change; a failed email never undoes the recorded choice.
      try {
        const { alertOwner } = await import('@/lib/notifications.server');
        await alertOwner(
          `ai-objection-${data.orderId}-${Date.now()}`,
          data.objected ? 'A customer objected to AI-assisted processing' : 'A customer withdrew an AI-processing objection',
          data.objected
            ? 'The objection is recorded on the order and sent to the production engine, which must complete this order without outside AI. It does not reverse processing that has already taken place.'
            : 'The withdrawal is recorded on the order. Withdrawing an objection does not, on its own, authorise AI-assisted processing.',
          `/admin/orders/${data.orderId}`,
          'Open the order',
        );
      } catch {
        console.error('[ai-objection]', JSON.stringify({ order: data.orderId, alert: 'failed' }));
      }
    }
    return { outcome: String(outcome) };
  });

export const getAiObjection = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => aiObjectionInputSchema.pick({ orderId: true }).parse(input))
  .handler(async ({ data, context }) => {
    // Row-level security returns rows only for the order's own photographer and administrators.
    const { data: rows, error } = await (context.supabase as unknown as { from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => PromiseLike<{ data: unknown; error: unknown }> } } })
      .from('order_ai_objections').select('objected, recorded_at, policy_version').eq('order_id', data.orderId);
    if (error) throw new Error('Could not load your AI processing choice.');
    const latest = latestObjection(parseAiObjections(rows));
    return { objected: latest?.objected ?? false, recordedAt: latest?.recorded_at ?? null };
  });
