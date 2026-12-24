import { linkAvailableUntil } from '@/lib/download-access';

// The customer's own download page (/d/<token>), shown to administrators. Pure rules; the database, the signing
// secret and the expiry lookup are passed in. Nothing here records an open or erases a stored link.

export type OrderDeliveryLink =
  | { state: 'none' }
  | { state: 'preparing' }
  | { state: 'expired' }
  | { state: 'ready'; url: string; availableUntil: string | null };

export type SentDelivery = { id: string; orderId: string; status: string; dispatchedAt: string | null; hasLink: boolean; accessTokenHash: string | null };

export type DeliveryLinkDeps = {
  origin: string;
  now: Date;
  token(deliveryId: string): Promise<string | null>;
  hash(token: string): Promise<string>;
  expiry(orderId: string, dispatchedAt: string | null): Promise<string | null>;
};

/** The newest sent delivery of every order. Versions that were replaced, rejected or never sent are left out. */
export function newestSentDeliveries(deliveries: readonly SentDelivery[]): Map<string, SentDelivery> {
  const newest = new Map<string, SentDelivery>();
  for (const delivery of deliveries) {
    if ((delivery.status !== 'dispatched' && delivery.status !== 'downloaded') || !delivery.dispatchedAt) continue;
    const seen = newest.get(delivery.orderId);
    if (!seen?.dispatchedAt || Date.parse(delivery.dispatchedAt) > Date.parse(seen.dispatchedAt)) newest.set(delivery.orderId, delivery);
  }
  return newest;
}

/** The same address the customer received by email, or why there is none to show. */
export async function resolveDeliveryLink(delivery: SentDelivery | undefined, deps: DeliveryLinkDeps): Promise<OrderDeliveryLink> {
  if (!delivery) return { state: 'none' };
  // An expiry that cannot be read falls back to the studio's retention period; nothing is erased either way.
  const expiresAt = await deps.expiry(delivery.orderId, delivery.dispatchedAt).catch(() => null);
  const until = linkAvailableUntil({ dispatchedAt: delivery.dispatchedAt, expiresAt });
  if (until && deps.now.getTime() > until.getTime()) return { state: 'expired' };
  // The page answers only to a token whose hash was stored when the delivery email was prepared.
  if (!delivery.accessTokenHash) return { state: 'preparing' };
  if (!delivery.hasLink) return { state: 'expired' };
  const token = await deps.token(delivery.id);
  if (!token || (await deps.hash(token)) !== delivery.accessTokenHash) return { state: 'preparing' };
  return { state: 'ready', url: `${deps.origin}/d/${token}`, availableUntil: until ? until.toISOString() : null };
}
