import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { alertOwner, ensurePhotographerAccount } from '@/lib/notifications.server';
import { sendOrderEmailsFor } from '@/lib/order-emails.server';
import { issueInvitationForOrder } from '@/lib/upload-invitations.server';
import { processCheckoutSession, safeErrorText, type ProcessDeps, type WebhookDeps } from '@/lib/stripe-webhook';

async function stripeGet(path: string, key: string, what: string): Promise<unknown | null> {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, { headers: { Authorization: `Bearer ${key}` } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Stripe ${what} lookup failed: ${response.status}`);
  return (await response.json()) as unknown;
}

/** Real Stripe and database access for deciding what a Checkout Session becomes. */
function createProcessDeps(): ProcessDeps {
  return {
    async retrieveCheckoutSession(sessionId, livemode) {
      // A session belongs to one mode, so it is asked for with that mode's key; the live key never sees test sessions.
      const key = process.env[livemode ? 'STRIPE_SECRET_KEY' : 'STRIPE_SECRET_KEY_TEST'];
      if (!key) {
        if (livemode) throw new Error('STRIPE_SECRET_KEY is not configured');
        console.warn('[stripe-webhook] test payment ignored: STRIPE_SECRET_KEY_TEST is not configured');
        return null;
      }
      if (!/^cs_(live|test)_[A-Za-z0-9]+$/.test(sessionId)) return null;
      return stripeGet(`checkout/sessions/${sessionId}`, key, 'checkout session');
    },
    async livePaymentLinkUrl(paymentLinkId) {
      const key = process.env['STRIPE_SECRET_KEY'];
      if (!key) throw new Error('STRIPE_SECRET_KEY is not configured');
      if (!/^plink_[A-Za-z0-9]+$/.test(paymentLinkId)) return null;
      const link = (await stripeGet(`payment_links/${paymentLinkId}`, key, 'payment link')) as { url?: unknown; livemode?: unknown } | null;
      return link && link.livemode === true && typeof link.url === 'string' ? link.url : null;
    },
    async createOrder(order) {
      // One database routine saves photographer, order and note together, and refuses a second order for the same payment.
      const { data, error } = await supabaseAdmin.rpc('create_stripe_order', {
        p_session_id: order.sessionId,
        p_payment_reference: order.paymentReference,
        p_email: order.customer.email,
        p_name: order.customer.name,
        p_business_name: order.customer.business_name,
        // The database column is optional; the generated argument type is not.
        p_phone: order.customer.phone as string,
        p_package_name: order.packageName,
        p_photograph_count: order.photographCount,
        p_amount_pence: order.amountPence,
        p_note: order.note,
      });
      if (error) throw new Error(`order could not be created: ${error.code}`);
      return typeof data === 'string' ? { id: data } : null;
    },
    async onOrderCreated(orderId) {
      await sendOrderEmailsFor(orderId, ['confirmation', 'admin'], 'order_created');
      await ensurePhotographerAccount(orderId);
      await issueInvitationForOrder(orderId, 'order_created', null);
    },
    async recordPaidException(exception) {
      const { error } = await supabaseAdmin.rpc('record_stripe_payment_exception', {
        p_session_id: exception.sessionId,
        p_event_id: exception.eventId,
        p_event_type: exception.eventType,
        p_livemode: exception.livemode,
        p_amount_pence: exception.amountPence as number,
        p_currency: exception.currency as string,
        p_package_name: exception.packageName as string,
        p_reason: exception.reason,
      });
      if (error) throw new Error(`payment exception could not be recorded: ${error.code}`);
      await alertOwner(`payment-${exception.sessionId}`, 'A paid payment has not become an order', 'Stripe confirmed a payment that could not be turned into an order. It is listed under Payment Exceptions, where you can reprocess it.', '/admin/payment-exceptions', 'Review payment exceptions');
    },
  };
}

/** Everything the webhook needs. Runs only after the route has the raw signed request. */
export function createWebhookDeps(): WebhookDeps {
  return {
    ...createProcessDeps(),
    secrets: { live: process.env['STRIPE_WEBHOOK_SECRET'], test: process.env['STRIPE_WEBHOOK_SECRET_TEST'] },
    nowSeconds: Math.floor(Date.now() / 1000),
  };
}

export type ReprocessResult = { outcome: 'order_created' | 'duplicate' | 'ignored' | 'exception_recorded' | 'failed' | 'not_found' | 'already_resolved'; reason?: string };

/**
 * Runs a recorded exception through the same rules as the webhook, asking Stripe again.
 * The caller must already have confirmed the administrator role.
 */
export async function reprocessPaymentException(id: string, deps: ProcessDeps = createProcessDeps()): Promise<ReprocessResult> {
  const { data: row, error } = await supabaseAdmin.from('stripe_payment_exceptions').select('id, stripe_session_id, stripe_event_id, event_type, livemode, status, attempts').eq('id', id).maybeSingle();
  if (error) throw new Error(`payment exception lookup failed: ${error.code}`);
  if (!row) return { outcome: 'not_found' };
  if (row.status === 'resolved') return { outcome: 'already_resolved' };

  const attempt = { attempts: row.attempts + 1, last_attempt_at: new Date().toISOString() };
  let result: ReprocessResult;
  try {
    result = await processCheckoutSession({ eventId: row.stripe_event_id, eventType: row.event_type, sessionId: row.stripe_session_id, livemode: row.livemode }, deps);
    // A refused attempt is counted by the exception record itself; these two outcomes never touch it.
    if (result.outcome === 'ignored') await supabaseAdmin.from('stripe_payment_exceptions').update({ ...attempt, failure_reason: result.reason ?? 'ignored' }).eq('id', id);
  } catch (caught) {
    await supabaseAdmin.from('stripe_payment_exceptions').update(attempt).eq('id', id);
    result = { outcome: 'failed', reason: 'temporary_failure' };
    console.error('[stripe-webhook]', JSON.stringify({ source: 'admin_reprocess', event: row.stripe_event_id, session: row.stripe_session_id, outcome: 'failed', error: safeErrorText(caught) }));
    return result;
  }
  console.info('[stripe-webhook]', JSON.stringify({ source: 'admin_reprocess', event: row.stripe_event_id, session: row.stripe_session_id, ...result }));
  return result;
}

/** Marks an open exception as handled by hand, or reopens one. Resolved exceptions are tied to an order and never change. */
export async function setPaymentExceptionStatus(id: string, status: 'dismissed' | 'open'): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('stripe_payment_exceptions')
    .update({ status, resolved_at: status === 'dismissed' ? new Date().toISOString() : null })
    .eq('id', id)
    .eq('status', status === 'dismissed' ? 'open' : 'dismissed')
    .select('id');
  if (error) throw new Error(`payment exception update failed: ${error.code}`);
  return data.length > 0;
}
