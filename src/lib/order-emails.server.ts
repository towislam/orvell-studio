import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { sendTemplateEmail } from '@/lib/email-templates/send-email';
import { CONTACT } from '@/lib/email-templates/shared';
import { uploadLinkFor } from '@/lib/upload-portal';
import { adminEmailData, confirmationEmailData, orderEmailKey, uploadEmailData, sendOrderEmails, type OrderEmailDeps, type OrderEmailKind, type OrderEmailResult } from '@/lib/order-emails';

const sentColumn = { confirmation: 'confirmation_email_sent_at', admin: 'admin_email_sent_at', upload: 'upload_email_sent_at' } as const;

function createOrderEmailDeps(): OrderEmailDeps {
  return {
    async loadOrder(orderId) {
      const { data, error } = await supabaseAdmin
        .from('orders')
        .select('id, order_reference, package_name, photograph_count, amount_pence, currency, style_preferences, payment_status, stripe_payment_reference, confirmation_email_sent_at, admin_email_sent_at, upload_email_sent_at, masv_upload_link, photographer:photographers(name, business_name, email, phone)')
        .eq('id', orderId)
        .maybeSingle();
      if (error) throw new Error(`order lookup failed: ${error.code}`);
      if (!data || !data.photographer) return null;
      // The portal address is optional: when it cannot be read, only the order's own link counts.
      const { data: settings } = await supabaseAdmin.from('admin_settings').select('masv_upload_portal_url').maybeSingle();
      return {
        id: data.id,
        orderReference: data.order_reference,
        packageName: data.package_name,
        photographCount: data.photograph_count,
        amountPence: data.amount_pence,
        currency: data.currency,
        stylePreferences: data.style_preferences,
        uploadLink: uploadLinkFor(data.masv_upload_link, settings?.masv_upload_portal_url ?? null),
        paidThroughStripe: data.payment_status === 'paid' && Boolean(data.stripe_payment_reference),
        customer: { name: data.photographer.name, businessName: data.photographer.business_name, email: data.photographer.email, phone: data.photographer.phone },
        sentAt: { confirmation: data.confirmation_email_sent_at, admin: data.admin_email_sent_at, upload: data.upload_email_sent_at },
      };
    },
    async adminNotificationsEnabled() {
      const { data, error } = await supabaseAdmin.from('admin_settings').select('new_order_emails_enabled').maybeSingle();
      if (error) throw new Error(`settings lookup failed: ${error.code}`);
      return data?.new_order_emails_enabled ?? true;
    },
    async send(kind, order) {
      const result =
        kind === 'confirmation'
          ? // A receipt the customer needs for their records: sent without the unsubscribe footer.
            await sendTemplateEmail('order-confirmation', order.customer.email, { templateData: confirmationEmailData(order), idempotencyKey: orderEmailKey(kind, order.id), replyTo: CONTACT, essential: true })
          : kind === 'upload'
            ? // The customer cannot complete their order without these instructions: sent without the unsubscribe footer.
              await sendTemplateEmail('upload-instructions', order.customer.email, { templateData: uploadEmailData(order), idempotencyKey: orderEmailKey(kind, order.id), replyTo: CONTACT, essential: true })
            : await sendTemplateEmail('new-order-admin', CONTACT, { templateData: adminEmailData(order), idempotencyKey: orderEmailKey(kind, order.id), replyTo: CONTACT });
      if (result.sent) return 'sent';
      if (result.reason === 'recipient_suppressed') return 'suppressed';
      throw new Error('unexpected send result');
    },
    async markSent(kind, orderId) {
      const now = new Date().toISOString();
      const { error } = await supabaseAdmin.from('orders').update(kind === 'confirmation' ? { confirmation_email_sent_at: now } : kind === 'upload' ? { upload_email_sent_at: now } : { admin_email_sent_at: now }).eq('id', orderId).is(sentColumn[kind], null);
      if (error) throw new Error(`email status could not be saved: ${error.code}`);
    },
  };
}

/** Sends the order emails that have not gone out yet and logs one line: order id and outcomes only, never customer details. */
export async function sendOrderEmailsFor(orderId: string, kinds: OrderEmailKind[], source: 'order_created' | 'admin_resend'): Promise<Partial<Record<OrderEmailKind, OrderEmailResult>>> {
  const results = await sendOrderEmails(orderId, kinds, createOrderEmailDeps());
  const failed = Object.values(results).some((result) => result.outcome === 'failed');
  (failed ? console.error : console.info)('[order-emails]', JSON.stringify({ source, order: orderId, ...results }));
  return results;
}
