import { describe, expect, it } from 'vitest';
import { downloadAccessToken, hashAccessToken } from '@/lib/download-link';
import { newestSentDeliveries, resolveDeliveryLink, type DeliveryLinkDeps, type SentDelivery } from '@/lib/order-delivery-link';

const SECRET = 'test-only-secret-not-used-anywhere-real';
const ID = '11111111-1111-4111-8111-111111111111';
const ORDER = '33333333-3333-4333-8333-333333333333';

const deps = (over: Partial<DeliveryLinkDeps> = {}): DeliveryLinkDeps => ({
  origin: 'https://orvellstudio.com',
  now: new Date('2027-02-10T10:00:00Z'),
  token: (id) => downloadAccessToken(SECRET, id),
  hash: hashAccessToken,
  expiry: async () => '2027-02-15T10:00:00.000Z',
  ...over,
});
async function sent(over: Partial<SentDelivery> = {}): Promise<SentDelivery> {
  return { id: ID, orderId: ORDER, status: 'dispatched', dispatchedAt: '2027-02-01T10:00:00Z', hasLink: true, accessTokenHash: await hashAccessToken(await downloadAccessToken(SECRET, ID)), ...over };
}

describe('delivery link shown to administrators', () => {
  it('is the same page address the customer was emailed', async () => {
    expect(await resolveDeliveryLink(await sent(), deps())).toEqual({ state: 'ready', url: `https://orvellstudio.com/d/${await downloadAccessToken(SECRET, ID)}`, availableUntil: '2027-02-15T10:00:00.000Z' });
  });

  it('shows no address before sending, before the email is prepared, or without the right key', async () => {
    expect(await resolveDeliveryLink(undefined, deps())).toEqual({ state: 'none' });
    expect(await resolveDeliveryLink(await sent({ accessTokenHash: null }), deps())).toEqual({ state: 'preparing' });
    expect(await resolveDeliveryLink(await sent(), deps({ token: async () => null }))).toEqual({ state: 'preparing' });
    expect(await resolveDeliveryLink(await sent(), deps({ token: (id) => downloadAccessToken('another-key', id) }))).toEqual({ state: 'preparing' });
  });

  it('says expired past the last day or once the stored link was erased', async () => {
    expect(await resolveDeliveryLink(await sent(), deps({ now: new Date('2027-02-15T10:00:01Z') }))).toEqual({ state: 'expired' });
    expect(await resolveDeliveryLink(await sent({ hasLink: false }), deps())).toEqual({ state: 'expired' });
  });

  it('falls back to the retention period when the expiry cannot be read', async () => {
    const failing = { expiry: async () => { throw new Error('down'); } };
    expect(await resolveDeliveryLink(await sent(), deps(failing))).toMatchObject({ state: 'ready' });
    expect(await resolveDeliveryLink(await sent(), deps({ ...failing, now: new Date('2027-02-16T10:00:00Z') }))).toEqual({ state: 'expired' });
  });

  it('uses only the newest version that was really sent', async () => {
    const old = await sent({ id: 'old' });
    const fresh = await sent({ id: 'fresh', status: 'downloaded', dispatchedAt: '2027-02-05T10:00:00Z' });
    const replaced = await sent({ id: 'replaced', status: 'superseded', dispatchedAt: '2027-02-09T10:00:00Z' });
    const waiting = await sent({ id: 'waiting', status: 'staged', dispatchedAt: null });
    expect(newestSentDeliveries([waiting, replaced, old, fresh]).get(ORDER)?.id).toBe('fresh');
    expect(newestSentDeliveries([waiting, replaced]).size).toBe(0);
  });
});
