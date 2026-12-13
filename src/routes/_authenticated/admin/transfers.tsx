import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { AdminError, AdminHeading, AdminNotFound, formatDate, PendingList } from '@/components/admin-ui';
import { ordersQuery } from '@/lib/admin-queries';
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

const tone: Record<TransferState, string> = { upload_link_needed: 'alert', waiting_for_files: 'wait', files_received: 'progress', delivery_link_added: 'progress', delivered: 'done' };
const summary: TransferState[] = ['upload_link_needed', 'waiting_for_files', 'files_received', 'delivered'];

function FileLink({ href, label }: { href: string | null; label: string }) {
  return href?.startsWith('https://') ? <a href={href} target="_blank" rel="noopener noreferrer" className="admin-ref">{label}</a> : <span className="admin-muted">Not set</span>;
}

function Transfers() {
  const { data: orders } = useSuspenseQuery(ordersQuery());
  const rows = orders.map((order) => ({ order, state: transferState(order) }));
  const count = (state: TransferState) => rows.filter((row) => row.state === state).length;

  return (
    <>
      <AdminHeading eyebrow="Files" title="File Transfers" />
      <p className="admin-lead">The upload and delivery links stored on each order. Only links are kept here; photographs are never stored in this workspace.</p>
      <dl className="admin-stats">
        {summary.map((state) => <div key={state} className="admin-stat"><dt>{transferLabels[state]}</dt><dd>{count(state)}</dd><p>{count(state) === 1 ? 'order' : 'orders'}</p></div>)}
      </dl>
      {rows.length === 0 ? (
        <div className="admin-empty"><h2>No transfers yet.</h2><p>Links added to an order appear here.</p></div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Order</th><th>Photographer</th><th>Transfer status</th><th>MASV upload link</th><th>Files received</th><th>Final delivery link</th><th>Delivered</th><th><span className="sr-only">Manage</span></th></tr></thead>
            <tbody>
              {rows.map(({ order, state }) => (
                <tr key={order.id}>
                  <td><Link to="/admin/orders/$orderId" params={{ orderId: order.id }} className="admin-ref">{order.order_reference}</Link></td>
                  <td>{order.photographer?.business_name ?? '—'}</td>
                  <td><span className="admin-badge" data-tone={tone[state]}>{transferLabels[state]}</span></td>
                  <td><FileLink href={order.masv_upload_link} label="Open upload" /></td>
                  <td>{formatDate(order.upload_received_at)}</td>
                  <td><FileLink href={order.delivery_link} label="Open delivery" /></td>
                  <td>{formatDate(order.delivered_at)}</td>
                  <td className="admin-actions"><Link to="/admin/orders/$orderId" params={{ orderId: order.id }} className="admin-side-link">Edit links</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="admin-section">
        <PendingList items={[
          { title: 'MASV connection', detail: 'MASV is not connected. Upload links are created in MASV and pasted into the order, and arrival of files is marked by changing the stage.' },
          { title: 'Sending links to photographers', detail: 'Links are not emailed from here yet; share them with the photographer yourself.' },
        ]} />
      </div>
    </>
  );
}
