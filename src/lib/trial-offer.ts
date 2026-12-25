import { packages } from '@/lib/pricing-catalog';

/**
 * The thank-you offer for free trial customers: a percentage off their first order, emailed the day after their
 * edited photographs. The coupon and code are made in Stripe by the owner (engine tools/stripe_trial_discount.py), which
 * also limits the code to a customer's first payment. Change the figures here and there together.
 */
export const trialOffer = { percent: 15, code: 'FIRST15', couponId: 'orvell-trial-15', sendAfterHours: 24 };

/** The exact discount in pence on a package. Every package price divides evenly. */
export function trialDiscountPence(pricePence: number): number {
  return Math.round((pricePence * trialOffer.percent) / 100);
}

/** The offer prices, each with the package's own checkout and the code already filled in. */
export function trialOfferPackages() {
  return packages.map((item) => ({
    name: item.name,
    photographs: item.photographs,
    pricePence: item.pricePence,
    offerPence: item.pricePence - trialDiscountPence(item.pricePence),
    url: `${item.paymentUrl}?prefilled_promo_code=${trialOffer.code}`,
  }));
}

export interface TrialOfferFacts {
  isFreeTrial: boolean;
  /** Another delivery of the same order was already emailed, so the offer went out with that one. */
  deliveredBefore: boolean;
  /** The customer has already paid for an order, so this would not be their first. */
  hasPaidOrder: boolean;
}

export function shouldSendTrialOffer(facts: TrialOfferFacts): boolean {
  return facts.isFreeTrial && !facts.deliveredBefore && !facts.hasPaidOrder;
}
