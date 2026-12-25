import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { sendTemplateEmail } from '@/lib/email-templates/send-email';
import { CONTACT } from '@/lib/email-templates/shared';
import { alertOwner } from '@/lib/notifications.server';
import { isFreeTrial } from '@/lib/pricing-catalog';
import { shouldSendTrialOffer, trialOffer } from '@/lib/trial-offer';

/**
 * Books the offer email after a free trial's delivery email has gone out. Never throws: the photographs are what
 * matters, and the offer must not make their email look failed. It is not marked essential, so it carries the
 * unsubscribe footer and is not sent to anyone who has unsubscribed.
 */
export async function scheduleTrialOffer(deliveryId: string): Promise<void> {
  let outcome = 'not_needed';
  let orderId: string | null = null;
  try {
    const { data, error } = await supabaseAdmin.from('order_deliveries').select('order_id, order:orders!inner(package_name, photographer:photographers!inner(id, name, email))').eq('id', deliveryId).maybeSingle();
    if (error || !data) throw new Error('lookup_failed');
    orderId = data.order_id;
    if (!isFreeTrial(data.order.package_name)) return;
    const customer = data.order.photographer;
    const [earlier, paid] = await Promise.all([
      supabaseAdmin.from('order_deliveries').select('id').eq('order_id', data.order_id).neq('id', deliveryId).not('download_email_sent_at', 'is', null).limit(1),
      supabaseAdmin.from('orders').select('id').eq('photographer_id', customer.id).gt('amount_pence', 0).limit(1),
    ]);
    if (earlier.error || paid.error) throw new Error('lookup_failed');
    if (shouldSendTrialOffer({ isFreeTrial: true, deliveredBefore: earlier.data.length > 0, hasPaidOrder: paid.data.length > 0 })) {
      const result = await sendTemplateEmail('trial-offer', customer.email, {
        templateData: customer.name && customer.name !== customer.email ? { name: customer.name } : {},
        idempotencyKey: `trial-offer-${data.order_id}`,
        replyTo: CONTACT,
        sendAt: new Date(Date.now() + trialOffer.sendAfterHours * 3_600_000),
      });
      outcome = result.sent ? 'sent' : result.reason;
    }
    console.info('[trial-offer]', JSON.stringify({ delivery: deliveryId, outcome }));
  } catch (error) {
    console.error('[trial-offer]', JSON.stringify({ delivery: deliveryId, outcome: 'failed', reason: error instanceof Error ? error.name : 'unknown' }));
    try {
      await alertOwner(`trial-offer-${deliveryId}`, 'A discount email was not sent', `A free trial customer’s photographs were delivered, but the ${trialOffer.percent}% first-order email could not be booked. You can send them the code ${trialOffer.code} yourself.`, orderId ? `/admin/orders/${orderId}` : '/admin/orders', 'Open the order');
    } catch { /* the delivery itself is complete */ }
  }
}
