import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { startRun } from '@lovable.dev/workflows-sdk';
import { deliveryEmailAlertText } from '@/lib/delivery-email';
import { sendDeliveryEmailAttempt } from '@/lib/delivery-email.server';
import { alertOwner } from '@/lib/notifications.server';
import { deliveryEmail } from '@/lib/workflows/delivery-email';

/**
 * The engine has handed over the download link for a delivery MASV has sent. The customer's one delivery
 * email is sent by a background run that retries by itself; one run per delivery, however often this is called.
 * Never throws: the handoff has already been stored and acknowledged.
 */
export async function notifyDeliveryReady(deliveryId: string): Promise<void> {
  try {
    await startRun(deliveryEmail, { deliveryId }, { idempotencyKey: `delivery-email:${deliveryId}` });
    console.info('[delivery-email]', JSON.stringify({ delivery: deliveryId, outcome: 'queued' }));
    return;
  } catch (error) {
    console.error('[delivery-email]', JSON.stringify({ delivery: deliveryId, outcome: 'not_queued', reason: error instanceof Error ? error.name : 'unknown' }));
  }
  // The retries could not be set up: send once directly, as before, and tell the owner if that fails too.
  try {
    await sendDeliveryEmailAttempt(deliveryId);
  } catch {
    const text = deliveryEmailAlertText('not_queued', 1);
    let orderId: string | null = null;
    try {
      orderId = (await supabaseAdmin.from('order_deliveries').select('order_id').eq('id', deliveryId).maybeSingle()).data?.order_id ?? null;
    } catch { /* the alert still goes out, pointing at the order list */ }
    await alertOwner(`delivery-email-not-queued-${deliveryId}`, text.title, text.detail, orderId ? `/admin/orders/${orderId}` : '/admin/orders', 'Open the order');
  }
}
