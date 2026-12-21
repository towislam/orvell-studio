import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { legalText, legalVersions } from '@/lib/legal-versions';
import { decideAcceptance, engineTermsAcceptance } from '@/lib/terms-acceptance';
import { toEngineOrder } from '@/lib/engine-order-feed';

const dropdown = (value: string) => [{ key: 'order_type', type: 'dropdown', dropdown: { value } }];
const meta = { terms_version: 'terms-2026-12-13', privacy_version: 'privacy-2026-12-13' };
const base = { consentTermsOfService: 'accepted', customFields: dropdown('direct'), linkMetadata: meta, eventCreatedSeconds: 1_800_000_000 };

describe('legal document versions', () => {
  it('pins every current text: changing the words needs a new version label', () => {
    const sha = (text: string) => createHash('sha256').update(text).digest('hex');
    expect({ label: legalVersions.terms.label, sha: sha(legalText('terms')) }).toEqual({ label: 'terms-2026-12-13', sha: '265cb9696e96800b449d64851b29b9759b7853c9e2d7ceaaa21d1d9010f3eb01' });
    expect({ label: legalVersions.privacy.label, sha: sha(legalText('privacy')) }).toEqual({ label: 'privacy-2026-12-13', sha: 'c1ebda001629de17439d7b6a24c4e294018b30493c7997ecc066630c900d7b4d' });
    // No Data Processing Schedule has been approved, so none is offered as accepted.
    expect(legalVersions.dps).toBeNull();
  });
});

describe('terms acceptance at checkout', () => {
  it('records a direct order with the current versions at Stripe’s event time', () => {
    expect(decideAcceptance(base)).toEqual({ outcome: 'recorded', orderType: 'direct', termsVersion: 'terms-2026-12-13', privacyVersion: 'privacy-2026-12-13', dpsVersion: null, acceptedAt: new Date(1_800_000_000_000).toISOString() });
  });

  it('rejects, without blocking the order, when anything is missing or doubtful', () => {
    expect(decideAcceptance({ ...base, consentTermsOfService: null })).toMatchObject({ outcome: 'rejected', reason: 'no_terms_consent' });
    expect(decideAcceptance({ ...base, customFields: [] })).toMatchObject({ outcome: 'rejected', reason: 'missing_order_type' });
    expect(decideAcceptance({ ...base, linkMetadata: null })).toMatchObject({ outcome: 'rejected', reason: 'link_versions_missing' });
    expect(decideAcceptance({ ...base, linkMetadata: { ...meta, terms_version: 'terms-2026-01-01' } })).toMatchObject({ outcome: 'rejected', reason: 'version_not_current' });
    expect(decideAcceptance({ ...base, eventCreatedSeconds: null })).toMatchObject({ outcome: 'rejected', reason: 'no_acceptance_time' });
  });

  it('never records a photographer acceptance while no Data Processing Schedule is published', () => {
    expect(decideAcceptance({ ...base, customFields: dropdown('photographer'), linkMetadata: { ...meta, dps_version: 'dps-2027-01' } })).toMatchObject({ outcome: 'rejected', reason: 'dps_not_published', orderType: 'photographer' });
  });

  it('never reads marketing permission: a promotions consent changes nothing', () => {
    expect(decideAcceptance({ ...base, customFields: [...dropdown('direct'), { key: 'marketing', dropdown: { value: 'yes' } }] })).toMatchObject({ outcome: 'recorded' });
  });
});

describe('engine feed', () => {
  const row = {
    order_id: '3f2b8c9e-0000-4000-8000-000000000001', order_reference: 'ORV-2027-0001', payment_status: 'paid', stripe_payment_reference: 'pi_1', workflow_status: 'delivered', changed_at: '2027-02-01T10:00:00.000Z',
    acceptance_order_type: 'direct', acceptance_customer_id: '7a1c0000-0000-4000-8000-000000000009', terms_version: 'terms-2026-12-13', privacy_version: 'privacy-2026-12-13', dps_version: null, terms_accepted_at: '2027-01-05T14:03:22.000Z',
    retention_events: [{ kind: 'dispute', ref: 'dp_1', status: 'needs_response', occurred_at: '2027-02-01T09:00:00Z', event_id: 'evt_1' }],
    delivery_facts: [{ version: '1', status: 'dispatched' }],
    download_page_opens: [{ version: 1, first_opened_at: '2027-02-02T08:00:00Z' }],
  };

  it('sends the complete acceptance object, derived facts and page opens, and nothing internal', () => {
    const out = toEngineOrder(row);
    expect(out['terms_acceptance']).toEqual({ order_reference: 'ORV-2027-0001', order_type: 'direct', customer_id: '7a1c0000-0000-4000-8000-000000000009', terms_version: 'terms-2026-12-13', privacy_version: 'privacy-2026-12-13', accepted_at: '2027-01-05T14:03:22Z' });
    expect(out).toMatchObject({ dispute: true, refund_in_progress: false, retention_hold: false, correction_requested: false, cancelled_at: null, storage_extended_until: null, owner_test_order: false });
    expect(out['download_page_opens']).toEqual([{ version: 1, first_opened_at: '2027-02-02T08:00:00.000Z' }]);
    // Opening the page is never sent as a completed download.
    expect(out).not.toHaveProperty('download_confirmations');
    for (const key of ['retention_events', 'delivery_facts', 'acceptance_customer_id', 'terms_accepted_at', 'terms_version']) expect(out).not.toHaveProperty(key);
  });

  it('sends the database expiry for a paid extension, never one computed here', () => {
    const ext = [{ kind: 'storage_extension', ref: 'cs_1', status: 'paid', months: 12, occurred_at: '2027-03-01T10:00:00Z', event_id: 'evt_x' }];
    expect(toEngineOrder({ ...row, retention_events: ext, authoritative_link_expiry: '2028-05-02T10:00:00+00:00' })['storage_extended_until']).toBe('2028-05-02T10:00:00.000Z');
    expect(toEngineOrder({ ...row, retention_events: ext })['storage_extended_until']).toBeNull();
    expect(toEngineOrder({ ...row, retention_events: [{ ...ext[0], status: 'refunded' }], authoritative_link_expiry: '2027-06-01T10:00:00Z' })['storage_extended_until']).toBeNull();
    expect(toEngineOrder({ ...row, authoritative_link_expiry: '2027-06-01T10:00:00Z' })).not.toHaveProperty('authoritative_link_expiry');
  });

  it('sends the newest AI objection as ai_processing_consent, and null when never used', () => {
    const rows = [{ objected: true, recorded_at: '2027-01-02T10:00:00Z', policy_version: 'privacy-2026-12-13' }, { objected: false, recorded_at: '2027-01-01T10:00:00Z', policy_version: 'privacy-2026-12-13' }];
    expect(toEngineOrder({ ...row, ai_objections: rows })['ai_processing_consent']).toEqual({ status: 'declined', recorded_at: '2027-01-02T10:00:00.000Z', policy_version: 'privacy-2026-12-13' });
    expect(toEngineOrder({ ...row, ai_objections: [{ ...rows[0], recorded_at: '2027-01-03T10:00:00Z', objected: false }, rows[0]] })['ai_processing_consent']).toMatchObject({ status: 'granted' });
    expect(toEngineOrder({ ...row, ai_objections: [{ objected: 'yes' }] })['ai_processing_consent']).toBeNull();
    expect(toEngineOrder(row)).not.toHaveProperty('ai_objections');
  });

  it('sends null rather than a partial acceptance', () => {
    expect(engineTermsAcceptance({ ...row, terms_accepted_at: null })).toBeNull();
    expect(engineTermsAcceptance({ ...row, acceptance_order_type: 'photographer' })).toBeNull();
    expect(toEngineOrder({ ...row, payment_status: 'waived_test', stripe_payment_reference: null })['owner_test_order']).toBe(true);
  });
});
