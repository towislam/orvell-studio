import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { AdminError, AdminHeading, AdminNotFound, PaymentBadge } from '@/components/admin-ui';
import { useOrderUpdate } from '@/hooks/use-order-update';
import { ordersQuery, type OrderRow } from '@/lib/admin-queries';
import { nextStatus, statusTimestamps, workflowLabels, workflowStatuses } from '@/lib/order-workflow';

export const Route = createFileRoute('/_authenticated/admin/projects')({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(ordersQuery());
  },
  head: () => ({ meta: [{ title: 'Photo Projects | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Projects,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

function Projects() {
  const { data: orders } = useSuspenseQuery(ordersQuery());
  const update = useOrderUpdate('Project moved to the next stage.');

  function advance(order: OrderRow) {
    const next = nextStatus(order.workflow_status);
    if (next) update.mutate({ id: order.id, changes: { workflow_status: next, ...statusTimestamps(order, next, new Date().toISOString()) } });
  }

  return (
    <>
      <AdminHeading eyebrow="Workflow" title="Photo Projects" />
      <p className="admin-lead">Every order by its current stage. Payment is shown on each project; move a project forward one stage at a time, or open it to set any stage.</p>
      {orders.length === 0 ? (
        <div className="admin-empty"><h2>No projects yet.</h2><p>Projects appear here as soon as an order is recorded.</p></div>
      ) : (
        <div className="admin-board" role="list" aria-label="Projects by workflow stage">
          {workflowStatuses.map((status, index) => {
            const column = orders.filter((order) => order.workflow_status === status);
            const next = nextStatus(status);
            return (
              <section key={status} className="admin-board-column" role="listitem" aria-label={`${workflowLabels[status]}, ${column.length}`}>
                <header><span className="admin-step-number">{String(index + 1).padStart(2, '0')}</span><h2>{workflowLabels[status]}</h2><span className="admin-board-count">{column.length}</span></header>
                {column.length === 0 ? <p className="admin-muted">Nothing at this stage.</p> : column.map((order) => (
                  <article key={order.id} className="admin-card">
                    <Link to="/admin/orders/$orderId" params={{ orderId: order.id }} className="admin-ref">{order.order_reference}</Link>
                    <p>{order.photographer?.business_name ?? 'Unknown photographer'}</p>
                    <p className="admin-muted">{order.package_name} · {order.photograph_count.toLocaleString('en-GB')} photographs</p>
                    <PaymentBadge status={order.payment_status} />
                    {next && <Button variant="outline" size="sm" disabled={update.isPending} onClick={() => advance(order)} aria-label={`Move ${order.order_reference} to ${workflowLabels[next]}`}>Move to {workflowLabels[next]}</Button>}
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
