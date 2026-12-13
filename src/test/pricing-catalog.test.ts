import { describe, expect, it } from 'vitest';
import { findPackage, packages, packageEnquiryMessage, pricePerPhotographPence } from '@/lib/pricing-catalog';

describe('Approved package prices', () => {
  it.each([
    ['ESSENTIAL', 'https://buy.stripe.com/14A9AS4XCcDX7j649X1Fe00'],
    ['CLASSIC', 'https://buy.stripe.com/8x28wO75K9rL7j60XL1Fe01'],
    ['SIGNATURE', 'https://buy.stripe.com/bJe7sKahWfQ97j66i51Fe02'],
    ['PREMIUM', 'https://buy.stripe.com/dRm8wO75KeM5gTG49X1Fe03'],
    ['ULTIMATE', 'https://buy.stripe.com/dRm6oG61GeM58na49X1Fe04'],
  ])('%s opens the exact approved Stripe Payment Link', (name, paymentUrl) => {
    expect(findPackage(name)?.paymentUrl).toBe(paymentUrl);
  });
  it.each([
    ['ESSENTIAL', 300, 120],
    ['CLASSIC', 500, 200],
    ['SIGNATURE', 800, 320],
    ['PREMIUM', 1000, 400],
    ['ULTIMATE', 1500, 600],
  ] as const)('%s has the approved photograph count and price', (name, photographs, pounds) => {
    expect(findPackage(name)).toMatchObject({ photographs, pricePence: pounds * 100 });
  });
  it('uses £0.40 per final edited photograph for every package', () => {
    expect(pricePerPhotographPence).toBe(40);
    for (const item of packages) expect(item.pricePence / item.photographs).toBe(40);
  });
  it('recommends only Signature', () => {
    expect(packages.filter(item => item.recommended).map(item => item.name)).toEqual(['SIGNATURE']);
  });
  it('carries the selected package and price into an enquiry', () => {
    expect(packageEnquiryMessage('SIGNATURE')).toBe('I would like to enquire about the SIGNATURE package: 800 edited photographs for £320.');
  });
  it('ignores unknown packages without blocking ordinary enquiries', () => {
    expect(findPackage('Unknown')).toBeUndefined();
    expect(packageEnquiryMessage('Unknown')).toBe('');
    expect(packageEnquiryMessage()).toBe('');
  });
});