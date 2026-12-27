export const pricePerPhotographPence = 30;
export const packages = [
  { name: 'ESSENTIAL', photographs: 300, paymentUrl: 'https://buy.stripe.com/fZu9ASbm07jDeLycGt1Fe06' },
  { name: 'CLASSIC', photographs: 500, paymentUrl: 'https://buy.stripe.com/8x2cN4cq4cDX0UI7m91Fe07' },
  { name: 'SIGNATURE', photographs: 800, paymentUrl: 'https://buy.stripe.com/9B6eVcahWgUd7j69uh1Fe08' },
  { name: 'PREMIUM', photographs: 1000, paymentUrl: 'https://buy.stripe.com/8x228q3TycDX7j68qd1Fe09' },
  { name: 'ULTIMATE', photographs: 1500, paymentUrl: 'https://buy.stripe.com/8x28wO3Ty33n8nafSF1Fe0a' },
].map(item => ({ ...item, pricePence: item.photographs * pricePerPhotographPence, recommended: item.name === 'SIGNATURE' }));

/**
 * The £0.40 links used until December 2026. No page shows them. A checkout already open when the price changed can
 * still be paid at the old price, and that payment must become an order; the owner closes these links in Stripe
 * straight after the change (engine tools/stripe_new_price.py finish).
 */
export const previousPackages = [
  { name: 'ESSENTIAL', photographs: 300, pricePence: 12000, paymentUrl: 'https://buy.stripe.com/14A9AS4XCcDX7j649X1Fe00' },
  { name: 'CLASSIC', photographs: 500, pricePence: 20000, paymentUrl: 'https://buy.stripe.com/8x28wO75K9rL7j60XL1Fe01' },
  { name: 'SIGNATURE', photographs: 800, pricePence: 32000, paymentUrl: 'https://buy.stripe.com/bJe7sKahWfQ97j66i51Fe02' },
  { name: 'PREMIUM', photographs: 1000, pricePence: 40000, paymentUrl: 'https://buy.stripe.com/dRm8wO75KeM5gTG49X1Fe03' },
  { name: 'ULTIMATE', photographs: 1500, pricePence: 60000, paymentUrl: 'https://buy.stripe.com/dRm6oG61GeM58na49X1Fe04' },
];

/**
 * Paid storage extension (retention rule R2). Prepared but OFF: it stays null until the owner creates the product
 * and its Payment Link in Stripe (with a required text field `orvell_order_reference`) and approves the price and
 * the number of months. Then set { paymentUrl, months, pricePence } here.
 */
export const storageExtension: { paymentUrl: string; months: number; pricePence: number } | null = null;

/**
 * The free trial: up to `uploadLimit` photographs in, `photographs` edited, nothing to pay. It is not one of the
 * packages, so no price list shows it; only /free-trial does. Its £0 Stripe Payment Link is made by the owner
 * (engine tools/stripe_free_trial.py). If paymentUrl is null the page says the trial is not open yet.
 */
export const freeTrial: { name: string; photographs: number; uploadLimit: number; pricePence: number; paymentUrl: string | null } = {
  name: 'FREE TRIAL', photographs: 20, uploadLimit: 100, pricePence: 0, paymentUrl: 'https://buy.stripe.com/dRm8wOdu847r6f2fSF1Fe05',
};

/** True for a free trial order, also one made in Stripe test mode. */
export function isFreeTrial(packageName: string | null | undefined): boolean {
  return packageName === freeTrial.name || packageName === `${freeTrial.name} (TEST)`;
}

export const packageInclusions = [
  'Professional photo culling',
  'Full wedding gallery editing',
  'Personalised style matching',
  'Human quality control',
  'White-label delivery',
];

export function findPackage(name?: string) {
  return packages.find(item => item.name === name);
}

export function packageEnquiryMessage(name?: string) {
  const item = findPackage(name);
  return item ? `I would like to enquire about the ${item.name} package: ${item.photographs.toLocaleString('en-GB')} edited photographs for £${item.pricePence / 100}.` : '';
}