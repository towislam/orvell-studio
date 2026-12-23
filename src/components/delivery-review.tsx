import { useServerFn } from '@tanstack/react-start';
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/components/admin-ui';
import { decideOrderDelivery } from '@/lib/admin-delivery.functions';
import { getOrderRetention } from '@/lib/admin-retention.functions';
import { deliveriesQuery } from '@/lib/admin-queries';
import { asDeliveryStatus, deliveryLabels, deliveryTones } from '@/lib/delivery-status';

const messages: Record<string, string> = {
  approved: 'Delivery approved. The production engine releases it on its next check.',
  rejected: 'Delivery rejected. Nothing was released.',
  not_found: 'This delivery could not be found.',
  not_staged: 'This delivery has already been decided or replaced by a newer version.',
  not_active: 'This delivery has already been sent, rejected or replaced.',
  recipient_changed: 'The photographer’s email has changed since this delivery was prepared, so it cannot be approved. A new version is needed.',
  order_cancelled: 'This order is cancelled, so it cannot be approved or sent. Withdraw the cancellation under Retention first.',
  signing_unavailable: 'The approval signing key is missing, so nothing was approved.',
};

/** The owner's quality check: the newest version of an order, with Approve and Reject while a decision is open. */
export function DeliveryReview({ orderId }: { orderId: string }) {
  const retentionFn = useServerFn(getOrderRetention);
  const retention = useQuery({ queryKey: ['admin', 'order-retention', orderId], queryFn: () => retentionFn({ data: { orderId } }) });
  const cancelled = Boolean(retention.data?.facts.cancelled_at);
  const queryClient = useQueryClient();
  const { data: deliveries } = useSuspenseQuery(deliveriesQuery(orderId));
  const decide = useServerFn(decideOrderDelivery);
  const [mode, setMode] = useState<'idle' | 'approve' | 'reject'>('idle');
  const [reason, setReason] = useState('');
  const current = deliveries[0];

  const decision = useMutation({
    mutationFn: (input: { deliveryId: string; decision: 'approve' | 'reject'; reason: string }) => decide({ data: input }),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'deliveries'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'orders'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'notes', orderId], refetchType: 'all' }),
      ]);
      setMode('idle');
      setReason('');
      const message = messages[result.outcome] ?? 'The decision could not be saved. Nothing was released.';
      if (result.outcome === 'approved' || result.outcome === 'rejected') toast.success(message);
      else toast.error(message);
    },
    onError: () => toast.error('The decision could not be saved. Nothing was released; please try again.'),
  });

  return (
    <section className="admin-panel" aria-labelledby="qc-heading">
      <h2 id="qc-heading">Quality control and delivery</h2>
      {!current ? <p className="admin-muted">No finished delivery has been handed in for this order yet.</p> : (
        <>
          <p className="admin-gap"><span className="admin-badge" data-tone={deliveryTones[asDeliveryStatus(current.status)]}>{deliveryLabels[asDeliveryStatus(current.status)]}</span></p>
          <dl className="admin-facts">
            <div><dt>Version</dt><dd>{current.delivery_version}</dd></div>
            <div><dt>Photographs</dt><dd>{current.photo_count.toLocaleString('en-GB')}</dd></div>
            <div><dt>Will be sent to</dt><dd>{current.recipient_email}</dd></div>
            <div><dt>Handed in</dt><dd>{formatDate(current.staged_at, true)}</dd></div>
            <div><dt>File list check</dt><dd title={current.manifest_checksum}>{current.manifest_checksum.slice(0, 12)}…</dd></div>
            {current.approved_at && <div><dt>Approved</dt><dd>{formatDate(current.approved_at, true)}</dd></div>}
            {current.rejected_at && <div><dt>Rejected</dt><dd>{formatDate(current.rejected_at, true)}</dd></div>}
            {current.dispatched_at && <div><dt>Sent by MASV</dt><dd>{formatDate(current.dispatched_at, true)}</dd></div>}
            {current.dispatched_at && <div><dt>Delivery email</dt><dd>{current.download_email_sent_at ? `Sent ${formatDate(current.download_email_sent_at, true)}` : current.download_email_failed_at ? `Not sent after ${current.download_email_attempts} attempts. The website has stopped trying; please contact the customer.` : current.download_email_last_error === 'recipient_suppressed' ? 'Not sent: the customer’s address no longer accepts our emails' : current.download_link_received_at ? (current.download_email_attempts > 0 ? `Not sent yet: ${current.download_email_attempts} failed ${current.download_email_attempts === 1 ? 'attempt' : 'attempts'}, the website is still trying` : 'Download link received, email being sent') : 'Waiting for the download link'}</dd></div>}
            {current.downloaded_at && <div><dt>Downloaded</dt><dd>{formatDate(current.downloaded_at, true)}</dd></div>}
          </dl>
          {current.rejection_reason && <p className="admin-muted admin-gap">Reason given: {current.rejection_reason}</p>}

          {cancelled && <p className="admin-muted admin-gap" role="status"><strong>Order cancelled.</strong> It cannot be approved or sent until the cancellation is withdrawn under Retention.</p>}
          {current.status === 'staged' && mode === 'idle' && (
            <div className="admin-head-actions admin-gap">
              <Button type="button" className="studio-button" disabled={cancelled} onClick={() => setMode('approve')}>Approve</Button>
              <Button type="button" variant="outline" className="studio-button" onClick={() => setMode('reject')}>Reject</Button>
            </div>
          )}
          {current.status === 'approved' && mode === 'idle' && (
            <div className="admin-gap">
              <p className="admin-muted">Approved and waiting to be sent. You can still withdraw the approval until it is sent.</p>
              <Button type="button" variant="outline" className="studio-button mt-4" onClick={() => setMode('reject')}>Withdraw approval</Button>
            </div>
          )}
          {mode === 'approve' && (
            <div className="admin-gap" role="group" aria-label="Confirm approval">
              <p>Release version {current.delivery_version} ({current.photo_count.toLocaleString('en-GB')} photographs) to {current.recipient_email}?</p>
              <div className="admin-head-actions mt-4">
                <Button type="button" className="studio-button" disabled={decision.isPending} onClick={() => decision.mutate({ deliveryId: current.id, decision: 'approve', reason: '' })}>{decision.isPending ? 'Approving…' : 'Confirm approval'}</Button>
                <Button type="button" variant="ghost" disabled={decision.isPending} onClick={() => setMode('idle')}>Cancel</Button>
              </div>
            </div>
          )}
          {mode === 'reject' && (
            <form className="admin-note-form admin-gap" onSubmit={(event) => { event.preventDefault(); decision.mutate({ deliveryId: current.id, decision: 'reject', reason: reason.trim() }); }}>
              <div className="form-field"><label htmlFor="reject-reason">What needs correcting?</label><p id="reject-help" className="admin-muted">Write the photo number and the problem, one per line. Only those photos are changed. A remark without a photo number redoes the whole gallery.</p><textarea id="reject-reason" aria-describedby="reject-help" rows={6} placeholder={'GB_0001, GB_0006: eyes closed\nGB_0078: too pink\nEV_0012: too dark'} maxLength={2000} required value={reason} onChange={(event) => setReason(event.target.value)} /></div>
              <div className="admin-head-actions">
                <Button type="submit" variant="outline" className="studio-button" disabled={decision.isPending}>{decision.isPending ? 'Rejecting…' : 'Confirm rejection'}</Button>
                <Button type="button" variant="ghost" disabled={decision.isPending} onClick={() => setMode('idle')}>Cancel</Button>
              </div>
            </form>
          )}

          {deliveries.length > 1 && (
            <>
              <p className="eyebrow text-olive admin-gap">Earlier versions</p>
              <ul className="admin-connections">
                {deliveries.slice(1).map((item) => (
                  <li key={item.id}><div><p className="admin-pending-title">{item.delivery_version}</p><p className="admin-muted">Handed in {formatDate(item.staged_at, true)}{item.rejection_reason ? ` · ${item.rejection_reason}` : ''}</p></div><span className="admin-badge" data-tone={deliveryTones[asDeliveryStatus(item.status)]}>{deliveryLabels[asDeliveryStatus(item.status)]}</span></li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
