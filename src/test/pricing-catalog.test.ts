import { describe, expect, it } from 'vitest';
import { findPackage, packages, packageEnquiryMessage, pricePerPhotographPence } from '@/lib/pricing-catalog';

describe('Approved package prices', () => {
  it.each([
    ['ESSENTIAL', 'https://buy.stripe.com/fZu9ASbm07jDeLycGt1Fe06'],
    ['CLASSIC', 'https://buy.stripe.com/8x2cN4cq4cDX0UI7m91Fe07'],
    ['SIGNATURE', 'https://buy.stripe.com/9B6eVcahWgUd7j69uh1Fe08'],
    ['PREMIUM', 'https://buy.stripe.com/8x228q3TycDX7j68qd1Fe09'],
    ['ULTIMATE', 'https://buy.stripe.com/8x28wO3Ty33n8nafSF1Fe0a'],
  ])('%s opens the exact approved Stripe Payment Link', (name, paymentUrl) => {
    expect(findPackage(name)?.paymentUrl).toBe(paymentUrl);
  });
  it.each([
    ['ESSENTIAL', 300, 90],
    ['CLASSIC', 500, 150],
    ['SIGNATURE', 800, 240],
    ['PREMIUM', 1000, 300],
    ['ULTIMATE', 1500, 450],
  ] as const)('%s has the approved photograph count and price', (name, photographs, pounds) => {
    expect(findPackage(name)).toMatchObject({ photographs, pricePence: pounds * 100 });
  });
  it('uses £0.30 per final edited photograph for every package', () => {
    expect(pricePerPhotographPence).toBe(30);
    for (const item of packages) expect(item.pricePence / item.photographs).toBe(30);
  });
  it('recommends only Signature', () => {
    expect(packages.filter(item => item.recommended).map(item => item.name)).toEqual(['SIGNATURE']);
  });
  it('carries the selected package and price into an enquiry', () => {
    expect(packageEnquiryMessage('SIGNATURE')).toBe('I would like to enquire about the SIGNATURE package: 800 edited photographs for £240.');
  });
  it('ignores unknown packages without blocking ordinary enquiries', () => {
    expect(findPackage('Unknown')).toBeUndefined();
    expect(packageEnquiryMessage('Unknown')).toBe('');
    expect(packageEnquiryMessage()).toBe('');
  });
});