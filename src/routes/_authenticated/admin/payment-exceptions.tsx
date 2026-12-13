import { createFileRoute, Link } from '@tanstack/react-router';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { AdminError, AdminHeading, AdminNotFound, formatDate } from '@/components/admin-ui';
import { reprocessPaymentException, setPaymentExceptionStatus } from '@/lib/admin-payment-exceptions.functions';
import { paymentExceptionsQuery } from '@/lib/admin-queries';
import { formatPence } from '@/lib/order-workflow';
import { exceptionReasonLabel, exceptionStatusLabels, exceptionStatusTone, isExceptionStatus, reprocessMessage } from '@/lib/payment-exceptions';

export const Route = createFileRoute('/_authenticated/admin/payment-exceptions')({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(paymentExceptionsQuery());
  },
  head: () => ({ meta: [{ title: 'Payment Exceptions | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: PaymentExceptions,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

function PaymentExceptions() {
  const { data: exceptions } = useSuspenseQuery(paymentExceptionsQuery());
  const queryClient = useQueryClient();
  const reprocessFn = useServerFn(reprocessPaymentException);
  const statusFn = useServerFn(setPaymentExceptionStatus);
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin', 'payment-exceptions'], refetchType: 'all' }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'orders'], refetchType: 'all' }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'photographers'], refetchType: 'all' }),
    ]);
  };
  const reprocess = useMutation({
    mutationFn: (id: string) => reprocessFn({ data: { id } }),
    onSuccess: async (result) => {
      await refresh();
      const message = reprocessMessage(result.outcome);
      if (message.ok) toast.success(message.text);
      else toast.error(message.text);
    },
    onError: () => toast.error('The payment could not be reprocessed. Please try again.'),
  });
  const setStatus = useMutation({
    mutationFn: (input: { id: string; status: 'dismissed' | 'open' }) => statusFn({ data: input }),
    onSuccess: async (_result, input) => {
      await refresh();
      toast.success(input.status === 'dismissed' ? 'Marked as handled by hand.' : 'Reopened.');
    },
    onError: () => toast.error('The change could not be saved. Please try again.'),
  });
  const busy = reprocess.isPending || setStatus.isPending;
  const open = exceptions.filter((item) => item.status === 'open').length;

  return (
    <>
      <AdminHeading eyebrow="Money" title="Payment Exceptions" />
      <p className="admin-lead">Payments that Stripe confirms were paid but that could not become an order automatically. Nothing here is a refund: the customer has paid, so each one needs an order or a decision.</p>
      <p className="admin-count" role="status">{open} {open === 1 ? 'payment needs' : 'payments need'} attention · {exceptions.length} recorded in total</p>
      {exceptions.length === 0 ? (
        <div className="admin-empty"><h2>No payment exceptions.</h2><p>Every paid Stripe payment received so far has become an order, or none has arrived yet.</p></div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Recorded</th><th>Stripe references</th><th>Amount and package</th><th>Reason</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {exceptions.map((item) => {
                const status = isExceptionStatus(item.status) ? item.status : 'open';
                return (
                  <tr key={item.id}>
                    <td>{formatDate(item.created_at, true)}<span className="admin-sub">{item.attempts} {item.attempts === 1 ? 'attempt' : 'attempts'}{item.livemode ? '' : ' · Test mode'}</span></td>
                    <td><span className="admin-code">{item.stripe_session_id}</span><span className="admin-sub admin-code">{item.stripe_event_id}</span></td>
                    <td>{item.amount_pence === null ? '—' : formatPence(item.amount_pence, item.currency ?? 'gbp')}<span className="admin-sub">{item.currency ? item.currency.toUpperCase() : 'Currency unknown'} · {item.package_name ?? 'Package not identified'}</span></td>
                    <td className="admin-wrap">{exceptionReasonLabel(item.failure_reason)}</td>
                    <td>
                      <span className="admin-badge" data-tone={exceptionStatusTone[status]}>{exceptionStatusLabels[status]}</span>
                      {item.order && <span className="admin-sub"><Link to="/admin/orders/$orderId" params={{ orderId: item.order.id }} className="admin-ref">{item.order.order_reference}</Link></span>}
                    </td>
                    <td className="admin-actions">
                      {status === 'open' && <Button variant="ghost" size="sm" disabled={busy} aria-label={`Reprocess ${item.stripe_session_id}`} onClick={() => reprocess.mutate(item.id)}>Reprocess</Button>}
                      {status === 'open' && <Button variant="ghost" size="sm" disabled={busy} aria-label={`Mark ${item.stripe_session_id} as handled`} onClick={() => setStatus.mutate({ id: item.id, status: 'dismissed' })}>Mark Handled</Button>}
                      {status === 'dismissed' && <Button variant="ghost" size="sm" disabled={busy} aria-label={`Reopen ${item.stripe_session_id}`} onClick={() => setStatus.mutate({ id: item.id, status: 'open' })}>Reopen</Button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="admin-section admin-panel">
        <h2>How to resolve one</h2>
        <p className="admin-muted"><strong>Reprocess</strong> asks Stripe about the payment again and creates the order if everything now matches. It can never create a second order for the same payment.</p>
        <p className="admin-muted"><strong>Mark Handled</strong> is for payments you have dealt with yourself, for example by adding the order by hand or refunding it in Stripe. It only changes the status here.</p>
      </div>
    </>
  );
}
