import type { OrderType } from '@/lib/terms-acceptance';

/**
 * Whether new orders from professional photographers (B2B) are open. Owner decision, 22 December 2026: paused until
 * the legal-readiness Gate A is met. Direct customers' orders are not affected.
 *
 * Payment itself is direct-only in Stripe: the five Payment Links no longer ask for an order type, and the accepted
 * Terms say the order is not made as a professional photographer or business. This is the second lock: if a
 * photographer payment still arrives (a checkout opened before the change), the order is saved and confirmed but no
 * upload invitation is sent, and the owner is alerted.
 * To reopen: put the Order type question with both choices back on the five links FIRST, then set this to true.
 * The Terms (Introduction, Who can order) must change too.
 */
export const photographerOrdersOpen: boolean = false;

/** While photographer orders are paused, only an order that says it is a direct customer's is invited automatically. */
export function invitationHeld(orderType: OrderType | null, open: boolean = photographerOrdersOpen): boolean {
  return !open && orderType !== 'direct';
}
