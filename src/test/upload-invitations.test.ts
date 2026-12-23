import { describe, expect, it } from 'vitest';
import {
  canStartAttempt, confirmOpenAttempts, expiryFor, hashInvitationToken, invitationState, isInvitationToken, newInvitationToken, packageDescription, packageName,
  editingStyleOptions, hasOrderReferenceField, portalFormResponse, portalSubdomain, projectInfoSchema, uploadsReadiness, type ConfirmDeps, type OpenAttempt,
} from '@/lib/upload-invitations';

const issued = new Date('2026-12-01T10:00:00.000Z');
const expiresAt = expiryFor(issued).toISOString();
const at = (iso: string) => new Date(iso);
const attempt = (overrides: Partial<OpenAttempt> = {}): OpenAttempt => ({ id: 'a1', packageId: 'PKG1', status: 'started', startedAt: '2026-12-02T10:00:00.000Z', lastSeenAt: '2026-12-02T10:00:00.000Z', reportedAt: null, ...overrides });

function masv(states: Record<string, string>, options: { down?: boolean; invitationUsed?: boolean } = {}) {
  const recorded: { id: string; outcome: string; completedAt: string }[] = [];
  let used = options.invitationUsed ?? false;
  const deps: ConfirmDeps = {
    now: () => at('2026-12-02T12:00:00.000Z'),
    packageStates: async () => {
      if (options.down) throw new Error('MASV unreachable');
      return new Map(Object.entries(states));
    },
    record: async (id, outcome, completedAt) => {
      recorded.push({ id, outcome, completedAt });
      if (outcome === 'late') return 'late';
      if (used) return 'extra';
      used = true;
      return 'verified';
    },
    markChecked: async () => undefined,
  };
  return { deps, recorded };
}

describe('upload invitation expiry', () => {
  it('expires an unused invitation 14 days after it was issued', () => {
    expect(expiresAt).toBe('2026-12-15T10:00:00.000Z');
    expect(invitationState({ status: 'active', expiresAt }, at('2026-12-15T09:59:59.000Z'))).toBe('active');
    expect(invitationState({ status: 'active', expiresAt }, at('2026-12-15T10:00:00.000Z'))).toBe('expired');
  });

  it('refuses a new upload once expired, completed or cancelled', () => {
    expect(canStartAttempt({ status: 'active', expiresAt }, [], at('2026-12-16T00:00:00.000Z'))).toEqual({ ok: false, reason: 'expired' });
    expect(canStartAttempt({ status: 'completed', expiresAt }, [], at('2026-12-02T00:00:00.000Z'))).toEqual({ ok: false, reason: 'completed' });
    expect(canStartAttempt({ status: 'revoked', expiresAt }, [], at('2026-12-02T00:00:00.000Z'))).toEqual({ ok: false, reason: 'revoked' });
  });

  it('accepts an upload started before expiry that completes within the 24-hour grace period', async () => {
    const started = attempt({ startedAt: '2026-12-15T09:00:00.000Z', status: 'reported', reportedAt: '2026-12-16T09:30:00.000Z' });
    const { deps, recorded } = masv({ PKG1: 'finalized' });
    expect((await confirmOpenAttempts({ expiresAt }, [started], deps)).results).toEqual({ a1: 'verified' });
    expect(recorded[0]).toMatchObject({ outcome: 'verified', completedAt: '2026-12-16T09:30:00.000Z' });
  });

  it('keeps aside an upload that completes after the grace period or started after expiry', async () => {
    const tooLate = attempt({ startedAt: '2026-12-15T09:00:00.000Z', status: 'reported', reportedAt: '2026-12-16T10:00:01.000Z' });
    expect((await confirmOpenAttempts({ expiresAt }, [tooLate], masv({ PKG1: 'finalized' }).deps)).results).toEqual({ a1: 'late' });
    const startedLate = attempt({ startedAt: '2026-12-15T10:00:00.000Z', status: 'reported', reportedAt: '2026-12-15T10:05:00.000Z' });
    expect((await confirmOpenAttempts({ expiresAt }, [startedLate], masv({ PKG1: 'finalized' }).deps)).results).toEqual({ a1: 'late' });
  });
});

describe('files are received only on MASV confirmation', () => {
  it('records nothing when the browser says finished but MASV does not report the package as finalized', async () => {
    const reported = attempt({ status: 'reported', reportedAt: '2026-12-02T11:00:00.000Z' });
    for (const states of [{}, { PKG1: 'new' }, { OTHER: 'finalized' }]) {
      const { deps, recorded } = masv(states);
      expect((await confirmOpenAttempts({ expiresAt }, [reported], deps)).results).toEqual({ a1: 'unconfirmed' });
      expect(recorded).toEqual([]);
    }
  });

  it('records nothing for interrupted, failed or abandoned uploads, or when MASV cannot be asked', async () => {
    const closed = [attempt({ id: 'f', status: 'failed' }), attempt({ id: 'b', status: 'abandoned' })];
    const none = masv({ PKG1: 'finalized' });
    expect(await confirmOpenAttempts({ expiresAt }, closed, none.deps)).toEqual({ checked: false, results: {} });
    const down = masv({ PKG1: 'finalized' }, { down: true });
    expect(await confirmOpenAttempts({ expiresAt }, [attempt()], down.deps)).toEqual({ checked: false, results: { a1: 'unconfirmed' } });
    expect([...none.recorded, ...down.recorded]).toEqual([]);
  });

  it('confirms a completed upload whose "finished" message never arrived', async () => {
    const { deps } = masv({ PKG1: 'finalized' });
    expect((await confirmOpenAttempts({ expiresAt }, [attempt()], deps)).results).toEqual({ a1: 'verified' });
  });

  it('lets only the first completed package use the invitation; a second is flagged as extra', async () => {
    const first = attempt({ id: 'a1', packageId: 'PKG1', startedAt: '2026-12-02T09:00:00.000Z' });
    const second = attempt({ id: 'a2', packageId: 'PKG2', startedAt: '2026-12-02T10:00:00.000Z' });
    const { deps } = masv({ PKG1: 'finalized', PKG2: 'finalized' });
    expect((await confirmOpenAttempts({ expiresAt }, [second, first], deps)).results).toEqual({ a1: 'verified', a2: 'extra' });
  });
});

describe('one upload at a time', () => {
  const now = at('2026-12-02T10:10:00.000Z');
  it('refuses a second window while an upload is running, and allows a retry once it has gone quiet', () => {
    expect(canStartAttempt({ status: 'active', expiresAt }, [attempt({ lastSeenAt: '2026-12-02T10:08:30.000Z' })], now)).toEqual({ ok: false, reason: 'upload_in_progress' });
    expect(canStartAttempt({ status: 'active', expiresAt }, [attempt({ lastSeenAt: '2026-12-02T10:06:00.000Z' })], now)).toEqual({ ok: true });
    expect(canStartAttempt({ status: 'active', expiresAt }, [attempt({ status: 'failed' }), attempt({ status: 'abandoned' })], now)).toEqual({ ok: true });
  });
  it('waits for MASV before allowing another upload after a finished one', () => {
    expect(canStartAttempt({ status: 'active', expiresAt }, [attempt({ status: 'reported', reportedAt: '2026-12-02T10:00:00.000Z' })], now)).toEqual({ ok: false, reason: 'awaiting_confirmation' });
    expect(canStartAttempt({ status: 'active', expiresAt }, [attempt({ status: 'reported', reportedAt: '2026-12-02T09:50:00.000Z' })], now)).toEqual({ ok: true });
  });
});

describe('personal links', () => {
  it('are long, unique, and stored only as a hash', async () => {
    const a = newInvitationToken();
    const b = newInvitationToken();
    expect(a).not.toBe(b);
    expect(isInvitationToken(a)).toBe(true);
    expect(isInvitationToken('short')).toBe(false);
    expect(isInvitationToken(`${a}/../x`)).toBe(false);
    const hash = await hashInvitationToken(a);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(a);
    expect(await hashInvitationToken(a)).toBe(hash);
    expect(await hashInvitationToken(b)).not.toBe(hash);
  });
});

describe('order reference and project information', () => {
  const info = { weddingDate: '2027-06-12', projectName: 'Clarke & Shaw', editingPreferences: 'Warm and natural', specialInstructions: '', editingStyle: '' };
  it('puts the order reference on the package without the customer typing it', () => {
    expect(packageName('ORV-2026-0007', ' Clarke & Shaw ')).toBe('ORV-2026-0007 - Clarke & Shaw');
  });
  it('requires wedding date and project name; editing preferences and special instructions are optional', () => {
    expect(projectInfoSchema.safeParse(info).success).toBe(true);
    expect(projectInfoSchema.safeParse({ ...info, weddingDate: '12/06/2027' }).success).toBe(false);
    expect(projectInfoSchema.safeParse({ ...info, projectName: '  ' }).success).toBe(false);
    expect(projectInfoSchema.safeParse({ ...info, editingPreferences: '' }).success).toBe(true);
  });
  it('answers the portal form from the project information and stops on a required field it cannot fill', () => {
    const values = { ...info, orderReference: 'ORV-2026-0007', packageName: 'ORV-2026-0007 - Clarke & Shaw', description: 'd', senderEmail: 'emma@example.com', studioName: 'Clarke Photography' };
    const fields = [
      { name: 'f1', label: 'Wedding date', type: 'date', visibility: 'required' },
      { name: 'f2', label: 'Project name', type: 'short_text', visibility: 'required' },
      { name: 'f3', label: 'Editing preferences', type: 'long_text', visibility: 'required' },
      { name: 'f4', label: 'Special editing instructions', type: 'long_text', visibility: 'required' },
      { name: 'f5', label: 'Your email', type: 'sender_email', visibility: 'required' },
      { name: 'f6', label: 'Package', type: 'package_name', visibility: 'hidden' },
    ];
    expect(portalFormResponse(fields, values)).toEqual({ ok: true, body: { f1: { value: '2027/06/12' }, f2: { value: 'Clarke & Shaw' }, f3: { value: 'Warm and natural' }, f4: { value: 'None' }, f5: { value: 'emma@example.com' } } });
    expect(portalFormResponse([...fields, { name: 'f7', label: 'Camera model', type: 'short_text', visibility: 'required' }], values)).toEqual({ ok: false, unmatched: ['Camera model'] });
    expect(portalFormResponse([{ name: 'f8', label: 'Camera model', type: 'short_text', visibility: 'optional' }], values)).toEqual({ ok: true, body: {} });
  });
  // The field list of the real "ORVELL Studio – Client Upload" form as MASV returned it on 20 December 2026, plus the order reference field.
  const portal = [
    { name: 'sender_email', label: 'Your Email', type: 'sender_email', visibility: 'required', options: [] },
    { name: 'package_name', label: 'Package Name', type: 'package_name', visibility: 'optional', options: [] },
    { name: 'package_description', label: 'Message', type: 'package_description', visibility: 'optional', options: [] },
    { name: 'photographer_studio_name', label: 'Photographer / Studio Name', type: 'short_text', visibility: 'required', options: [] },
    { name: 'wedding_date', label: 'Wedding Date', type: 'date', visibility: 'required', options: [] },
    { name: 'project_name', label: 'Project Name', type: 'short_text', visibility: 'required', options: [] },
    { name: 'editing_style', label: 'Editing Style Preference', type: 'dropdown', visibility: 'required', options: ['Bright & Natural', 'Soft Film', 'Dark Cinematic', 'Clean Documentary', 'Match My Reference Gallery'] },
    { name: 'editing_instructions', label: 'Special Editing Instructions', type: 'long_text', visibility: 'required', options: [] },
  ];
  const values = { ...info, specialInstructions: 'Keep the candlelight', editingStyle: 'Soft Film', orderReference: 'ORV-2026-0007', packageName: 'ORV-2026-0007 - Clarke & Shaw', description: 'd', senderEmail: 'emma@example.com', studioName: 'Clarke Photography' };
  it('fills in the real portal form, sending the written preferences with the instructions', () => {
    expect(editingStyleOptions(portal)).toHaveLength(5);
    expect(portalFormResponse(portal, values)).toEqual({ ok: true, body: {
      sender_email: { value: 'emma@example.com' }, package_name: { value: 'ORV-2026-0007 - Clarke & Shaw' }, package_description: { value: 'd' },
      photographer_studio_name: { value: 'Clarke Photography' }, wedding_date: { value: '2027/06/12' }, project_name: { value: 'Clarke & Shaw' },
      editing_style: { value: 'Soft Film' }, editing_instructions: { value: 'Warm and natural\n\nKeep the candlelight' },
    } });
  });
  it('sends "None" when the customer wrote nothing, so the required portal field is still answered', () => {
    const response = portalFormResponse(portal, { ...values, editingPreferences: '', specialInstructions: '' });
    expect(response.ok && response.body['editing_instructions']).toEqual({ value: 'None' });
    expect(packageDescription('ORV-2026-0007', 'Classic', { ...info, editingPreferences: '' })).not.toContain('Editing preferences');
  });
  it('never sends a style that is not on the portal list', () => {
    expect(portalFormResponse(portal, { ...values, editingStyle: 'Moody' })).toEqual({ ok: false, unmatched: ['Editing Style Preference'] });
    expect(portalFormResponse(portal, { ...values, editingStyle: '' })).toEqual({ ok: false, unmatched: ['Editing Style Preference'] });
  });
  it('sends the order reference in the field named exactly orvell_order_reference', () => {
    expect(hasOrderReferenceField(portal)).toBe(false);
    const withReference = [...portal, { name: 'orvell_order_reference', label: 'Reference', type: 'short_text', visibility: 'required', options: [] }];
    expect(hasOrderReferenceField(withReference)).toBe(true);
    const response = portalFormResponse(withReference, values);
    expect(response.ok && response.body['orvell_order_reference']).toEqual({ value: 'ORV-2026-0007' });
  });
});

describe('uploads stay closed until MASV is really set up', () => {
  it('needs both a portal address and the MASV key', () => {
    expect(uploadsReadiness(null, true)).toEqual({ ready: false, reason: 'no_portal' });
    expect(uploadsReadiness('https://orvell.portal.massive.io', false)).toEqual({ ready: false, reason: 'no_api_key' });
    expect(uploadsReadiness('https://orvell.portal.massive.io', true)).toEqual({ ready: true, subdomain: 'orvell' });
  });
  it('reads the portal name only from a secure portal address', () => {
    expect(portalSubdomain('https://orvell.portal.massive.io/')).toBe('orvell');
    expect(portalSubdomain('http://orvell.portal.massive.io')).toBeNull();
    expect(portalSubdomain('https://massive.io')).toBeNull();
    expect(portalSubdomain('not an address')).toBeNull();
  });
});
