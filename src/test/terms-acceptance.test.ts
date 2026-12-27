import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { legalText, legalVersions } from '@/lib/legal-versions';
import { decideAcceptance, engineTermsAcceptance, orderTypeFromCustomFields } from '@/lib/terms-acceptance';
import { externalAiAuthorisation } from '@/lib/external-ai-authorisation';
import { toEngineOrder } from '@/lib/engine-order-feed';

const dropdown = (value: string) => [{ key: 'ordertype', type: 'dropdown', dropdown: { value } }];
const meta = { terms_version: 'terms-2026-12-27-r6', privacy_version: 'privacy-2026-12-25-r6' };
const base = { consentTermsOfService: 'accepted', customFields: dropdown('direct'), linkMetadata: meta, eventCreatedSeconds: 1_800_000_000 };

describe('legal document versions', () => {
  it('pins every current text: changing the words needs a new version label', () => {
    const sha = (text: string) => createHash('sha256').update(text).digest('hex');
    expect({ label: legalVersions.terms.label, sha: sha(legalText('terms')) }).toEqual({ label: 'terms-2026-12-27-r6', sha: '1ef890541043e8b6ef082851af4f04b3c4133aac4d7eec17177822bab771ffc8' });
    expect({ label: legalVersions.privacy.label, sha: sha(legalText('privacy')) }).toEqual({ label: 'privacy-2026-12-25-r6', sha: '05b6e0f2bbaf5209497b3dd1b15b3ff2ad9ff3b23d7e30be9e5d845218126869' });
    expect({ label: legalVersions.dps.label, sha: sha(legalText('dps')) }).toEqual({ label: 'dps-2026-12-22-r3', sha: 'f080fb712fcbf6d1acc3e13afae4d8d01474d7104595aaacc51a399fddccd2b1' });
    // Every document has its own label, and none reuses a label that named an earlier text.
    const labels = [legalVersions.terms.label, legalVersions.privacy.label, legalVersions.dps.label];
    expect(new Set(labels).size).toBe(3);
    for (const old of ['terms-2026-12-13', 'privacy-2026-12-13', 'terms-2026-12-22', 'privacy-2026-12-22', 'terms-2026-12-22-r2', 'terms-2026-12-22-r3', 'terms-2026-12-23-r4', 'terms-2026-12-25-r5', 'privacy-2026-12-22-r2', 'dps-2026-12-22', 'privacy-2026-12-22-r3', 'privacy-2026-12-22-r4', 'privacy-2026-12-23-r5', 'dps-2026-12-22-r2']) expect(labels).not.toContain(old);
  });
});

describe('terms acceptance at checkout', () => {
  it('records a direct order with the current versions at Stripe’s event time', () => {
    expect(decideAcceptance(base)).toEqual({ outcome: 'recorded', orderType: 'direct', termsVersion: 'terms-2026-12-27-r6', privacyVersion: 'privacy-2026-12-25-r6', dpsVersion: null, acceptedAt: new Date(1_800_000_000_000).toISOString() });
  });

  it('rejects, without blocking the order, when anything is missing or doubtful', () => {
    expect(decideAcceptance({ ...base, consentTermsOfService: null })).toMatchObject({ outcome: 'rejected', reason: 'no_terms_consent' });
    expect(decideAcceptance({ ...base, customFields: dropdown('other') })).toMatchObject({ outcome: 'rejected', reason: 'missing_order_type' });
    expect(decideAcceptance({ ...base, linkMetadata: null })).toMatchObject({ outcome: 'rejected', reason: 'link_versions_missing' });
    expect(decideAcceptance({ ...base, linkMetadata: { ...meta, terms_version: 'terms-2026-01-01' } })).toMatchObject({ outcome: 'rejected', reason: 'version_not_current' });
    expect(decideAcceptance({ ...base, eventCreatedSeconds: null })).toMatchObject({ outcome: 'rejected', reason: 'no_acceptance_time' });
  });

  it('records a checkout without an order-type question as a direct order, with the same consent and versions required', () => {
    expect(decideAcceptance({ ...base, customFields: [] })).toMatchObject({ outcome: 'recorded', orderType: 'direct', dpsVersion: null });
    expect(decideAcceptance({ ...base, customFields: [], consentTermsOfService: null })).toMatchObject({ outcome: 'rejected', reason: 'no_terms_consent' });
    expect(decideAcceptance({ ...base, customFields: [], linkMetadata: null })).toMatchObject({ outcome: 'rejected', reason: 'link_versions_missing' });
  });

  it('records a photographer order only when the link also names the current Data Processing Schedule', () => {
    const photographer = { ...base, customFields: dropdown('photographer') };
    expect(decideAcceptance({ ...photographer, linkMetadata: { ...meta, dps_version: 'dps-2026-12-22-r3' } })).toMatchObject({ outcome: 'recorded', orderType: 'photographer', dpsVersion: 'dps-2026-12-22-r3' });
    expect(decideAcceptance(photographer)).toMatchObject({ outcome: 'rejected', reason: 'link_versions_missing', orderType: 'photographer' });
    expect(decideAcceptance({ ...photographer, linkMetadata: { ...meta, dps_version: 'dps-2027-01' } })).toMatchObject({ outcome: 'rejected', reason: 'version_not_current' });
  });

  it('never treats a link that names the earlier documents as acceptance of the AI versions', () => {
    for (const old of [{ terms_version: 'terms-2026-12-22', privacy_version: 'privacy-2026-12-22' }, { terms_version: 'terms-2026-12-13', privacy_version: 'privacy-2026-12-13' }, { ...meta, privacy_version: 'privacy-2026-12-22' }]) {
      expect(decideAcceptance({ ...base, linkMetadata: old })).toMatchObject({ outcome: 'rejected', reason: 'version_not_current' });
    }
  });

  it('never reads marketing permission: a promotions consent changes nothing', () => {
    expect(decideAcceptance({ ...base, customFields: [...dropdown('direct'), { key: 'marketing', dropdown: { value: 'yes' } }] })).toMatchObject({ outcome: 'recorded' });
  });

  it('does not treat superseded draft versions as acceptance of the corrected drafts', () => {
    expect(decideAcceptance({ ...base, linkMetadata: { terms_version: 'terms-2026-12-22-r2', privacy_version: 'privacy-2026-12-22-r2' } })).toMatchObject({ outcome: 'rejected', reason: 'version_not_current' });
    expect(decideAcceptance({ ...base, customFields: dropdown('photographer'), linkMetadata: { ...meta, dps_version: 'dps-2026-12-22' } })).toMatchObject({ outcome: 'rejected', reason: 'version_not_current' });
  });
});

describe('outside AI authorisation gate', () => {
  const accepted = { acceptance_order_type: 'direct', acceptance_customer_id: '7a1c0000-0000-4000-8000-000000000009', order_reference: 'ORV-2027-0001', terms_version: 't', privacy_version: 'p', dps_version: null, terms_accepted_at: '2027-01-05T14:03:22.000Z' };

  it('is open for direct orders only; photographer orders stay closed until the owner signs off', () => {
    expect(externalAiAuthorisation).toEqual({ direct: true, photographer: false });
  });

  it('withholds a complete acceptance from the engine while its order type is not authorised', () => {
    expect(toEngineOrder({ ...accepted, acceptance_order_type: 'photographer', dps_version: 'd' })['terms_acceptance']).toBeNull();
    expect(toEngineOrder(accepted, { direct: false, photographer: true })['terms_acceptance']).toBeNull();
    expect(toEngineOrder({ ...accepted, acceptance_order_type: 'photographer', dps_version: 'd' }, { direct: true, photographer: false })['terms_acceptance']).toBeNull();
  });

  it('never turns a missing acceptance into an authorised one', () => {
    expect(toEngineOrder({ ...accepted, terms_accepted_at: null }, { direct: true, photographer: true })['terms_acceptance']).toBeNull();
    expect(toEngineOrder(accepted, { direct: true, photographer: false })['terms_acceptance']).toMatchObject({ order_type: 'direct' });
  });
});

describe('order type field', () => {
  it('reads the key Stripe allows (letters and digits only) as well as the older spelling', () => {
    const field = (key: string, value: string) => [{ key, dropdown: { value } }];
    expect(orderTypeFromCustomFields(field('ordertype', 'photographer'))).toBe('photographer');
    expect(orderTypeFromCustomFields(field('order_type', 'direct'))).toBe('direct');
    expect(orderTypeFromCustomFields(field('ordertype', 'other'))).toBeNull();
    // Another field is not the question: a checkout that does not ask is the direct-only checkout.
    expect(orderTypeFromCustomFields(field('type', 'photographer'))).toBe('direct');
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
    const out = toEngineOrder(row, { direct: true, photographer: true });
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
