import { describe, expect, it } from 'vitest';
import { connectionStatuses, type ConnectionFacts } from '@/lib/connection-status';

const configured: ConnectionFacts = { stripeConfigured: true, emailConfigured: true, signingKeyConfigured: true, engineKeyConfigured: true, enquiries: 0, paidStripeOrders: 0, confirmationsSent: 0, linkedPhotographers: 0, deliveriesStaged: 0, deliveriesDecided: 0, deliveriesSent: 0, uploadPortalSaved: true, masvKeyConfigured: true, uploadsConfirmed: 0 };
const state = (facts: ConnectionFacts, name: string, matched = false) => connectionStatuses(facts, matched).find((item) => item.name === name)?.state;

describe('Connection statuses', () => {
  it('never shows Active from configuration alone', () => {
    const states = connectionStatuses(configured, true).filter((item) => item.name !== 'Database and sign-in').map((item) => item.state);
    expect(states).not.toContain('Active');
  });
  it('shows Active once a real record exists', () => {
    expect(state({ ...configured, paidStripeOrders: 1 }, 'Stripe payment recording')).toBe('Active');
    expect(state({ ...configured, confirmationsSent: 1 }, 'Order emails')).toBe('Active');
    expect(state({ ...configured, linkedPhotographers: 1 }, 'Photographer accounts')).toBe('Active');
    expect(state({ ...configured, deliveriesDecided: 1 }, 'Owner QC and delivery approval')).toBe('Active');
  });
  it('shows Pending when a key is missing', () => {
    expect(state({ ...configured, stripeConfigured: false, paidStripeOrders: 3 }, 'Stripe payment recording')).toBe('Pending');
    expect(state({ ...configured, signingKeyConfigured: false }, 'Owner QC and delivery approval')).toBe('Pending');
  });
  it('keeps the production engine Pending until its request format is matched and its key is added', () => {
    expect(state(configured, 'Mac mini production engine', false)).toBe('Pending');
    expect(state({ ...configured, engineKeyConfigured: false }, 'Mac mini production engine', true)).toBe('Pending');
    expect(state(configured, 'Mac mini production engine', true)).toBe('Ready');
    expect(state({ ...configured, deliveriesStaged: 1 }, 'Mac mini production engine', true)).toBe('Active');
  });
  it('keeps MASV deliveries Pending until a delivery is reported sent', () => {
    expect(state(configured, 'MASV deliveries')).toBe('Pending');
    expect(state({ ...configured, deliveriesSent: 1 }, 'MASV deliveries')).toBe('Active');
  });
  it('shows MASV customer uploads as Active only after MASV has confirmed an upload', () => {
    expect(state({ ...configured, uploadPortalSaved: false }, 'MASV customer uploads')).toBe('Pending');
    expect(state({ ...configured, masvKeyConfigured: false }, 'MASV customer uploads')).toBe('Pending');
    expect(state(configured, 'MASV customer uploads')).toBe('Ready');
    expect(state({ ...configured, uploadsConfirmed: 1 }, 'MASV customer uploads')).toBe('Active');
  });
});
