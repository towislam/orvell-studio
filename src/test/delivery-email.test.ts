import { describe, expect, it } from 'vitest';
import { DELIVERY_EMAIL_ALERT_AFTER, DELIVERY_EMAIL_MAX_ATTEMPTS, DeliveryEmailFailure, attemptDeliveryEmail, deliveryEmailAlertText, deliveryEmailFailureCode, giveUpDeliveryEmail, type DeliveryEmailAlert, type DeliveryEmailDeps } from '@/lib/delivery-email';

const ID = '11111111-1111-4111-8111-111111111111';
const URL = 'https://dl.massive.io/download/secret-token-abc';

/** A pretend database and email service. The email service delivers one email per key, as the real one does. */
function world(overrides: Partial<{ status: string; link: string | null; sendFails: number; sendError: unknown; saveFails: number; suppressed: boolean }> = {}) {
  const row = { status: overrides.status ?? 'dispatched', emailSentAt: null as string | null, attempts: 0, lastError: null as string | null, failedAt: null as string | null };
  const w = { row, link: overrides.link === undefined ? URL : overrides.link, delivered: 0, sendCalls: 0, keys: new Set<string>(), alerts: [] as DeliveryEmailAlert[], sendFails: overrides.sendFails ?? 0, saveFails: overrides.saveFails ?? 0 };
  const deps: DeliveryEmailDeps = {
    load: async () => ({ id: ID, orderId: 'order-1', status: row.status, emailSentAt: row.emailSentAt, attempts: row.attempts }),
    openLink: async () => w.link,
    send: async (deliveryId) => {
      w.sendCalls += 1;
      if (overrides.suppressed) return 'suppressed';
      if (w.sendFails > 0) { w.sendFails -= 1; throw overrides.sendError ?? new Error(`could not send ${URL}`); }
      const key = `delivery-sent-${deliveryId}`;
      if (!w.keys.has(key)) { w.keys.add(key); w.delivered += 1; }
      return 'sent';
    },
    recordAttempt: async (_id, attempts, failure) => { row.attempts = attempts; row.lastError = failure; },
    markSent: async (_id, attempts) => {
      if (w.saveFails > 0) { w.saveFails -= 1; throw new Error('database unavailable'); }
      row.emailSentAt = 'now'; row.attempts = attempts; row.lastError = null;
    },
    eraseLink: async () => { w.link = null; },
    alert: async (kind) => { w.alerts.push(kind); },
    markGaveUp: async () => { row.failedAt = 'now'; },
  };
  return { w, deps };
}

describe('delivery email retries', () => {
  it('sends once, records the time and removes the stored link', async () => {
    const { w, deps } = world();
    expect(await attemptDeliveryEmail(ID, deps)).toBe('sent');
    expect(w.delivered).toBe(1);
    expect(w.row).toMatchObject({ emailSentAt: 'now', attempts: 1, lastError: null });
    expect(w.link).toBeNull();
    expect(w.alerts).toEqual([]);
  });

  it('does nothing for a delivery already emailed, already downloaded or not dispatched', async () => {
    const sent = world();
    sent.w.row.emailSentAt = 'earlier';
    expect(await attemptDeliveryEmail(ID, sent.deps)).toBe('already_sent');
    for (const status of ['downloaded', 'approved', 'staged']) {
      const other = world({ status });
      expect(await attemptDeliveryEmail(ID, other.deps)).toBe('not_needed');
      expect(other.w.sendCalls).toBe(0);
    }
    expect(sent.w.sendCalls).toBe(0);
  });

  it('records a failed attempt as a count and a short code, keeps the link, and asks to be tried again', async () => {
    const { w, deps } = world({ sendFails: 1 });
    const failure = await attemptDeliveryEmail(ID, deps).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(DeliveryEmailFailure);
    expect((failure as Error).message).toBe('send_failed');
    expect(w.row).toMatchObject({ emailSentAt: null, attempts: 1, lastError: 'send_failed' });
    expect(w.link).toBe(URL);
    // The next attempt succeeds and the email is delivered once.
    expect(await attemptDeliveryEmail(ID, deps)).toBe('sent');
    expect(w.delivered).toBe(1);
    expect(w.row).toMatchObject({ emailSentAt: 'now', attempts: 2, lastError: null });
  });

  it('never stores or reports the download address or an error message', async () => {
    const { w, deps } = world({ sendFails: 5 });
    for (let i = 0; i < 5; i += 1) {
      const failure = await attemptDeliveryEmail(ID, deps).catch((error: unknown) => error);
      expect(JSON.stringify({ message: (failure as Error).message, row: w.row })).not.toContain('massive');
    }
    expect(deliveryEmailFailureCode(new Error(URL))).toBe('send_failed');
    expect(deliveryEmailFailureCode({ code: `bad code ${URL}` })).toBe('send_failed');
    expect(deliveryEmailFailureCode({ code: 'domain_not_verified', status: 403 })).toBe('domain_not_verified');
    expect(deliveryEmailFailureCode({ code: null, status: 429 })).toBe('http_429');
  });

  it('does not deliver a second email when the first went out but its sent time could not be saved', async () => {
    const { w, deps } = world({ saveFails: 1 });
    const failure = await attemptDeliveryEmail(ID, deps).catch((error: unknown) => error);
    expect((failure as Error).message).toBe('status_not_saved');
    expect(w.delivered).toBe(1);
    expect(w.link).toBe(URL);
    expect(w.row.emailSentAt).toBeNull();
    expect(await attemptDeliveryEmail(ID, deps)).toBe('sent');
    expect(w.sendCalls).toBe(2);
    expect(w.delivered).toBe(1);
    expect(w.row.emailSentAt).toBe('now');
    expect(w.link).toBeNull();
  });

  it('alerts the owner once when attempts keep failing, and once more when the website gives up', async () => {
    const { w, deps } = world({ sendFails: DELIVERY_EMAIL_MAX_ATTEMPTS });
    for (let i = 0; i < DELIVERY_EMAIL_MAX_ATTEMPTS; i += 1) await attemptDeliveryEmail(ID, deps).catch(() => undefined);
    expect(w.row.attempts).toBe(DELIVERY_EMAIL_MAX_ATTEMPTS);
    expect(w.alerts).toEqual(['still_failing']);
    expect(DELIVERY_EMAIL_ALERT_AFTER).toBe(3);
    expect(await giveUpDeliveryEmail(ID, deps)).toBe('gave_up');
    expect(w.row.failedAt).toBe('now');
    expect(w.alerts).toEqual(['still_failing', 'gave_up']);
    expect(w.link).toBe(URL);
  });

  it('does not report giving up on a delivery that was emailed or downloaded in the meantime', async () => {
    const { w, deps } = world();
    w.row.emailSentAt = 'earlier';
    expect(await giveUpDeliveryEmail(ID, deps)).toBe('not_needed');
    expect(w.alerts).toEqual([]);
  });

  it('stops without retrying when the address no longer accepts our emails or the link is gone', async () => {
    const blocked = world({ suppressed: true });
    expect(await attemptDeliveryEmail(ID, blocked.deps)).toBe('suppressed');
    expect(blocked.w.row).toMatchObject({ emailSentAt: null, lastError: 'recipient_suppressed' });
    expect(blocked.w.alerts).toEqual(['suppressed']);
    const gone = world({ link: null });
    const failure = await attemptDeliveryEmail(ID, gone.deps).catch((error: unknown) => error);
    expect((failure as Error).message).toBe('link_unavailable');
    expect(gone.w.sendCalls).toBe(0);
  });

  it('never tells the owner that the production engine will retry the email', () => {
    for (const kind of ['suppressed', 'still_failing', 'gave_up', 'not_queued'] as const) {
      const { title, detail } = deliveryEmailAlertText(kind, 3);
      expect(`${title} ${detail}`).not.toMatch(/tried again when the production engine|engine (will|repeats)/i);
    }
    expect(deliveryEmailAlertText('still_failing', 3).detail).toContain('The website keeps trying by itself');
    expect(deliveryEmailAlertText('gave_up', 12).detail).toContain('does not send or retry this email');
  });
});
