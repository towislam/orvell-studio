import { describe, expect, it } from 'vitest';
import { orderEmailKey, sendOrderEmails, uploadEmailData, type OrderEmailDeps, type OrderEmailKind, type OrderForEmail } from '@/lib/order-emails';
import { uploadLinkFor } from '@/lib/upload-portal';

const ORDER_ID = '22222222-2222-4222-8222-222222222222';

function setup(overrides: Partial<OrderForEmail> = {}) {
  const order: OrderForEmail = {
    id: ORDER_ID,
    orderReference: 'ORV-2026-0002',
    packageName: 'SIGNATURE',
    photographCount: 800,
    amountPence: 32000,
    currency: 'gbp',
    stylePreferences: '',
    uploadLink: 'https://portal.example/upload',
    paidThroughStripe: true,
    customer: { name: 'Emma Clarke', businessName: 'Emma Clarke Photography', email: 'emma@example.com', phone: null },
    sentAt: { confirmation: null, admin: null, upload: null },
    ...overrides,
  };
  const sent: OrderEmailKind[] = [];
  const deps: OrderEmailDeps = {
    loadOrder: async () => order,
    adminNotificationsEnabled: async () => false,
    send: async (kind) => { sent.push(kind); return 'sent'; },
    markSent: async (kind) => { order.sentAt[kind] = '2026-12-19T23:00:00.000Z'; },
  };
  return { order, sent, deps };
}

describe('customer upload instructions email', () => {
  it('is sent once for a paid order that has an upload link, with the order reference, package and link', async () => {
    const { deps, sent, order } = setup();
    expect(await sendOrderEmails(ORDER_ID, ['upload'], deps)).toEqual({ upload: { outcome: 'sent' } });
    expect(await sendOrderEmails(ORDER_ID, ['upload'], deps)).toEqual({ upload: { outcome: 'already_sent' } });
    expect(sent).toEqual(['upload']);
    expect(uploadEmailData(order)).toMatchObject({ orderReference: 'ORV-2026-0002', packageName: 'SIGNATURE', uploadUrl: 'https://portal.example/upload' });
    expect(orderEmailKey('upload', ORDER_ID)).toBe(`upload-instructions-${ORDER_ID}`);
  });

  it('is never sent without a working upload link, and never for an unpaid order', async () => {
    const noLink = setup({ uploadLink: null });
    expect(await sendOrderEmails(ORDER_ID, ['upload'], noLink.deps)).toEqual({ upload: { outcome: 'no_upload_link' } });
    const unpaid = setup({ paidThroughStripe: false });
    expect(await sendOrderEmails(ORDER_ID, ['upload'], unpaid.deps)).toEqual({ upload: { outcome: 'not_eligible' } });
    expect([...noLink.sent, ...unpaid.sent]).toEqual([]);
  });

  it('does not depend on the admin notification switch and does not hold back the confirmation', async () => {
    const { deps, sent } = setup({ uploadLink: null });
    const results = await sendOrderEmails(ORDER_ID, ['confirmation', 'admin', 'upload'], deps);
    expect(results).toEqual({ confirmation: { outcome: 'sent' }, admin: { outcome: 'switched_off' }, upload: { outcome: 'no_upload_link' } });
    expect(sent).toEqual(['confirmation']);
  });

  it("uses the order's own link first, then the portal, and only secure links", () => {
    expect(uploadLinkFor('https://order.example/a', 'https://portal.example')).toBe('https://order.example/a');
    expect(uploadLinkFor(null, 'https://portal.example')).toBe('https://portal.example');
    expect(uploadLinkFor('http://insecure.example', null)).toBeNull();
    expect(uploadLinkFor(null, null)).toBeNull();
    expect(uploadLinkFor(null, 'not a link')).toBeNull();
  });
});
