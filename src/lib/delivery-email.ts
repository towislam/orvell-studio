// Rules for sending the delivery email and trying again when it fails. Pure: the database, the email sender
// and the stored link are passed in, so the rules can be tested without sending anything.
//
// The production engine hands the download link over once and then forgets it, so the website alone is
// responsible for getting this email out. Nothing here stores or logs the address or any message text:
// a failure is recorded as a short code only.

/** How many times one delivery email is tried in total. The background run's retry setting uses the same number. */
export const DELIVERY_EMAIL_MAX_ATTEMPTS = 12;
/** The owner is told once when this many attempts in a row have failed, while the website keeps trying. */
export const DELIVERY_EMAIL_ALERT_AFTER = 3;

export type DeliveryEmailOutcome = 'sent' | 'already_sent' | 'not_needed' | 'suppressed';
export type DeliveryEmailAlert = 'suppressed' | 'still_failing' | 'gave_up';

export interface DeliveryEmailState {
  id: string;
  orderId: string;
  status: string;
  emailSentAt: string | null;
  attempts: number;
}

export interface DeliveryEmailDeps {
  load(deliveryId: string): Promise<DeliveryEmailState | null>;
  /** The stored link, decrypted, or null when there is none or it cannot be opened. */
  openLink(deliveryId: string): Promise<string | null>;
  /** Sends the email under the delivery's own key, so a repeat of a send that already went out is not sent twice. */
  send(deliveryId: string, downloadUrl: string): Promise<'sent' | 'suppressed'>;
  recordAttempt(deliveryId: string, attempts: number, failure: string): Promise<void>;
  /** Must throw when the sent time could not be saved. */
  markSent(deliveryId: string, attempts: number): Promise<void>;
  eraseLink(deliveryId: string): Promise<void>;
  /**
   * The tracked ORVELL download page for this delivery (/d/<token>), prepared so it works before the email is
   * opened. When given, the email carries this address instead of MASV's, and the sealed MASV link is kept
   * (encrypted) for the page until the delivery is superseded or the page's keep period ends.
   */
  trackedLink?(deliveryId: string): Promise<string | null>;
  alert(kind: DeliveryEmailAlert, state: DeliveryEmailState, attempts: number): Promise<unknown>;
  markGaveUp(deliveryId: string): Promise<void>;
}

/** A failed attempt. Its message is the short code and nothing else. */
export class DeliveryEmailFailure extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'DeliveryEmailFailure';
  }
}

const SAFE_CODE = /^[a-z0-9_]{1,60}$/;

/** A short code for why an attempt failed. Never the error's message, which could carry an address. */
export function deliveryEmailFailureCode(error: unknown): string {
  if (error instanceof DeliveryEmailFailure) return error.code;
  if (error && typeof error === 'object') {
    const { code, status } = error as { code?: unknown; status?: unknown };
    if (typeof code === 'string' && SAFE_CODE.test(code)) return code;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599) return `http_${status}`;
  }
  return 'send_failed';
}

const quietly = async (work: () => Promise<unknown>) => {
  try { await work(); } catch { /* recording a failure must never hide the failure itself */ }
};

/**
 * One attempt at the delivery email. Returns when nothing more should be tried; throws a DeliveryEmailFailure
 * when the attempt failed and should be tried again later.
 */
export async function attemptDeliveryEmail(deliveryId: string, deps: DeliveryEmailDeps): Promise<DeliveryEmailOutcome> {
  let state: DeliveryEmailState | null;
  try {
    state = await deps.load(deliveryId);
  } catch (error) {
    throw new DeliveryEmailFailure(error instanceof DeliveryEmailFailure ? error.code : 'lookup_failed');
  }
  if (!state) return 'not_needed';
  if (state.emailSentAt) return 'already_sent';
  // Never after the photographs have been downloaded, and never for a delivery that was not sent by MASV.
  if (state.status !== 'dispatched') return 'not_needed';

  const attempts = state.attempts + 1;
  let result: 'sent' | 'suppressed';
  try {
    const masvUrl = await deps.openLink(deliveryId);
    if (!masvUrl) throw new DeliveryEmailFailure('link_unavailable');
    const tracked = deps.trackedLink ? await deps.trackedLink(deliveryId) : null;
    if (deps.trackedLink && !tracked) throw new DeliveryEmailFailure('tracked_link_unavailable');
    result = await deps.send(deliveryId, tracked ?? masvUrl);
    // If the email went out but its sent time cannot be saved, the link is kept and the next attempt repeats
    // the send under the same key, which the email service recognises and does not deliver a second time.
    if (result === 'sent') {
      try { await deps.markSent(deliveryId, attempts); } catch { throw new DeliveryEmailFailure('status_not_saved'); }
    }
  } catch (error) {
    const code = deliveryEmailFailureCode(error);
    await quietly(() => deps.recordAttempt(deliveryId, attempts, code));
    if (attempts === DELIVERY_EMAIL_ALERT_AFTER) await quietly(() => deps.alert('still_failing', state, attempts));
    throw new DeliveryEmailFailure(code);
  }

  if (result === 'suppressed') {
    // The customer's address no longer accepts our emails; trying again cannot help.
    await quietly(() => deps.recordAttempt(deliveryId, attempts, 'recipient_suppressed'));
    await quietly(() => deps.alert('suppressed', state, attempts));
    return 'suppressed';
  }
  // Without the tracked page nothing will open the link again, so it is erased at once.
  if (!deps.trackedLink) await quietly(() => deps.eraseLink(deliveryId));
  return 'sent';
}

/** Every attempt failed: the delivery is marked so the admin screen shows it, and the owner is told once. */
export async function giveUpDeliveryEmail(deliveryId: string, deps: DeliveryEmailDeps): Promise<'gave_up' | 'not_needed'> {
  const state = await deps.load(deliveryId);
  if (!state || state.emailSentAt || state.status !== 'dispatched') return 'not_needed';
  await deps.markGaveUp(deliveryId);
  await quietly(() => deps.alert('gave_up', state, state.attempts));
  return 'gave_up';
}

/** What the owner is told. None of these claims the production engine will send or retry the email. */
export function deliveryEmailAlertText(kind: DeliveryEmailAlert | 'not_queued', attempts: number): { title: string; detail: string } {
  switch (kind) {
    case 'suppressed':
      return { title: 'A delivery email could not be sent', detail: 'The download link was received, but the customer’s address no longer accepts our emails, so the delivery email was not sent. Please contact the customer another way.' };
    case 'still_failing':
      return { title: 'A delivery email keeps failing', detail: `The download link was received and is stored safely, but the delivery email to the customer has failed ${attempts} times. The website keeps trying by itself, up to ${DELIVERY_EMAIL_MAX_ATTEMPTS} times in total, and will tell you if it gives up. The production engine does not send or retry this email.` };
    case 'gave_up':
      return { title: 'A delivery email was not sent', detail: `The delivery email to the customer failed ${attempts} times and the website has stopped trying. The customer has not received their download link from us, and the production engine does not send or retry this email. Please contact the customer directly.` };
    case 'not_queued':
      return { title: 'A delivery email could not be sent', detail: 'The download link was received and is stored safely, but the delivery email to the customer did not go out and the website could not set up its automatic retries. The production engine does not send or retry this email, so please contact the customer directly.' };
  }
}
