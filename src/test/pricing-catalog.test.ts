import { describe, expect, it } from 'vitest';
import { findPackage, packages, packageEnquiryMessage, pricePerPhotographPence } from '@/lib/pricing-catalog';

describe('Approved package prices', () => {
  it.each([
    ['ESSENTIAL', 'https://buy.stripe.com/PENDINGESSENTIAL'],
    ['CLASSIC', 'https://buy.stripe.com/PENDINGCLASSIC'],
    ['SIGNATURE', 'https://buy.stripe.com/PENDINGSIGNATURE'],
    ['PREMIUM', 'https://buy.stripe.com/PENDINGPREMIUM'],
    ['ULTIMATE', 'https://buy.stripe.com/PENDINGULTIMATE'],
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