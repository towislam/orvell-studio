import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { sendTemplateEmail } from '@/lib/email-templates/send-email';
import { CONTACT } from '@/lib/email-templates/shared';
import { PUBLIC_SITE_ORIGIN } from '@/lib/site-url';

// Emails that follow an automated step. None of these ever throws: the step they report has already
// happened and must not be undone by an email problem. Logs carry references and outcomes only.

type Outcome = 'sent' | 'suppressed' | 'failed';

async function notify(template: string, to: string, key: string, data: Record<string, string>, essential = false): Promise<Outcome> {
  let outcome: Outcome;
  try {
    const result = await sendTemplateEmail(template, to, { templateData: data, idempotencyKey: key, replyTo: CONTACT, ...(essential ? { essential: true } : {}) });
    outcome = result.sent ? 'sent' : 'suppressed';
  } catch {
    outcome = 'failed';
  }
  (outcome === 'failed' ? console.error : console.info)('[notifications]', JSON.stringify({ template, key, outcome }));
  return outcome;
}

/** Tells the owner that something automatic did not complete. One email per key. */
export function alertOwner(key: string, title: string, detail: string, path: string, actionLabel: string): Promise<Outcome> {
  return notify('automation-alert', CONTACT, `alert-${key}`, { title, detail, actionUrl: `${PUBLIC_SITE_ORIGIN}${path}`, actionLabel });
}

const greeting = (name: string, email: string) => (name && name !== email ? { name } : {});

/** Production finished: the owner is told a version is waiting for their quality check. */
export async function notifyDeliveryStaged(deliveryId: string): Promise<void> {
  try {
    const { data } = await supabaseAdmin.from('order_deliveries').select('id, delivery_version, photo_count, order:orders!inner(id, order_reference, photographer:photographers!inner(business_name))').eq('id', deliveryId).maybeSingle();
    if (!data) return;
    await notify('delivery-ready-admin', CONTACT, `delivery-ready-${data.id}`, {
      orderReference: data.order.order_reference,
      orderUrl: `${PUBLIC_SITE_ORIGIN}/admin/orders/${data.order.id}`,
      deliveryVersion: data.delivery_version,
      photographs: data.photo_count.toLocaleString('en-GB'),
      businessName: data.order.photographer.business_name,
    });
  } catch {
    console.error('[notifications]', JSON.stringify({ template: 'delivery-ready-admin', delivery: deliveryId, outcome: 'lookup_failed' }));
  }
}

/** MASV has sent the approved version: the photographer is told to expect the download link. */
export async function notifyDeliverySent(orderId: string): Promise<void> {
  try {
    const { data } = await supabaseAdmin.from('order_deliveries').select('id, photo_count, order:orders!inner(order_reference, photographer:photographers!inner(name, email))').eq('order_id', orderId).eq('status', 'dispatched').order('dispatched_at', { ascending: false }).limit(1).maybeSingle();
    if (!data) return;
    const customer = data.order.photographer;
    await notify('delivery-sent', customer.email, `delivery-sent-${data.id}`, { ...greeting(customer.name, customer.email), orderReference: data.order.order_reference, photographs: data.photo_count.toLocaleString('en-GB') }, true);
  } catch {
    console.error('[notifications]', JSON.stringify({ template: 'delivery-sent', order: orderId, outcome: 'lookup_failed' }));
  }
}

/** MASV confirmed the customer's upload: they are told their photographs have arrived. One email per invitation. */
export async function notifyFilesReceived(orderId: string, invitationId: string): Promise<void> {
  try {
    const { data } = await supabaseAdmin.from('orders').select('order_reference, project_name, photographer:photographers!inner(name, email)').eq('id', orderId).maybeSingle();
    if (!data) return;
    const customer = data.photographer;
    await notify('files-received', customer.email, `files-received-${invitationId}`, { ...greeting(customer.name, customer.email), orderReference: data.order_reference, ...(data.project_name ? { projectName: data.project_name } : {}) });
  } catch {
    console.error('[notifications]', JSON.stringify({ template: 'files-received', order: orderId, outcome: 'lookup_failed' }));
  }
}

/**
 * After a paid order: makes sure the photographer has a sign-in account for the checkout email and that
 * their record is connected to it. The account has no password until they set one from an emailed link.
 */
export async function ensurePhotographerAccount(orderId: string): Promise<void> {
  try {
    const { data: order } = await supabaseAdmin.from('orders').select('photographer:photographers!inner(id, user_id, name, email)').eq('id', orderId).maybeSingle();
    const photographer = order?.photographer;
    if (!photographer || photographer.user_id) return;
    const { data: created } = await supabaseAdmin.auth.admin.createUser({ email: photographer.email, email_confirm: true });
    const { data: linked, error } = await supabaseAdmin.rpc('link_photographer_account', { p_photographer_id: photographer.id });
    if (error) throw new Error(error.code);
    console.info('[photographer-account]', JSON.stringify({ photographer: photographer.id, created: Boolean(created?.user), linked: Boolean(linked) }));
    if (created?.user && linked) await notify('account-ready', photographer.email, `account-ready-${photographer.id}`, { ...greeting(photographer.name, photographer.email), email: photographer.email }, true);
  } catch {
    console.error('[photographer-account]', JSON.stringify({ order: orderId, outcome: 'failed' }));
    await alertOwner(`account-${orderId}`, 'A photographer account could not be created', 'The order itself was saved and the confirmation emails are unaffected, but the photographer cannot sign in to follow it yet.', `/admin/orders/${orderId}`, 'Open the order');
  }
}
