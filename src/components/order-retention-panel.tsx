import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/components/admin-ui';
import { getOrderRetention, recordAdminRetentionEvent } from '@/lib/admin-retention.functions';

const kindLabels: Record<string, string> = {
  dispute: 'Stripe dispute',
  refund: 'Stripe refund',
  storage_extension: 'Paid storage extension',
  cancelled: 'Order cancelled',
  cancellation_withdrawn: 'Cancellation withdrawn',
  hold_placed: 'Retention hold placed',
  hold_released: 'Retention hold released',
};

const protectionLabels: Record<string, string> = { dispute: 'payment disputed', hold: 'retention hold', refund: 'refund under review', correction: 'correction requested', storage_extension: 'paid storage extension', retention_period: 'within its retention period', delivery_issue: 'delivery email not sent yet' };

/**
 * What the production engine is told about keeping this order's files, and the full history behind it.
 * Cancellation and holds are recorded here as new events; refunds, disputes and extensions arrive from Stripe.
 * Nothing on this panel deletes anything: the engine only ever holds an order longer because of these facts.
 */
export function OrderRetentionPanel({ orderId }: { orderId: string }) {
  const queryClient = useQueryClient();
  const loadFn = useServerFn(getOrderRetention);
  const recordFn = useServerFn(recordAdminRetentionEvent);
  const [note, setNote] = useState('');
  const query = useQuery({ queryKey: ['admin', 'order-retention', orderId], queryFn: () => loadFn({ data: { orderId } }) });
  const record = useMutation({
    mutationFn: (action: 'cancelled' | 'cancellation_withdrawn' | 'hold_placed' | 'hold_released') => recordFn({ data: { orderId, action, note } }),
    onSuccess: async () => {
      setNote('');
      toast.success('Recorded. The production engine receives it with the next order update.');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'order-retention', orderId] });
    },
    onError: () => toast.error('Not recorded. Please try again.'),
  });

  if (query.isLoading) return <section className="admin-panel"><h2>Retention</h2><p className="admin-muted">Loading…</p></section>;
  if (query.isError || !query.data) return <section className="admin-panel"><h2>Retention</h2><p className="admin-muted">Retention details are not available yet.</p></section>;
  const { facts, events } = query.data;
  const protections = [
    facts.dispute && 'payment disputed',
    facts.refund_in_progress && 'refund needs review',
    facts.correction_requested && 'correction requested',
    facts.retention_hold && 'retention hold',
    facts.cancelled_at && `cancelled ${formatDate(facts.cancelled_at)}`,
  ].filter(Boolean) as string[];
  const working = record.isPending || note.trim().length < 3;

  return (
    <section className="admin-panel" aria-labelledby="retention-heading">
      <h2 id="retention-heading">Retention</h2>
      <p>{protections.length ? `Protected from storage clean-up: ${protections.join(', ')}.` : 'No protection recorded on the website.'}</p>
      {facts.storage_extended_until && <p>Storage extended until {formatDate(facts.storage_extended_until)}.</p>}
      <div className="form-field form-wide"><label htmlFor="retention-note">Reason (required, kept in the history)</label><input id="retention-note" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></div>
      <div className="admin-head-actions">
        {facts.retention_hold
          ? <Button variant="outline" size="sm" disabled={working} onClick={() => record.mutate('hold_released')}>Release hold</Button>
          : <Button variant="outline" size="sm" disabled={working} onClick={() => record.mutate('hold_placed')}>Place retention hold</Button>}
        {facts.cancelled_at
          ? <Button variant="outline" size="sm" disabled={working} onClick={() => record.mutate('cancellation_withdrawn')}>Withdraw cancellation</Button>
          : <Button variant="outline" size="sm" disabled={working} onClick={() => record.mutate('cancelled')}>Mark order cancelled</Button>}
      </div>
      {query.data.links.length > 0 && (
        <ul className="admin-connections" aria-label="Download links">
          {query.data.links.map((link) => (
            <li key={link.version}>Delivery v{link.version}: {link.linkStored ? `link kept${link.expiresAt ? ` until ${formatDate(link.expiresAt)}` : ''}` : 'link erased'}{link.protection ? `; protected from clean-up (${protectionLabels[link.protection] ?? link.protection})` : ''}</li>
          ))}
        </ul>
      )}
      {events.length > 0 && (
        <ul className="admin-connections">
          {events.map((event) => (
            <li key={event.event_id}>{formatDate(event.occurred_at)}: {kindLabels[event.kind] ?? event.kind}{event.status ? ` (${event.status})` : ''}{event.note ? ` — ${event.note}` : ''}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
