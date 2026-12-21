import { deriveRetentionFacts, parseRetentionEvents } from '@/lib/order-retention';
import { untypedFrom } from '@/lib/untyped-rpc.server';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { Json } from '@/integrations/supabase/types';
import { seedFromSecret, signDecision } from '@/lib/delivery-approval';
import { decideDelivery, type DecisionDelivery, type DecisionDeps, type DecisionResult } from '@/lib/delivery-decision';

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
    sign: async (payload, secret) => signDecision(payload, await seedFromSecret(secret)),
    async load(deliveryId): Promise<DecisionDelivery | null> {
      const { data, error } = await supabaseAdmin
        .from('order_deliveries')
        .select('id, order_id, delivery_version, photo_count, manifest_checksum, recipient_email, status, order:orders!inner(order_reference, photographer:photographers!inner(email))')
        .eq('id', deliveryId)
        .maybeSingle();
      if (error) throw new Error(`delivery lookup failed: ${error.code}`);
      if (!data) return null;
      const { data: events } = await untypedFrom(supabaseAdmin, 'order_retention_events').select('kind, ref, status, occurred_at, event_id').eq('order_id', data.order_id);
      const cancelled = deriveRetentionFacts(parseRetentionEvents(events), []).cancelled_at !== null;
      return { cancelled, id: data.id, orderId: data.order_id, orderReference: data.order.order_reference, deliveryVersion: data.delivery_version, photoCount: data.photo_count, manifestChecksum: data.manifest_checksum, recipientEmail: data.recipient_email, registeredEmail: data.order.photographer.email, status: data.status };
    },
    async approve(input) {
      const { data, error } = await supabaseAdmin.rpc('approve_order_delivery', { p_delivery_id: input.deliveryId, p_admin_id: input.adminId, p_nonce: input.nonce, p_approved_at: input.issuedAt, p_expires_at: input.expiresAt, p_kid: input.envelope.kid, p_payload: input.envelope.payload, p_signature: input.envelope.signature });
      return outcomeOf(data, error, 'approval');
    },
    async reject(input) {
      const { data, error } = await supabaseAdmin.rpc('reject_order_delivery', { p_delivery_id: input.deliveryId, p_admin_id: input.adminId, p_reason: input.reason, p_nonce: input.nonce, p_rejected_at: input.issuedAt, p_kid: input.envelope.kid, p_payload: input.envelope.payload, p_signature: input.envelope.signature });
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
