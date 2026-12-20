import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

// Portfolio and marketing permission as it stands today. The customer's own answer and its time are never
// rewritten: a withdrawal is recorded beside them, and from then on the permission counts as NO.

export type PermissionRecord = {
  portfolio_permission: boolean | null;
  portfolio_permission_at: string | null;
  portfolio_permission_withdrawn_at: string | null;
};
export type PermissionStatus = 'yes' | 'no' | 'withdrawn' | 'unanswered';

export function portfolioPermissionStatus(record: Pick<PermissionRecord, 'portfolio_permission' | 'portfolio_permission_withdrawn_at'>): PermissionStatus {
  if (record.portfolio_permission === true) return record.portfolio_permission_withdrawn_at ? 'withdrawn' : 'yes';
  return record.portfolio_permission === false ? 'no' : 'unanswered';
}

/** The only test for using photographs in the portfolio or marketing: a YES that has not been withdrawn. */
export const portfolioPermissionGranted = (record: Pick<PermissionRecord, 'portfolio_permission' | 'portfolio_permission_withdrawn_at'>) => portfolioPermissionStatus(record) === 'yes';

export type WithdrawalOutcome = 'withdrawn' | 'forbidden' | 'not_found' | 'not_given' | 'already_withdrawn' | 'failed';

/**
 * Records a customer's withdrawal of a YES. Runs as the signed-in person, so the database's own access rules
 * apply as well as the administrator check here. It can only ever turn a standing YES into NO: there is no
 * path from NO, or from no answer, to YES.
 */
export async function withdrawPortfolioPermission(client: SupabaseClient<Database>, userId: string, orderId: string): Promise<{ outcome: WithdrawalOutcome; withdrawnAt: string | null }> {
  const { data: isAdmin, error: roleError } = await client.rpc('has_role', { _user_id: userId, _role: 'admin' });
  if (roleError || isAdmin !== true) return { outcome: 'forbidden', withdrawnAt: null };
  const { data: order, error } = await client.from('orders').select('portfolio_permission, portfolio_permission_withdrawn_at').eq('id', orderId).maybeSingle();
  if (error) return { outcome: 'failed', withdrawnAt: null };
  if (!order) return { outcome: 'not_found', withdrawnAt: null };
  const status = portfolioPermissionStatus(order);
  if (status === 'withdrawn') return { outcome: 'already_withdrawn', withdrawnAt: order.portfolio_permission_withdrawn_at };
  if (status !== 'yes') return { outcome: 'not_given', withdrawnAt: null };
  const { data: saved, error: saveError } = await client.from('orders')
    .update({ portfolio_permission_withdrawn_at: new Date().toISOString(), portfolio_permission_withdrawn_by: userId })
    .eq('id', orderId).is('portfolio_permission', true).is('portfolio_permission_withdrawn_at', null)
    .select('portfolio_permission_withdrawn_at');
  const row = saved?.[0];
  if (saveError || !row) return { outcome: 'failed', withdrawnAt: null };
  return { outcome: 'withdrawn', withdrawnAt: row.portfolio_permission_withdrawn_at };
}
