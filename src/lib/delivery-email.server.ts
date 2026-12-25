import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { sendTemplateEmail } from '@/lib/email-templates/send-email';
import { CONTACT } from '@/lib/email-templates/shared';
import { downloadAccessToken, hashAccessToken, isMasvDownloadUrl, openDownloadUrl } from '@/lib/download-link';
import { PUBLIC_SITE_ORIGIN } from '@/lib/site-url';
import { untypedFrom } from '@/lib/untyped-rpc.server';
import { downloadLinkExpiry } from '@/lib/download-expiry.server';
import { alertOwner, eraseDownloadLink, notifyDeliverySent } from '@/lib/notifications.server';
import { scheduleTrialOffer } from '@/lib/trial-offer.server';
import { DeliveryEmailFailure, attemptDeliveryEmail, deliveryEmailAlertText, giveUpDeliveryEmail, type DeliveryEmailDeps, type DeliveryEmailOutcome } from '@/lib/delivery-email';

// Database and email access for the delivery email. This is the only place the stored download link is ever
// opened. Logs carry the delivery, the attempt number and a short outcome code: never the address.

function createDeps(): DeliveryEmailDeps {
  return {
    async load(deliveryId) {
      const { data, error } = await supabaseAdmin.from('order_deliveries').select('id, order_id, status, download_email_sent_at, download_email_attempts').eq('id', deliveryId).maybeSingle();
      if (error) throw new DeliveryEmailFailure('lookup_failed');
      return data ? { id: data.id, orderId: data.order_id, status: data.status, emailSentAt: data.download_email_sent_at, attempts: data.download_email_attempts } : null;
    },
    async openLink(deliveryId) {
      const secret = process.env['DELIVERY_SIGNING_PRIVATE_KEY'];
      const { data, error } = await supabaseAdmin.from('delivery_download_links').select('url_ciphertext').eq('delivery_id', deliveryId).maybeSingle();
      if (error) throw new DeliveryEmailFailure('lookup_failed');
      if (!secret || !data?.url_ciphertext) return null;
      try {
        const url = await openDownloadUrl(secret, deliveryId, data.url_ciphertext);
        return isMasvDownloadUrl(url) ? url : null;
      } catch {
        return null;
      }
    },
    async send(deliveryId, downloadUrl) {
      const { data, error } = await supabaseAdmin.from('order_deliveries').select('photo_count, order_id, dispatched_at, order:orders!inner(order_reference, photographer:photographers!inner(name, email))').eq('id', deliveryId).maybeSingle();
      if (error || !data) throw new DeliveryEmailFailure('lookup_failed');
      const customer = data.order.photographer;
      // The link's last day, from the database (retention period plus paid extensions). Unknown: the line is left out.
      const expiry = await downloadLinkExpiry(data.order_id, data.dispatched_at).catch(() => null);
      const availableUntil = expiry ? new Date(expiry).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' }) : undefined;
      const result = await sendTemplateEmail('delivery-sent', customer.email, {
        templateData: { ...(customer.name && customer.name !== customer.email ? { name: customer.name } : {}), orderReference: data.order.order_reference, photographs: data.photo_count.toLocaleString('en-GB'), downloadUrl, ...(availableUntil ? { availableUntil } : {}) },
        // One key per delivery, the same on every attempt, so an email that already went out is never sent twice.
        idempotencyKey: `delivery-sent-${deliveryId}`,
        replyTo: CONTACT,
        essential: true,
      });
      if (result.sent) return 'sent';
      if (result.reason === 'recipient_suppressed') return 'suppressed';
      throw new DeliveryEmailFailure('send_failed');
    },
    async recordAttempt(deliveryId, attempts, failure) {
      await supabaseAdmin.from('order_deliveries').update({ download_email_attempts: attempts, download_email_last_attempt_at: new Date().toISOString(), download_email_last_error: failure }).eq('id', deliveryId).is('download_email_sent_at', null);
    },
    async markSent(deliveryId, attempts) {
      const now = new Date().toISOString();
      const { error } = await supabaseAdmin.from('order_deliveries').update({ download_email_sent_at: now, download_email_attempts: attempts, download_email_last_attempt_at: now, download_email_last_error: null, download_email_failed_at: null }).eq('id', deliveryId).is('download_email_sent_at', null);
      if (error) throw new DeliveryEmailFailure('status_not_saved');
    },
    eraseLink: eraseDownloadLink,
    async trackedLink(deliveryId) {
      // The same address on every attempt (derived, not random), stored only as a hash for the page to look up.
      const secret = process.env['DELIVERY_SIGNING_PRIVATE_KEY'];
      if (!secret) return null;
      const token = await downloadAccessToken(secret, deliveryId);
      const { error } = await untypedFrom(supabaseAdmin, 'delivery_download_links').update({ access_token_hash: await hashAccessToken(token) }).eq('delivery_id', deliveryId);
      if (error) throw new DeliveryEmailFailure('tracked_link_not_saved');
      return `${PUBLIC_SITE_ORIGIN}/d/${token}`;
    },
    alert(kind, state, attempts) {
      const text = deliveryEmailAlertText(kind, attempts);
      return alertOwner(`delivery-email-${kind}-${state.id}`, text.title, text.detail, `/admin/orders/${state.orderId}`, 'Open the order');
    },
    async markGaveUp(deliveryId) {
      const { error } = await supabaseAdmin.from('order_deliveries').update({ download_email_failed_at: new Date().toISOString() }).eq('id', deliveryId).is('download_email_sent_at', null);
      if (error) throw new DeliveryEmailFailure('status_not_saved');
    },
  };
}

/** One attempt. Throws a DeliveryEmailFailure, whose message is a short code, when it should be tried again. */
export async function sendDeliveryEmailAttempt(deliveryId: string): Promise<DeliveryEmailOutcome> {
  try {
    const outcome = await attemptDeliveryEmail(deliveryId, createDeps());
    console.info('[delivery-email]', JSON.stringify({ delivery: deliveryId, outcome }));
    if (outcome === 'sent') {
      await scheduleTrialOffer(deliveryId);
      await notifyDeliverySent(deliveryId);
    }
    return outcome;
  } catch (error) {
    console.error('[delivery-email]', JSON.stringify({ delivery: deliveryId, outcome: 'failed', reason: error instanceof DeliveryEmailFailure ? error.code : 'send_failed' }));
    throw error;
  }
}

/** Every attempt failed. */
export async function recordDeliveryEmailGaveUp(deliveryId: string): Promise<'gave_up' | 'not_needed'> {
  const outcome = await giveUpDeliveryEmail(deliveryId, createDeps());
  console.error('[delivery-email]', JSON.stringify({ delivery: deliveryId, outcome }));
  return outcome;
}
