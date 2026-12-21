import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { AdminError, AdminHeading, AdminNotFound, formatDate, PendingList } from '@/components/admin-ui';
import { useOrderUpdate } from '@/hooks/use-order-update';
import { ordersQuery } from '@/lib/admin-queries';
import { editablePaymentStatuses, formatPence, isPaymentStatus, paymentLabels, paymentStatuses, paymentTotals, type PaymentStatus } from '@/lib/order-workflow';

type PaymentsSearch = { status?: PaymentStatus };

export const Route = createFileRoute('/_authenticated/admin/payments')({
  validateSearch: (search: Record<string, unknown>): PaymentsSearch => {
    const status = search['status'];
    return isPaymentStatus(status) ? { status } : {};
  },
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(ordersQuery());
  },
  head: () => ({ meta: [{ title: 'Payments | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Payments,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

function Payments() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: orders } = useSuspenseQuery(ordersQuery());
  const totals = paymentTotals(orders);
  const visible = search.status ? orders.filter((order) => order.payment_status === search.status) : orders;
  const update = useOrderUpdate('Payment status updated.');

  return (
    <>
      <AdminHeading eyebrow="Money" title="Payments" />
      <dl className="admin-stats">
        {paymentStatuses.map((status) => (
          <div key={status} className="admin-stat"><dt>{paymentLabels[status]}</dt><dd>{formatPence(totals[status].pence)}</dd><p>{totals[status].count} {totals[status].count === 1 ? 'order' : 'orders'}</p></div>
        ))}
      </dl>
      <div className="admin-filters admin-filters-single">
        <div className="form-field"><label htmlFor="payment-filter">Payment status</label><select id="payment-filter" value={search.status ?? ''} onChange={(event) => void navigate({ to: '.', search: isPaymentStatus(event.target.value) ? { status: event.target.value } : {}, replace: true })}><option value="">All payments</option>{paymentStatuses.map((status) => <option key={status} value={status}>{paymentLabels[status]}</option>)}</select></div>
      </div>
      <p className="admin-count" role="status">{visible.length} of {orders.length} {orders.length === 1 ? 'order' : 'orders'}</p>
      {visible.length === 0 ? (
        <div className="admin-empty"><h2>{orders.length === 0 ? 'No payments recorded yet.' : 'No orders with this payment status.'}</h2><p>Payment details come from the orders you record.</p></div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Order</th><th>Photographer</th><th>Amount</th><th>Status</th><th>Stripe reference</th><th>Order date</th></tr></thead>
            <tbody>
              {visible.map((order) => (
                <tr key={order.id}>
                  <td><Link to="/admin/orders/$orderId" params={{ orderId: order.id }} className="admin-ref">{order.order_reference}</Link></td>
                  <td>{order.photographer?.business_name ?? '—'}</td>
                  <td>{formatPence(order.amount_pence, order.currency)}</td>
                  <td>
                    <select className="admin-inline-select" aria-label={`Payment status for ${order.order_reference}`} value={order.payment_status} disabled={update.isPending || (order.payment_status as string) === 'waived_test'} onChange={(event) => { if (isPaymentStatus(event.target.value)) update.mutate({ id: order.id, changes: { payment_status: event.target.value } }); }}>
                      {((order.payment_status as string) === 'waived_test' ? paymentStatuses : editablePaymentStatuses).map((status) => <option key={status} value={status}>{paymentLabels[status]}</option>)}
                    </select>
                  </td>
                  <td>{order.stripe_payment_reference ?? '—'}</td>
                  <td>{formatDate(order.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="admin-section">
        <PendingList items={[
          { title: 'Automatic payment recording from Stripe', detail: 'Stripe is not connected to this workspace. Payment status and the Stripe reference are entered by you on each order.' },
          { title: 'Refunds and receipts', detail: 'Refunds are made in Stripe and then marked here by hand.' },
        ]} />
      </div>
    </>
  );
}
