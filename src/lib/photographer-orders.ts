import type { OrderType } from '@/lib/terms-acceptance';

/**
 * Whether new orders from professional photographers (B2B) are open. Owner decision, 22 December 2026: paused until
 * the legal-readiness Gate A is met. Direct customers' orders are not affected.
 *
 * Payment itself is paused in Stripe, by removing the "photographer" choice from the five Payment Links. This is the
 * second lock: if a photographer payment still arrives (a checkout opened before the change), the order is saved and
 * confirmed but no upload invitation is sent, and the owner is alerted.
 * To reopen: set this to true AND put the "photographer" choice back on the five links.
 */
export const photographerOrdersOpen: boolean = false;

/** While photographer orders are paused, only an order that says it is a direct customer's is invited automatically. */
export function invitationHeld(orderType: OrderType | null, open: boolean = photographerOrdersOpen): boolean {
  return !open && orderType !== 'direct';
}
