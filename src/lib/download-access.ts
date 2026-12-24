/**
 * The tracked ORVELL download page (/d/<token>). Pure rules; the database and the sealed link are passed in.
 *
 * What it records, and what it does not:
 * - the FIRST time the customer opens their gallery from the page (and how many times), per delivery;
 * - never that the photographs were downloaded. Opening the page is not a completed download, it never changes
 *   the delivery's status, and it is never sent to the engine as a download confirmation.
 * The MASV address stays sealed (download-link.ts) and is used only on the server, to list the photographs and
 * to ask for one short-lived file address at a time. Both need a POST from the page's buttons, so email link
 * scanners that only fetch the page record nothing.
 */

export const ACCESS_TOKEN = /^[A-Za-z0-9_-]{43}$/;
/**
 * How long after dispatch the page keeps the sealed MASV link when the database's own expiry is not available:
 * 14 days, the studio's retention period. The database's expiry (download_link_expiry: the retention period after
 * the delivery was sent, plus every paid storage extension) always wins when it is known. MASV's own link may
 * expire earlier.
 */
export const DOWNLOAD_PAGE_KEEP_DAYS = 14;

export type AccessLink = {
  deliveryId: string;
  status: string;
  dispatchedAt: string | null;
  hasLink: boolean;
  /** The database's authoritative expiry for this delivery's link, including paid extensions; null if unknown. */
  expiresAt?: string | null;
};

/** When the customer can no longer use the link: the database's expiry, or dispatch + 14 days. */
export function linkAvailableUntil(link: Pick<AccessLink, 'dispatchedAt' | 'expiresAt'>): Date | null {
  if (link.expiresAt && Number.isFinite(Date.parse(link.expiresAt))) return new Date(link.expiresAt);
  if (!link.dispatchedAt || !Number.isFinite(Date.parse(link.dispatchedAt))) return null;
  return new Date(Date.parse(link.dispatchedAt) + DOWNLOAD_PAGE_KEEP_DAYS * 86_400_000);
}

export type DownloadAccessDeps = {
  hashToken(token: string): Promise<string>;
  findLink(tokenHash: string): Promise<AccessLink | null>;
  /** Sets first_opened_at once and counts every open. Never touches the delivery's status. */
  recordOpen(deliveryId: string, at: string): Promise<void>;
  openLink(deliveryId: string): Promise<string | null>;
  eraseLink(deliveryId: string): Promise<void>;
  /**
   * Why the stored link must be kept (the database's download_link_protection: dispute, hold, open refund,
   * unresolved correction, unsent email, storage extension), or null when it may be erased. When the answer
   * cannot be had it must say so with a reason, never null: an unknown is kept.
   */
  linkProtection(deliveryId: string): Promise<string | null>;
};

export type AccessResult =
  | { outcome: 'open'; url: string }
  | { outcome: 'not_found' }
  | { outcome: 'unavailable'; reason: 'superseded' | 'expired' | 'link_missing' };

/** What the page shows before the button is pressed. Records nothing. */
export async function describeDownloadAccess(token: string, deps: DownloadAccessDeps, now: Date): Promise<'ready' | 'not_found' | 'superseded' | 'expired'> {
  if (!ACCESS_TOKEN.test(token)) return 'not_found';
  const link = await deps.findLink(await deps.hashToken(token));
  if (!link) return 'not_found';
  if (link.status !== 'dispatched' && link.status !== 'downloaded') return 'superseded';
  if (!link.hasLink || isPastKeepPeriod(link, now)) return 'expired';
  return 'ready';
}

/** The gallery button: checks access, records the open and gives the server the MASV address (never the browser). */
export async function openDownloadAccess(token: string, deps: DownloadAccessDeps, now: Date, record = true): Promise<AccessResult> {
  if (!ACCESS_TOKEN.test(token)) return { outcome: 'not_found' };
  const link = await deps.findLink(await deps.hashToken(token));
  if (!link) return { outcome: 'not_found' };
  if (link.status !== 'dispatched' && link.status !== 'downloaded') {
    await eraseUnlessProtected(link, deps);
    return { outcome: 'unavailable', reason: 'superseded' };
  }
  if (isPastKeepPeriod(link, now)) {
    await eraseUnlessProtected(link, deps);
    return { outcome: 'unavailable', reason: 'expired' };
  }
  const url = link.hasLink ? await deps.openLink(link.deliveryId) : null;
  if (!url) return { outcome: 'unavailable', reason: 'link_missing' };
  if (record) await deps.recordOpen(link.deliveryId, now.toISOString());
  return { outcome: 'open', url };
}

function isPastKeepPeriod(link: AccessLink, now: Date): boolean {
  const until = linkAvailableUntil(link);
  return until !== null && now.getTime() > until.getTime();
}

/**
 * The page never hands out a superseded or expired link, but it erases the stored one only when the same rules
 * the daily cleanup uses allow it. A protected link stays sealed for the cleanup to erase once it is resolved.
 */
async function eraseUnlessProtected(link: AccessLink, deps: DownloadAccessDeps): Promise<void> {
  if (!link.hasLink) return;
  if ((await deps.linkProtection(link.deliveryId)) !== null) return;
  await deps.eraseLink(link.deliveryId);
}
