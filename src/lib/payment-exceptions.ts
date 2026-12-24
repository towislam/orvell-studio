/** Plain-language wording for paid payments that could not become orders. Client-safe: labels only. */

export type ExceptionStatus = 'open' | 'resolved' | 'dismissed';

export const exceptionStatusLabels: Record<ExceptionStatus, string> = { open: 'Needs attention', resolved: 'Order created', dismissed: 'Handled by hand' };
export const exceptionStatusTone: Record<ExceptionStatus, string> = { open: 'alert', resolved: 'done', dismissed: 'wait' };

export function isExceptionStatus(value: unknown): value is ExceptionStatus {
  return value === 'open' || value === 'resolved' || value === 'dismissed';
}

const reasonLabels: Record<string, string> = {
  not_a_package_payment_link: 'Paid, but not through a package payment link',
  unexpected_currency: 'Paid in a currency other than pounds',
  payment_link_not_a_package: 'Paid through a payment link that is not one of the five packages',
  amount_does_not_match_package: 'The total paid does not match the package price',
  free_trial_already_used: 'Second free trial for the same email address (nothing was paid)',
  no_customer_email: 'Stripe has no customer email for this payment',
  order_creation_failed: 'The order could not be saved',
  checkout_session_not_found: 'Stripe no longer has this checkout session',
  checkout_session_unreadable: 'Stripe returned details that could not be read',
  checkout_session_mismatch: 'Stripe returned a different checkout session',
  not_paid: 'Stripe no longer reports this payment as paid',
};

export function exceptionReasonLabel(reason: string): string {
  return reasonLabels[reason] ?? 'Could not be processed';
}

/** What the administrator is told after pressing Reprocess. */
export function reprocessMessage(outcome: string): { ok: boolean; text: string } {
  if (outcome === 'order_created') return { ok: true, text: 'Order created from this payment.' };
  if (outcome === 'storage_extension_recorded') return { ok: true, text: 'Storage extension recorded for the customer’s order.' };
  if (outcome === 'duplicate' || outcome === 'already_resolved') return { ok: true, text: 'This payment already has an order. No second order was created.' };
  if (outcome === 'failed') return { ok: false, text: 'Stripe or the database could not be reached. Please try again shortly.' };
  if (outcome === 'not_found') return { ok: false, text: 'This record no longer exists.' };
  return { ok: false, text: 'Stripe still reports the same problem, so no order was created.' };
}
