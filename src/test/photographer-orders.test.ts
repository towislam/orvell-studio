import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ issue: vi.fn(async () => ({ outcome: 'sent' })), alert: vi.fn(async () => 'sent'), emails: vi.fn(async () => {}), account: vi.fn(async () => {}) }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { rpc: async () => ({ data: 'order-1', error: null }) } }));
vi.mock('@/lib/notifications.server', () => ({ alertOwner: calls.alert, ensurePhotographerAccount: calls.account }));
vi.mock('@/lib/order-emails.server', () => ({ sendOrderEmailsFor: calls.emails }));
vi.mock('@/lib/upload-invitations.server', () => ({ issueInvitationForOrder: calls.issue }));
vi.mock('@/lib/terms-acceptance.server', () => ({ recordTermsAcceptanceForOrder: async () => {} }));

import { invitationHeld, photographerOrdersOpen } from '@/lib/photographer-orders';
import { processCheckoutSession } from '@/lib/stripe-webhook';
import { createWebhookDeps } from '@/lib/stripe-webhook.server';

const dropdown = (value: string) => [{ key: 'ordertype', type: 'dropdown', dropdown: { value } }];
async function pay(customFields: unknown[]) {
  const deps = { ...createWebhookDeps(),
    retrieveCheckoutSession: async () => ({ id: 'cs_live_1', livemode: true, mode: 'payment', payment_status: 'paid', amount_total: 32000, currency: 'gbp', payment_link: 'plink_1', payment_intent: 'pi_1', customer_details: { email: 'a@example.com', name: 'A' }, custom_fields: customFields }),
    livePaymentLinkUrl: async () => 'https://buy.stripe.com/bJe7sKahWfQ97j66i51Fe02' };
  return processCheckoutSession({ eventId: 'evt_1', eventType: 'checkout.session.completed', sessionId: 'cs_live_1', livemode: true, eventCreated: 1_800_000_000 }, deps);
}

describe('photographer orders are paused (Gate A)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is paused now', () => expect(photographerOrdersOpen).toBe(false));

  it('saves a photographer payment but sends no upload invitation, and tells the owner', async () => {
    expect((await pay(dropdown('photographer'))).outcome).toBe('order_created');
    expect(calls.emails).toHaveBeenCalledTimes(1);
    expect(calls.issue).not.toHaveBeenCalled();
    expect(calls.alert).toHaveBeenCalledTimes(1);
  });

  it('leaves a direct order exactly as before', async () => {
    expect((await pay(dropdown('direct'))).outcome).toBe('order_created');
    expect(calls.emails).toHaveBeenCalledTimes(1);
    expect(calls.account).toHaveBeenCalledTimes(1);
    expect(calls.issue).toHaveBeenCalledWith('order-1', 'order_created', null);
    expect(calls.alert).not.toHaveBeenCalled();
  });

  it('invites a direct-only checkout, which has no order-type question', async () => {
    expect((await pay([])).outcome).toBe('order_created');
    expect(calls.issue).toHaveBeenCalledWith('order-1', 'order_created', null);
    expect(calls.alert).not.toHaveBeenCalled();
  });

  it('holds an order whose type was asked but not clearly answered', async () => {
    await pay(dropdown('other'));
    expect(calls.issue).not.toHaveBeenCalled();
    expect(calls.alert).toHaveBeenCalledTimes(1);
  });

  it('invites everyone again once photographer orders are open', () => {
    expect(invitationHeld('photographer', true)).toBe(false);
    expect(invitationHeld(null, true)).toBe(false);
  });
});
