import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { alertOwner, ensurePhotographerAccount, tellOwner } from '@/lib/notifications.server';
import { sendOrderEmailsFor } from '@/lib/order-emails.server';
import { freeTrial } from '@/lib/pricing-catalog';
import { invitationHeld } from '@/lib/photographer-orders';
import { issueInvitationForOrder } from '@/lib/upload-invitations.server';
import { processCheckoutSession, safeErrorText, type ProcessDeps, type WebhookDeps } from '@/lib/stripe-webhook';
import type { OrderEventDeps } from '@/lib/stripe-order-events';
import { recordTermsAcceptanceForOrder } from '@/lib/terms-acceptance.server';
import { untypedRpc } from '@/lib/untyped-rpc.server';

const stripeKey = (livemode: boolean) => process.env[livemode ? 'STRIPE_SECRET_KEY' : 'STRIPE_SECRET_KEY_TEST'];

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
      // total_details.breakdown names the coupon of each applied discount in every Stripe API version (the session's
      // own `discounts` field exists only from 2025-01-27); the webhook needs it to recognise an approved owner discount.
      return stripeGet(`checkout/sessions/${sessionId}?expand%5B%5D=total_details.breakdown`, key, 'checkout session');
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
    async freeTrialUsed(email, paymentReference) {
      const { data, error } = await supabaseAdmin.from('orders').select('stripe_payment_reference, photographer:photographers!inner(email)').like('package_name', `${freeTrial.name}%`).eq('photographer.email', email).limit(20);
      if (error) throw new Error(`free trial lookup failed: ${error.code}`);
      return data.some((row) => row.stripe_payment_reference !== paymentReference);
    },
    async onOrderSession(orderId, session, ref) {
      await recordTermsAcceptanceForOrder(orderId, session, ref);
    },
    async recordStorageExtension(extension) {
      const { data, error } = await untypedRpc(supabaseAdmin, 'record_storage_extension', {
        p_order_reference: extension.orderReference,
        p_email: extension.email,
        p_session_id: extension.sessionId,
        p_stripe_event_id: extension.stripeEventId,
        p_livemode: extension.livemode,
        p_months: extension.months,
        p_amount_pence: extension.amountPence,
        p_occurred_at: extension.occurredAt,
      });
      if (error) throw new Error(`storage extension could not be recorded: ${error.code ?? 'unknown'}`);
      if (data === 'recorded' || data === 'duplicate' || data === 'order_not_found' || data === 'email_mismatch') return data;
      throw new Error('storage extension: unexpected answer');
    },
    async onOrderCreated(orderId, orderType) {
      await sendOrderEmailsFor(orderId, ['confirmation', 'admin'], 'order_created');
      await ensurePhotographerAccount(orderId);
      if (invitationHeld(orderType)) {
        console.info('[upload-invitations]', JSON.stringify({ order: orderId, reason: 'order_created', outcome: 'photographer_orders_paused' }));
        await alertOwner(`photographer-paused-${orderId}`, 'A photographer paid while photographer orders are paused', 'The order was saved, but no upload link was sent. Contact the customer and either refund the payment or agree to wait. Do not issue an upload invitation until photographer orders are open again.', `/admin/orders/${orderId}`, 'Open the order');
        return;
      }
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
      if (exception.reason === 'free_trial_already_used') {
        await tellOwner(`payment-${exception.sessionId}`, 'A second free trial was refused', 'Someone who already had a free trial asked for another one. Nothing was paid and no upload link was sent. You can reply to them from the Stripe record if you wish.', '/admin/payment-exceptions', 'See the record');
        return;
      }
      await alertOwner(`payment-${exception.sessionId}`, 'A paid payment has not become an order', 'Stripe confirmed a payment that could not be turned into an order. It is listed under Payment Exceptions, where you can reprocess it.', '/admin/payment-exceptions', 'Review payment exceptions');
    },
  };
}

/** A refunded storage-extension payment: find its Checkout Session and mark the extension refunded. */
async function reverseStorageExtension(record: { stripeEventId: string; livemode: boolean; paymentReference: string; occurredAt: string }): Promise<'recorded' | 'duplicate' | null> {
  const key = stripeKey(record.livemode);
  if (!key || !/^pi_[A-Za-z0-9]+$/.test(record.paymentReference)) return null;
  const list = (await stripeGet(`checkout/sessions?payment_intent=${record.paymentReference}&limit=1`, key, 'checkout session')) as { data?: { id?: unknown }[] } | null;
  const sessionId = list?.data?.[0]?.id;
  if (typeof sessionId !== 'string') return null;
  const { data, error } = await untypedRpc(supabaseAdmin, 'record_storage_extension_outcome', { p_session_id: sessionId, p_stripe_event_id: record.stripeEventId, p_livemode: record.livemode, p_status: 'refunded', p_occurred_at: record.occurredAt });
  if (error) throw new Error(`storage extension refund could not be recorded: ${error.code ?? 'unknown'}`);
  return data === 'duplicate' ? 'duplicate' : data === 'extension_not_found' ? null : 'recorded';
}

/** Refunds and disputes of existing orders. */
function createOrderEventDeps(): OrderEventDeps {
  return {
    async retrieveStripeObject(kind, id, livemode) {
      const key = stripeKey(livemode);
      if (!key) {
        if (livemode) throw new Error('STRIPE_SECRET_KEY is not configured');
        return null;
      }
      const pattern = { disputes: /^(dp|du)_[A-Za-z0-9]+$/, refunds: /^(re|pyr)_[A-Za-z0-9]+$/, charges: /^(ch|py)_[A-Za-z0-9]+$/ }[kind];
      if (!pattern.test(id)) return null;
      return stripeGet(`${kind}/${id}`, key, kind.slice(0, -1));
    },
    async recordOrderEvent(record) {
      // One routine stores the event once (unique Stripe event id), marks the order changed for the engine feed and,
      // for a completed full refund of a paid order, sets its payment status to refunded.
      const { data, error } = await untypedRpc(supabaseAdmin, 'record_stripe_order_event', {
        p_stripe_event_id: record.stripeEventId,
        p_livemode: record.livemode,
        p_payment_reference: record.paymentReference,
        p_kind: record.kind,
        p_ref: record.ref,
        p_status: record.status,
        p_occurred_at: record.occurredAt,
        p_full_refund: record.fullRefund,
      });
      if (error) throw new Error(`order event could not be recorded: ${error.code ?? 'unknown'}`);
      if (data === 'order_not_found' && record.kind === 'refund' && record.status === 'succeeded') {
        // Not an order payment: it may be a storage extension. Any successful refund of one takes its months away.
        const reversed = await reverseStorageExtension(record);
        if (reversed) return reversed;
      }
      if (data === 'recorded' || data === 'duplicate' || data === 'order_not_found') {
        if (data === 'recorded' && record.kind === 'dispute') await alertOwner(`dispute-${record.ref}`, 'A payment has been disputed', 'Stripe reports a dispute on an order. The order is protected from storage clean-up until the dispute is resolved.', '/admin/orders', 'Open orders');
        if (data === 'recorded' && record.kind === 'refund' && record.status === 'succeeded') await alertOwner(`refund-${record.ref}`, 'A payment was refunded', record.fullRefund ? 'Stripe completed a full refund on an order. The order now shows as refunded.' : 'Stripe completed a part refund on an order.', '/admin/orders', 'Open orders');
        return data;
      }
      throw new Error('order event: unexpected answer');
    },
  };
}

/** Everything the webhook needs. Runs only after the route has the raw signed request. */
export function createWebhookDeps(): WebhookDeps {
  return {
    ...createProcessDeps(),
    ...createOrderEventDeps(),
    secrets: { live: process.env['STRIPE_WEBHOOK_SECRET'], test: process.env['STRIPE_WEBHOOK_SECRET_TEST'] },
    nowSeconds: Math.floor(Date.now() / 1000),
  };
}

export type ReprocessResult = { outcome: 'order_created' | 'duplicate' | 'ignored' | 'exception_recorded' | 'storage_extension_recorded' | 'recorded' | 'failed' | 'not_found' | 'already_resolved'; reason?: string };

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
