import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/email-templates/send-email', () => ({ sendTemplateEmail: async (name: string) => { h.emails.push(name); return { sent: true }; } }));

import { alertOwner, notifyNewEnquiry, tellOwner } from '@/lib/notifications.server';
import { adminEmailData, type OrderForEmail } from '@/lib/order-emails';
import { newOrderMessage } from '@/lib/telegram';
import { sendTelegram } from '@/lib/telegram.server';

const order: OrderForEmail = {
  id: 'o1', orderReference: 'ORV-2026-0100', packageName: 'CLASSIC', photographCount: 500, amountPence: 20000, currency: 'GBP', stylePreferences: '', paidThroughStripe: true,
  customer: { name: 'Emma Clarke', businessName: 'Clarke Weddings', email: 'emma@example.com', phone: '07000 000000' }, sentAt: { confirmation: null, admin: null },
};
const enquiry = { name: 'Emma Clarke', business_name: '', email: 'emma@example.com', website: '', service: 'Colour', photo_count: null, message: 'Private words' };
let calls: { url: string; body: any }[];
let status: number;

beforeEach(() => {
  calls = []; status = 200; h.emails = [];
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'SECRET-TOKEN'); vi.stubEnv('TELEGRAM_CHAT_ID', '42');
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => { calls.push({ url, body: JSON.parse(init.body) }); if (status === 0) throw new Error(`failed ${url}`); return new Response('{}', { status }); });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the new order message', () => {
  it('shows the order and the customer’s details', () => {
    const { text, button } = newOrderMessage(adminEmailData(order));
    for (const part of ['New paid order', 'ORV-2026-0100', 'CLASSIC', '500', '£200.00', 'Emma Clarke', 'Clarke Weddings', 'emma@example.com', '07000 000000']) expect(text).toContain(part);
    expect(button?.url).toBe('https://orvellstudio.com/admin/orders/o1');
  });
  it('names a free trial, leaves out what is missing and keeps each answer on one line', () => {
    const { text } = newOrderMessage(adminEmailData({ ...order, packageName: 'FREE TRIAL', customer: { name: 'Emma\nPaid: £9', businessName: 'Emma', email: 'e@example.com', phone: null } }));
    expect(text).toContain('New free trial');
    expect(text).toContain('Name: Emma Paid: £9');
    expect(text).not.toContain('Phone');
  });
});

describe('sending', () => {
  it('sends plain text to the one private chat, once per key', async () => {
    expect(await sendTelegram('k1', { text: '<b>Hi</b>' })).toBe(true);
    expect(await sendTelegram('k1', { text: 'again' })).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toMatchObject({ chat_id: '42', text: '<b>Hi</b>' });
    expect(calls[0]?.body.parse_mode).toBeUndefined();
  });
  it('emails routine news only when Telegram is not set up, refuses or is down, and never logs the token', async () => {
    const log = [vi.spyOn(console, 'error'), vi.spyOn(console, 'info')];
    await tellOwner('n1', 'News', 'Detail', '/admin', 'Open');
    expect(h.emails).toEqual([]);
    for (const bad of [403, 0]) { status = bad; await tellOwner(`n-${bad}`, 'News', 'Detail', '/admin', 'Open'); }
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    await tellOwner('n4', 'News', 'Detail', '/admin', 'Open');
    expect(h.emails).toHaveLength(3);
    expect(JSON.stringify(log.map((l) => l.mock.calls))).not.toContain('SECRET-TOKEN');
  });
  it('sends an alert both ways', async () => {
    await alertOwner('a1', 'A payment has been disputed', 'Detail', '/admin/orders', 'Open orders');
    expect(calls).toHaveLength(1);
    expect(h.emails).toEqual(['automation-alert']);
  });
  it('keeps the name, address and words of an enquiry off Telegram', async () => {
    await notifyNewEnquiry('e1', enquiry);
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls[0]?.body)).not.toMatch(/Emma|example\.com|Private words/);
    expect(h.emails).toEqual([]);
  });
});
