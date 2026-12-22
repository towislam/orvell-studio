import { describe, expect, it } from 'vitest';
import { attemptDeliveryEmail, type DeliveryEmailDeps } from '@/lib/delivery-email';
import { describeDownloadAccess, linkAvailableUntil, openDownloadAccess, type AccessLink, type DownloadAccessDeps } from '@/lib/download-access';
import { downloadAccessToken, hashAccessToken } from '@/lib/download-link';

const SECRET = 'test-only-secret-not-used-anywhere-real';
const ID = '11111111-1111-4111-8111-111111111111';
const MASV = 'https://dl.massive.io/download/secret-token-abc';
const NOW = new Date('2027-02-10T10:00:00Z');

async function world(link: Partial<AccessLink> = {}, protection: string | null = null) {
  const token = await downloadAccessToken(SECRET, ID);
  const hash = await hashAccessToken(token);
  const w = { stored: true, opens: [] as string[], erased: 0, statusChanges: 0 };
  const row: AccessLink = { deliveryId: ID, status: 'dispatched', dispatchedAt: '2027-02-01T10:00:00Z', hasLink: true, ...link };
  const deps: DownloadAccessDeps = {
    hashToken: hashAccessToken,
    findLink: async (h) => (h === hash ? { ...row, hasLink: row.hasLink && w.stored } : null),
    recordOpen: async (_id, at) => { w.opens.push(at); },
    openLink: async () => (w.stored ? MASV : null),
    eraseLink: async () => { w.stored = false; w.erased += 1; },
    linkProtection: async () => protection,
  };
  return { token, w, deps };
}

describe('tracked download page', () => {
  it('gives the same unguessable address on every attempt', async () => {
    const token = await downloadAccessToken(SECRET, ID);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await downloadAccessToken(SECRET, ID)).toBe(token);
    expect(await downloadAccessToken(SECRET, '22222222-2222-4222-8222-222222222222')).not.toBe(token);
    expect(token).not.toContain(ID);
  });

  it('records nothing when the page is only viewed (email scanners)', async () => {
    const { token, w, deps } = await world();
    expect(await describeDownloadAccess(token, deps, NOW)).toBe('ready');
    expect(w.opens).toEqual([]);
  });

  it('records the open, not a download, and hands back the MASV address', async () => {
    const { token, w, deps } = await world();
    expect(await openDownloadAccess(token, deps, NOW)).toEqual({ outcome: 'redirect', url: MASV });
    expect(await openDownloadAccess(token, deps, NOW)).toEqual({ outcome: 'redirect', url: MASV });
    expect(w.opens).toHaveLength(2);
    expect(w.stored).toBe(true);
  });

  it('refuses unknown tokens and erases the link of a superseded or expired delivery', async () => {
    const ok = await world();
    expect(await openDownloadAccess('x'.repeat(43), ok.deps, NOW)).toEqual({ outcome: 'not_found' });
    const superseded = await world({ status: 'superseded' });
    expect(await openDownloadAccess(superseded.token, superseded.deps, NOW)).toEqual({ outcome: 'unavailable', reason: 'superseded' });
    expect(superseded.w.erased).toBe(1);
    const old = await world({ dispatchedAt: '2026-10-01T10:00:00Z' });
    expect(await openDownloadAccess(old.token, old.deps, NOW)).toEqual({ outcome: 'unavailable', reason: 'expired' });
    expect(old.w.stored).toBe(false);
    expect(old.w.opens).toEqual([]);
  });
});

describe('expired or superseded link opened while the order is protected', () => {
  const EXPIRED = { dispatchedAt: '2026-10-01T10:00:00Z' };

  it.each(['dispute', 'hold', 'refund', 'correction', 'delivery_issue', 'storage_extension', 'unknown'])('keeps the stored link of an expired delivery while protected by %s, and still refuses the download', async (reason) => {
    const held = await world(EXPIRED, reason);
    expect(await openDownloadAccess(held.token, held.deps, NOW)).toEqual({ outcome: 'unavailable', reason: 'expired' });
    expect(held.w.erased).toBe(0);
    expect(held.w.stored).toBe(true);
    expect(held.w.opens).toEqual([]);
  });

  it('keeps the stored link of a superseded delivery while a correction is unresolved', async () => {
    const held = await world({ status: 'superseded' }, 'correction');
    expect(await openDownloadAccess(held.token, held.deps, NOW)).toEqual({ outcome: 'unavailable', reason: 'superseded' });
    expect(held.w.erased).toBe(0);
  });

  it('erases the expired link once nothing protects it any more', async () => {
    const free = await world(EXPIRED, null);
    expect(await openDownloadAccess(free.token, free.deps, NOW)).toEqual({ outcome: 'unavailable', reason: 'expired' });
    expect(free.w.erased).toBe(1);
  });

  it('never asks about protection for a link that is still valid', async () => {
    const live = await world({}, 'dispute');
    expect(await openDownloadAccess(live.token, live.deps, NOW)).toEqual({ outcome: 'redirect', url: MASV });
    expect(live.w.stored).toBe(true);
  });
});

describe('download link expiry (14-day retention, paid extensions)', () => {
  it('falls back to 14 days after dispatch when the database expiry is not given', async () => {
    const link = await world({ dispatchedAt: '2027-02-01T10:00:00Z' });
    expect(linkAvailableUntil({ dispatchedAt: '2027-02-01T10:00:00Z' })?.toISOString()).toBe('2027-02-15T10:00:00.000Z');
    expect(await describeDownloadAccess(link.token, link.deps, new Date('2027-02-15T10:00:00Z'))).toBe('ready');
    expect(await describeDownloadAccess(link.token, link.deps, new Date('2027-02-15T10:00:01Z'))).toBe('expired');
    expect(await openDownloadAccess(link.token, link.deps, new Date('2027-02-16T10:00:00Z'))).toEqual({ outcome: 'unavailable', reason: 'expired' });
    expect(link.w.stored).toBe(false);
  });

  it('follows the database expiry, so a paid extension keeps the link working past 14 days', async () => {
    const extended = await world({ dispatchedAt: '2027-02-01T10:00:00Z', expiresAt: '2027-05-15T10:00:00Z' });
    expect(await openDownloadAccess(extended.token, extended.deps, new Date('2027-04-01T10:00:00Z'))).toEqual({ outcome: 'redirect', url: MASV });
    expect(await describeDownloadAccess(extended.token, extended.deps, new Date('2027-05-15T10:00:01Z'))).toBe('expired');
  });

  it('never expires a link that was not sent yet', () => {
    expect(linkAvailableUntil({ dispatchedAt: null, expiresAt: null })).toBeNull();
  });
});

describe('delivery email with the tracked page', () => {
  it('emails the ORVELL page instead of MASV and keeps the sealed link', async () => {
    let sentUrl = '';
    let erased = false;
    const deps: DeliveryEmailDeps = {
      load: async () => ({ id: ID, orderId: 'o', status: 'dispatched', emailSentAt: null, attempts: 0 }),
      openLink: async () => MASV,
      send: async (_id, url) => { sentUrl = url; return 'sent'; },
      recordAttempt: async () => undefined,
      markSent: async () => undefined,
      eraseLink: async () => { erased = true; },
      alert: async () => undefined,
      markGaveUp: async () => undefined,
      trackedLink: async () => 'https://orvellstudio.com/d/abc',
    };
    expect(await attemptDeliveryEmail(ID, deps)).toBe('sent');
    expect(sentUrl).toBe('https://orvellstudio.com/d/abc');
    expect(erased).toBe(false);
    await expect(attemptDeliveryEmail(ID, { ...deps, trackedLink: async () => null })).rejects.toThrow('tracked_link_unavailable');
  });
});
