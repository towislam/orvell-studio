import { z } from 'zod';
import { packages } from '@/lib/pricing-catalog';

/**
 * Owner test orders: a real order record, created by an administrator, that runs the same customer journey
 * (confirmation email, photographer account, upload invitation, production engine, delivery) without a
 * payment. Pure rules, no database or network code, so they can be tested.
 *
 * A test order is never a payment and never claims to be one:
 * - its payment status is `waived_test` (never `paid`) and it has no Stripe reference;
 * - its amount is 0 and it is excluded from revenue, because revenue counts `paid` only;
 * - only the service-role routine `create_owner_test_order` can write `waived_test`, and only an administrator
 *   can reach it, through createOwnerTestOrder. The Stripe webhook never creates or accepts it.
 */
export const TEST_ORDER_PAYMENT_STATUS = 'waived_test';
export const TEST_ORDER_LABEL = 'Owner test order (no payment)';

const email = z.string().trim().toLowerCase().max(255).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'A valid email address is required');
const text = (max: number) => z.string().trim().min(1).max(max);

export const testOrderInputSchema = z.object({
  packageName: z.string().refine((name) => packages.some((item) => item.name === name), 'Unknown package'),
  email,
  name: text(120),
  businessName: text(160),
  /** Why this test order exists; stored as an internal note, never shown to the customer. */
  purpose: text(300),
});
export type TestOrderInput = z.infer<typeof testOrderInputSchema>;

export type TestOrderRecord = {
  packageName: string;
  photographCount: number;
  amountPence: 0;
  email: string;
  name: string;
  businessName: string;
  note: string;
};

/** What the database routine is asked to save. The package and photograph count come from the catalogue only. */
export function planTestOrder(input: TestOrderInput, adminId: string, now: Date): TestOrderRecord {
  const parsed = testOrderInputSchema.parse(input);
  const item = packages.find((entry) => entry.name === parsed.packageName);
  if (!item) throw new Error('unknown_package');
  return {
    // The production package name, unchanged: the engine refuses "(TEST)" packages in production.
    packageName: item.name,
    photographCount: item.photographs,
    amountPence: 0,
    email: parsed.email,
    name: parsed.name,
    businessName: parsed.businessName,
    note: `${TEST_ORDER_LABEL}. Created by administrator ${adminId} at ${now.toISOString()}. No payment was taken or recorded. Purpose: ${parsed.purpose}`,
  };
}

/** An order the production workflow may act on: paid through Stripe, or an owner test order. */
export function isProductionOrder(order: { payment_status: string; stripe_payment_reference: string | null }): boolean {
  if (order.payment_status === 'paid') return Boolean(order.stripe_payment_reference);
  return isTestOrder(order);
}

/** Owner test orders have their own payment status and never a Stripe reference. */
export function isTestOrder(order: { payment_status: string; stripe_payment_reference: string | null }): boolean {
  return order.payment_status === TEST_ORDER_PAYMENT_STATUS && !order.stripe_payment_reference;
}
