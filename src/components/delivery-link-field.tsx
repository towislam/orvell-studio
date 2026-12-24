import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/components/admin-ui';
import { getDeliveryLinks } from '@/lib/admin-delivery-link.functions';
import type { OrderDeliveryLink } from '@/lib/order-delivery-link';

export const deliveryLinkMessages: Record<Exclude<OrderDeliveryLink['state'], 'ready'>, string> = {
  none: 'Added automatically once the photographs are sent.',
  preparing: 'The photographs are sent. The link appears once the delivery email is ready.',
  expired: 'This link has expired.',
};

/** The customer's own download page, filled in by the website. Kept under the deliveries key so a decision refreshes it. */
export function useDeliveryLinks(orderId?: string) {
  const load = useServerFn(getDeliveryLinks);
  return useQuery({ queryKey: ['admin', 'deliveries', 'links', orderId ?? 'all'], queryFn: () => load({ data: orderId ? { orderId } : {} }) });
}

export function DeliveryLinkField({ orderId }: { orderId: string }) {
  const links = useDeliveryLinks(orderId);
  const link: OrderDeliveryLink = links.data?.[orderId] ?? { state: 'none' };
  const url = link.state === 'ready' ? link.url : '';
  const message = links.isPending ? 'Loading…' : links.isError ? 'The link could not be loaded. Please refresh the page.' : link.state === 'ready' ? `The same link the customer has.${link.availableUntil ? ` Available until ${formatDate(link.availableUntil)}.` : ''}` : deliveryLinkMessages[link.state];

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied.');
    } catch {
      toast.error('The link could not be copied. Select it in the box instead.');
    }
  }

  return (
    <div className="form-field form-wide">
      <label htmlFor="delivery_link">Final delivery link</label>
      <input id="delivery_link" type="text" readOnly value={url} placeholder="Not available" aria-describedby="delivery_link_help" onFocus={(event) => event.currentTarget.select()} />
      <p id="delivery_link_help" className="admin-muted">{message}</p>
      {url && (
        <div className="admin-head-actions">
          <Button asChild variant="outline" className="studio-button"><a href={url} target="_blank" rel="noopener noreferrer">Open</a></Button>
          <Button type="button" variant="outline" className="studio-button" onClick={() => void copy()}>Copy</Button>
        </div>
      )}
    </div>
  );
}
