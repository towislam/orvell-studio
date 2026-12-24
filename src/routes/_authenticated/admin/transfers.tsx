import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { AdminError, AdminHeading, AdminNotFound, formatDate } from '@/components/admin-ui';
import { deliveryLinkMessages, useDeliveryLinks } from '@/components/delivery-link-field';
import { ordersQuery } from '@/lib/admin-queries';
import type { OrderDeliveryLink } from '@/lib/order-delivery-link';
import { transferLabels, transferState, type TransferState } from '@/lib/order-workflow';

export const Route = createFileRoute('/_authenticated/admin/transfers')({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(ordersQuery());
  },
  head: () => ({ meta: [{ title: 'File Transfers | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Transfers,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

const tone: Record<TransferState, string> = { waiting_for_files: 'wait', files_received: 'progress', delivered: 'done' };
const summary: TransferState[] = ['waiting_for_files', 'files_received', 'delivered'];

function DeliveryLink({ link, loading, failed }: { link: OrderDeliveryLink | undefined; loading: boolean; failed: boolean }) {
  if (link?.state === 'ready') return <a href={link.url} target="_blank" rel="noopener noreferrer" className="admin-ref">Open delivery</a>;
  if (loading || failed) return <span className="admin-muted">{loading ? 'Loading…' : 'Could not be loaded'}</span>;
  const state = link?.state ?? 'none';
  return <span className="admin-muted" title={deliveryLinkMessages[state]}>{state === 'expired' ? 'Expired' : state === 'preparing' ? 'Preparing' : 'Not sent yet'}</span>;
}

function Transfers() {
  const { data: orders } = useSuspenseQuery(ordersQuery());
  const links = useDeliveryLinks();
  const rows = orders.map((order) => ({ order, state: transferState(order) }));
  const count = (state: TransferState) => rows.filter((row) => row.state === state).length;

  return (
    <>
      <AdminHeading eyebrow="Files" title="File Transfers" />
      <p className="admin-lead">Where each order’s files are. The delivery link is added automatically once the photographs are sent; photographs are never stored in this workspace.</p>
      <dl className="admin-stats">
        {summary.map((state) => <div key={state} className="admin-stat"><dt>{transferLabels[state]}</dt><dd>{count(state)}</dd><p>{count(state) === 1 ? 'order' : 'orders'}</p></div>)}
      </dl>
      {rows.length === 0 ? (
        <div className="admin-empty"><h2>No transfers yet.</h2><p>Orders appear here with their delivery link.</p></div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Order</th><th>Photographer</th><th>Transfer status</th><th>Files received</th><th>Final delivery link</th><th>Delivered</th><th><span className="sr-only">Manage</span></th></tr></thead>
            <tbody>
              {rows.map(({ order, state }) => (
                <tr key={order.id}>
                  <td><Link to="/admin/orders/$orderId" params={{ orderId: order.id }} className="admin-ref">{order.order_reference}</Link></td>
                  <td>{order.photographer?.business_name ?? '—'}</td>
                  <td><span className="admin-badge" data-tone={tone[state]}>{transferLabels[state]}</span></td>
                  <td>{formatDate(order.upload_received_at)}</td>
                  <td><DeliveryLink link={links.data?.[order.id]} loading={links.isPending} failed={links.isError} /></td>
                  <td>{formatDate(order.delivered_at)}</td>
                  <td className="admin-actions"><Link to="/admin/orders/$orderId" params={{ orderId: order.id }} className="admin-side-link">Open order</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
