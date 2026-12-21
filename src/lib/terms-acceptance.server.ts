import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { decideAcceptance } from '@/lib/terms-acceptance';
import type { CheckoutSessionFacts, SessionRef } from '@/lib/stripe-webhook';
import { untypedRpc } from '@/lib/untyped-rpc.server';

/** The Payment Link's metadata, asked from Stripe with the key of its mode. */
async function paymentLinkMetadata(linkId: string, livemode: boolean): Promise<Record<string, unknown> | null> {
  const key = process.env[livemode ? 'STRIPE_SECRET_KEY' : 'STRIPE_SECRET_KEY_TEST'];
  if (!key || !/^plink_[A-Za-z0-9]+$/.test(linkId)) return null;
  const response = await fetch(`https://api.stripe.com/v1/payment_links/${linkId}`, { headers: { Authorization: `Bearer ${key}` } });
  if (!response.ok) return null;
  const link = (await response.json()) as { metadata?: unknown; livemode?: unknown };
  return link.livemode === livemode && link.metadata && typeof link.metadata === 'object' ? (link.metadata as Record<string, unknown>) : null;
}

/**
 * Records the acceptance (or why none could be recorded) for a newly created order. One event per Stripe event
 * (unique), and the order's acceptance columns are write-once in the database. Never throws into the order.
 */
export async function recordTermsAcceptanceForOrder(orderId: string, session: CheckoutSessionFacts, ref: SessionRef): Promise<void> {
  let linkMetadata: Record<string, unknown> | null = null;
  try {
    linkMetadata = await paymentLinkMetadata(session.paymentLink, session.livemode);
  } catch {
    linkMetadata = null;
  }
  const decision = decideAcceptance({ consentTermsOfService: session.consentTermsOfService, customFields: session.customFields, linkMetadata, eventCreatedSeconds: ref.eventCreated });
  const recorded = decision.outcome === 'recorded' ? decision : null;
  const { data, error } = await untypedRpc(supabaseAdmin, 'record_terms_acceptance', {
    p_order_id: orderId,
    p_stripe_event_id: ref.eventId,
    p_outcome: decision.outcome,
    p_reject_reason: decision.outcome === 'rejected' ? decision.reason : null,
    p_order_type: decision.orderType,
    p_terms_version: recorded?.termsVersion ?? null,
    p_privacy_version: recorded?.privacyVersion ?? null,
    p_dps_version: recorded?.dpsVersion ?? null,
    p_accepted_at: recorded?.acceptedAt ?? null,
    p_source: 'stripe_payment_link',
  });
  console.info('[terms-acceptance]', JSON.stringify({ order: orderId, event: ref.eventId, outcome: decision.outcome, reason: decision.outcome === 'rejected' ? decision.reason : undefined, stored: error ? `error_${error.code ?? 'unknown'}` : data }));
}

export async function loadTermsAcceptance(orderId: string) {
  const { data: order } = await supabaseAdmin.from('orders').select('*').eq('id', orderId).maybeSingle();
  const { untypedFrom } = await import('@/lib/untyped-rpc.server');
  const { data: events } = await untypedFrom(supabaseAdmin, 'order_acceptance_events').select('outcome, reject_reason, order_type, terms_version, privacy_version, dps_version, accepted_at, created_at').eq('order_id', orderId);
  const row = (order ?? {}) as Record<string, unknown>;
  return {
    orderType: (row['order_type'] as string | null) ?? null,
    termsVersion: (row['terms_version'] as string | null) ?? null,
    privacyVersion: (row['privacy_version'] as string | null) ?? null,
    dpsVersion: (row['dps_version'] as string | null) ?? null,
    acceptedAt: (row['terms_accepted_at'] as string | null) ?? null,
    events: (Array.isArray(events) ? events : []) as { outcome: string; reject_reason: string | null; created_at: string }[],
  };
}
