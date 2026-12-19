import { formatPence } from '@/lib/order-workflow';
import { PUBLIC_SITE_ORIGIN } from '@/lib/site-url';

/**
 * Rules for the order emails, free of database and email code so they can be tested.
 * An email problem never throws from here: the order already exists and must not be affected.
 */
export type OrderEmailKind = 'confirmation' | 'admin' | 'upload';
export const orderEmailKinds: OrderEmailKind[] = ['confirmation', 'admin', 'upload'];
const templateNames: Record<OrderEmailKind, string> = { confirmation: 'order-confirmation', admin: 'new-order-admin', upload: 'upload-instructions' };

export type OrderForEmail = {
  id: string;
  orderReference: string;
  packageName: string;
  photographCount: number;
  amountPence: number;
  currency: string;
  stylePreferences: string;
  /** Where the customer uploads their photographs, or null while no upload link exists for this order. */
  uploadLink: string | null;
  /** True only for an order marked paid that carries a Stripe payment reference. */
  paidThroughStripe: boolean;
  customer: { name: string; businessName: string; email: string; phone: string | null };
  sentAt: Record<OrderEmailKind, string | null>;
};

export type OrderEmailOutcome = 'sent' | 'already_sent' | 'switched_off' | 'suppressed' | 'not_eligible' | 'no_upload_link' | 'order_not_found' | 'failed';
export type OrderEmailResult = { outcome: OrderEmailOutcome; reason?: string };

export type OrderEmailDeps = {
  loadOrder: (orderId: string) => Promise<OrderForEmail | null>;
  /** The administrator's own switch for new-order notifications. It never affects customer confirmations. */
  adminNotificationsEnabled: () => Promise<boolean>;
  /** Sends one email. 'suppressed' means the address can no longer be emailed; throws when the send fails. */
  send: (kind: OrderEmailKind, order: OrderForEmail) => Promise<'sent' | 'suppressed'>;
  markSent: (kind: OrderEmailKind, orderId: string) => Promise<void>;
};

/** One key per order and email, so the email service discards a repeat of the same email. Holds no customer details. */
export function orderEmailKey(kind: OrderEmailKind, orderId: string): string {
  return `${templateNames[kind]}-${orderId}`;
}

export function confirmationEmailData(order: OrderForEmail) {
  // Checkout falls back to the email address when no name was given; that is not a greeting.
  const name = order.customer.name && order.customer.name !== order.customer.email ? order.customer.name : undefined;
  return {
    ...(name ? { name } : {}),
    orderReference: order.orderReference,
    packageName: order.packageName,
    photographs: order.photographCount.toLocaleString('en-GB'),
    amountPaid: formatPence(order.amountPence, order.currency),
  };
}

export function uploadEmailData(order: OrderForEmail) {
  const name = order.customer.name && order.customer.name !== order.customer.email ? order.customer.name : undefined;
  return {
    ...(name ? { name } : {}),
    orderReference: order.orderReference,
    packageName: order.packageName,
    photographs: order.photographCount.toLocaleString('en-GB'),
    uploadUrl: order.uploadLink ?? '',
  };
}

export function adminEmailData(order: OrderForEmail) {
  return {
    orderReference: order.orderReference,
    orderUrl: `${PUBLIC_SITE_ORIGIN}/admin/orders/${order.id}`,
    packageName: order.packageName,
    photographs: order.photographCount.toLocaleString('en-GB'),
    amountPaid: formatPence(order.amountPence, order.currency),
    customerName: order.customer.name,
    businessName: order.customer.businessName,
    customerEmail: order.customer.email,
    ...(order.customer.phone ? { customerPhone: order.customer.phone } : {}),
    ...(order.stylePreferences.trim() ? { stylePreferences: order.stylePreferences.trim() } : {}),
  };
}

function failureReason(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[a-z0-9_]{1,60}$/.test(code) ? code : 'send_failed';
}

/**
 * Sends whichever of the requested emails has not gone out yet. Used when an order is created and when an
 * administrator presses "Send again", so both follow the same rules. Never throws.
 */
export async function sendOrderEmails(orderId: string, kinds: OrderEmailKind[], deps: OrderEmailDeps): Promise<Partial<Record<OrderEmailKind, OrderEmailResult>>> {
  const results: Partial<Record<OrderEmailKind, OrderEmailResult>> = {};
  let order: OrderForEmail | null;
  try {
    order = await deps.loadOrder(orderId);
  } catch {
    for (const kind of kinds) results[kind] = { outcome: 'failed', reason: 'order_lookup_failed' };
    return results;
  }
  for (const kind of kinds) {
    if (!order) results[kind] = { outcome: 'order_not_found' };
    else results[kind] = await sendOne(kind, order, deps);
  }
  return results;
}

async function sendOne(kind: OrderEmailKind, order: OrderForEmail, deps: OrderEmailDeps): Promise<OrderEmailResult> {
  if (!order.paidThroughStripe) return { outcome: 'not_eligible' };
  if (order.sentAt[kind]) return { outcome: 'already_sent' };
  // Upload instructions without a working link would mislead the customer, so nothing is sent.
  if (kind === 'upload' && !order.uploadLink) return { outcome: 'no_upload_link' };
  try {
    if (kind === 'admin' && !(await deps.adminNotificationsEnabled())) return { outcome: 'switched_off' };
    if ((await deps.send(kind, order)) === 'suppressed') return { outcome: 'suppressed' };
  } catch (error) {
    return { outcome: 'failed', reason: failureReason(error) };
  }
  try {
    await deps.markSent(kind, order.id);
  } catch {
    // The email left. A later "Send again" reuses the same key, so the email service discards the repeat.
    return { outcome: 'sent', reason: 'not_recorded' };
  }
  return { outcome: 'sent' };
}
