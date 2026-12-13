import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { AdminError, AdminHeading, AdminNotFound, formatDate, PaymentBadge, WorkflowBadge } from '@/components/admin-ui';
import { ordersQuery } from '@/lib/admin-queries';
import { formatPence, summariseOrders, workflowLabels, workflowStatuses } from '@/lib/order-workflow';

export const Route = createFileRoute('/_authenticated/admin/')({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(ordersQuery());
  },
  head: () => ({ meta: [{ title: 'Overview | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Overview,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

function Overview() {
  const { data: orders } = useSuspenseQuery(ordersQuery());
  const summary = summariseOrders(orders);
  const stats = [
    { label: 'Total orders', value: String(summary.total), note: 'Every order on record' },
    { label: 'Active projects', value: String(summary.active), note: 'Not yet marked completed' },
    { label: 'Completed projects', value: String(summary.completed), note: 'Marked completed' },
    { label: 'Total paid revenue', value: formatPence(summary.paidRevenuePence), note: 'Orders marked paid only' },
  ];
  const busiest = Math.max(1, ...workflowStatuses.map((status) => summary.byStatus[status]));

  return (
    <>
      <AdminHeading eyebrow="Dashboard" title="Overview" />
      <dl className="admin-stats">
        {stats.map((stat) => (
          <div key={stat.label} className="admin-stat"><dt>{stat.label}</dt><dd>{stat.value}</dd><p>{stat.note}</p></div>
        ))}
      </dl>
      <div className="admin-columns">
        <section className="admin-panel" aria-labelledby="pipeline-heading">
          <h2 id="pipeline-heading">Workflow</h2>
          <ul className="admin-pipeline">
            {workflowStatuses.map((status) => (
              <li key={status}>
                <Link to="/admin/orders" search={{ status }}>
                  <span>{workflowLabels[status]}</span>
                  <span className="admin-pipeline-bar" aria-hidden="true"><span style={{ width: `${(summary.byStatus[status] / busiest) * 100}%` }} /></span>
                  <strong>{summary.byStatus[status]}</strong>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section className="admin-panel" aria-labelledby="recent-heading">
          <div className="admin-panel-head"><h2 id="recent-heading">Recent orders</h2><Link to="/admin/orders" className="admin-side-link">View all</Link></div>
          {orders.length === 0 ? (
            <p className="admin-muted">No orders yet. Add a photographer, then create the first order from the Orders page.</p>
          ) : (
            <ul className="admin-recent">
              {orders.slice(0, 6).map((order) => (
                <li key={order.id}>
                  <div><Link to="/admin/orders/$orderId" params={{ orderId: order.id }} className="admin-ref">{order.order_reference}</Link><p>{order.photographer?.business_name ?? 'Unknown photographer'} · {formatDate(order.created_at)}</p></div>
                  <div className="admin-badges"><WorkflowBadge status={order.workflow_status} /><PaymentBadge status={order.payment_status} /></div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
