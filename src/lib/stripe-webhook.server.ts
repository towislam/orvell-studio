import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { WebhookDeps } from '@/lib/stripe-webhook';

const UNIQUE_VIOLATION = '23505';

async function findPhotographerId(email: string): Promise<string | null> {
  const pattern = email.replace(/[\\%_]/g, '\\$&');
  const { data, error } = await supabaseAdmin.from('photographers').select('id').ilike('email', pattern).maybeSingle();
  if (error) throw new Error(`photographer lookup failed: ${error.code}`);
  return data?.id ?? null;
}

/** Real database and Stripe access for the webhook. Runs only after the route has the raw signed request. */
export function createWebhookDeps(): WebhookDeps {
  return {
    secrets: { live: process.env['STRIPE_WEBHOOK_SECRET'], test: process.env['STRIPE_WEBHOOK_SECRET_TEST'] },
    nowSeconds: Math.floor(Date.now() / 1000),
    async retrieveCheckoutSession(sessionId, livemode) {
      // A session belongs to one mode, so it is asked for with that mode's key; the live key never sees test sessions.
      const key = process.env[livemode ? 'STRIPE_SECRET_KEY' : 'STRIPE_SECRET_KEY_TEST'];
      if (!key) {
        if (livemode) throw new Error('STRIPE_SECRET_KEY is not configured');
        console.warn('[stripe-webhook] test payment ignored: STRIPE_SECRET_KEY_TEST is not configured');
        return null;
      }
      if (!/^cs_(live|test)_[A-Za-z0-9]+$/.test(sessionId)) return null;
      const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${sessionId}`, { headers: { Authorization: `Bearer ${key}` } });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Stripe checkout session lookup failed: ${response.status}`);
      return (await response.json()) as unknown;
    },
    async livePaymentLinkUrl(paymentLinkId) {
      const key = process.env['STRIPE_SECRET_KEY'];
      if (!key) throw new Error('STRIPE_SECRET_KEY is not configured');
      if (!/^plink_[A-Za-z0-9]+$/.test(paymentLinkId)) return null;
      const response = await fetch(`https://api.stripe.com/v1/payment_links/${paymentLinkId}`, { headers: { Authorization: `Bearer ${key}` } });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Stripe payment link lookup failed: ${response.status}`);
      const link = (await response.json()) as { url?: unknown; livemode?: unknown };
      return link.livemode === true && typeof link.url === 'string' ? link.url : null;
    },
    async orderExists(paymentReference) {
      const { data, error } = await supabaseAdmin.from('orders').select('id').eq('stripe_payment_reference', paymentReference).maybeSingle();
      if (error) throw new Error(`order lookup failed: ${error.code}`);
      return data !== null;
    },
    async findOrCreatePhotographer(customer) {
      const existing = await findPhotographerId(customer.email);
      if (existing) return existing;
      const { data, error } = await supabaseAdmin.from('photographers').insert(customer).select('id').single();
      if (!error) return data.id;
      // Two deliveries at once: the other one created the record first.
      const raced = error.code === UNIQUE_VIOLATION ? await findPhotographerId(customer.email) : null;
      if (!raced) throw new Error(`photographer could not be created: ${error.code}`);
      return raced;
    },
    async createOrder(order) {
      const { data, error } = await supabaseAdmin.from('orders').insert(order).select('id').single();
      if (!error) return { id: data.id };
      // The unique payment reference is what finally prevents a second order for the same payment.
      if (error.code === UNIQUE_VIOLATION) return null;
      throw new Error(`order could not be created: ${error.code}`);
    },
    async addInternalNote(orderId, note) {
      const { error } = await supabaseAdmin.from('order_internal_notes').insert({ order_id: orderId, note });
      if (error) throw new Error(`note could not be saved: ${error.code}`);
    },
  };
}
