import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { Json } from '@/integrations/supabase/types';
import { signApproval } from '@/lib/delivery-approval';
import { decideDelivery, type DecisionDeps, type DecisionResult } from '@/lib/delivery-decision';
import { DELIVERY_SELECT, toRecord, type DeliveryRow } from '@/lib/engine-api.server';

function outcomeOf(data: Json | null, error: { code?: string } | null, what: string): string {
  if (error) throw new Error(`${what} failed: ${error.code ?? 'unknown'}`);
  const outcome = data && typeof data === 'object' && !Array.isArray(data) ? data['outcome'] : undefined;
  if (typeof outcome !== 'string') throw new Error(`${what} returned no outcome`);
  return outcome;
}

function createDecisionDeps(): DecisionDeps {
  return {
    signingSecret: process.env['DELIVERY_SIGNING_PRIVATE_KEY'],
    now: () => new Date(),
    newNonce: () => crypto.randomUUID(),
    sign: signApproval,
    async load(deliveryId) {
      const { data, error } = await supabaseAdmin.from('order_deliveries').select(DELIVERY_SELECT).eq('id', deliveryId).maybeSingle();
      if (error) throw new Error(`delivery lookup failed: ${error.code}`);
      return data ? toRecord(data as unknown as DeliveryRow) : null;
    },
    async approve(input) {
      const { data, error } = await supabaseAdmin.rpc('approve_order_delivery', { p_delivery_id: input.deliveryId, p_admin_id: input.adminId, p_nonce: input.nonce, p_approved_at: input.approvedAt, p_payload: input.payload, p_signature: input.signature });
      return outcomeOf(data, error, 'approval');
    },
    async reject(input) {
      const { data, error } = await supabaseAdmin.rpc('reject_order_delivery', { p_delivery_id: input.deliveryId, p_admin_id: input.adminId, p_reason: input.reason });
      return outcomeOf(data, error, 'rejection');
    },
  };
}

/** The caller must already have confirmed the administrator role. Logs references and the outcome only. */
export async function decideDeliveryAsAdmin(input: { deliveryId: string; adminId: string; decision: 'approve' | 'reject'; reason: string }): Promise<DecisionResult> {
  const result = await decideDelivery(input, createDecisionDeps());
  console.info('[delivery-decision]', JSON.stringify({ delivery: input.deliveryId, decision: input.decision, outcome: result.outcome }));
  return result;
}
