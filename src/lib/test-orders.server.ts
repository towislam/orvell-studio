import { sendOrderEmailsFor } from '@/lib/order-emails.server';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { ensurePhotographerAccount } from '@/lib/notifications.server';
import { issueInvitationForOrder } from '@/lib/upload-invitations.server';
import { planTestOrder, type TestOrderInput } from '@/lib/test-orders';
import { untypedRpc } from '@/lib/untyped-rpc.server';

export type TestOrderResult = { outcome: 'created'; orderId: string; orderReference: string | null; followUp: 'done' | 'partial' };

/**
 * Saves an owner test order through `create_owner_test_order` (service role only, one transaction) and then
 * runs exactly what a paid order runs after creation. The caller must already have confirmed the admin role.
 */
export async function createTestOrder(input: TestOrderInput, adminId: string): Promise<TestOrderResult> {
  const plan = planTestOrder(input, adminId, new Date());
  const { data, error } = await untypedRpc(supabaseAdmin, 'create_owner_test_order', {
    p_email: plan.email,
    p_name: plan.name,
    p_business_name: plan.businessName,
    p_package_name: plan.packageName,
    p_photograph_count: plan.photographCount,
    p_created_by: adminId,
    p_note: plan.note,
  });
  if (error || typeof data !== 'string') throw new Error(`test order could not be created: ${(error as { code?: string } | null)?.code ?? 'no_id'}`);
  const orderId = data;

  // The follow-up of processCheckoutSession's onOrderCreated: the customer confirmation in its owner-test wording
  // ("no payment was taken"), the account and the upload invitation. Never the new-order admin email, which says a
  // payment was received. A failure here never undoes the order; each step can be repeated from the order page.
  let followUp: 'done' | 'partial' = 'done';
  for (const step of [
    () => sendOrderEmailsFor(orderId, ['confirmation'], 'order_created'),
    () => ensurePhotographerAccount(orderId),
    () => issueInvitationForOrder(orderId, 'order_created', null),
  ]) {
    try {
      await step();
    } catch {
      followUp = 'partial';
    }
  }
  const { data: row } = await supabaseAdmin.from('orders').select('order_reference').eq('id', orderId).maybeSingle();
  console.info('[test-order]', JSON.stringify({ order: orderId, outcome: 'created', followUp }));
  return { outcome: 'created', orderId, orderReference: row?.order_reference ?? null, followUp };
}
