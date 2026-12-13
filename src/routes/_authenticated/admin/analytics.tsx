import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { AdminError, AdminHeading, AdminNotFound, PendingList } from '@/components/admin-ui';
import { ordersQuery } from '@/lib/admin-queries';
import { averageTurnaroundDays, formatPence, monthlyTotals, packageTotals, paymentLabels, paymentStatuses, paymentTotals, summariseOrders } from '@/lib/order-workflow';

export const Route = createFileRoute('/_authenticated/admin/analytics')({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(ordersQuery());
  },
  head: () => ({ meta: [{ title: 'Analytics | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Analytics,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

const monthName = (month: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));

function Bars({ rows }: { rows: { label: string; value: number; display: string }[] }) {
  const largest = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className="admin-bars">
      {rows.map((row) => (
        <li key={row.label}><span>{row.label}</span><span className="admin-pipeline-bar" aria-hidden="true"><span style={{ width: `${(row.value / largest) * 100}%` }} /></span><strong>{row.display}</strong></li>
      ))}
    </ul>
  );
}

function Analytics() {
  const { data: orders } = useSuspenseQuery(ordersQuery());
  const summary = summariseOrders(orders);
  const months = monthlyTotals(orders);
  const byPackage = packageTotals(orders);
  const payments = paymentTotals(orders);
  const turnaround = averageTurnaroundDays(orders);
  const paidCount = payments.paid.count;
  const stats = [
    { label: 'Paid revenue', value: formatPence(summary.paidRevenuePence), note: 'Orders marked paid only' },
    { label: 'Average paid order', value: paidCount ? formatPence(Math.round(summary.paidRevenuePence / paidCount)) : '—', note: paidCount ? `Across ${paidCount} paid ${paidCount === 1 ? 'order' : 'orders'}` : 'No paid orders yet' },
    { label: 'Orders', value: String(summary.total), note: `${summary.active} active, ${summary.completed} completed` },
    { label: 'Average turnaround', value: turnaround === null ? '—' : `${turnaround.toFixed(1)} days`, note: turnaround === null ? 'No delivered projects yet' : 'Files received to delivered' },
  ];

  return (
    <>
      <AdminHeading eyebrow="Insight" title="Analytics" />
      <p className="admin-lead">Calculated from the orders recorded in this workspace. Nothing here is estimated.</p>
      <dl className="admin-stats">{stats.map((stat) => <div key={stat.label} className="admin-stat"><dt>{stat.label}</dt><dd>{stat.value}</dd><p>{stat.note}</p></div>)}</dl>
      {orders.length === 0 ? (
        <div className="admin-empty"><h2>No figures yet.</h2><p>Charts appear once the first order is recorded.</p></div>
      ) : (
        <div className="admin-columns">
          <section className="admin-panel" aria-labelledby="revenue-heading"><h2 id="revenue-heading">Paid revenue by month</h2><Bars rows={months.map((row) => ({ label: monthName(row.month), value: row.paidPence, display: formatPence(row.paidPence) }))} /></section>
          <section className="admin-panel" aria-labelledby="orders-month-heading"><h2 id="orders-month-heading">Orders by month</h2><Bars rows={months.map((row) => ({ label: monthName(row.month), value: row.orders, display: String(row.orders) }))} /></section>
          <section className="admin-panel" aria-labelledby="package-heading"><h2 id="package-heading">Orders by package</h2><Bars rows={byPackage.map((row) => ({ label: row.name, value: row.orders, display: String(row.orders) }))} /></section>
          <section className="admin-panel" aria-labelledby="payment-heading"><h2 id="payment-heading">Orders by payment status</h2><Bars rows={paymentStatuses.map((status) => ({ label: paymentLabels[status], value: payments[status].count, display: String(payments[status].count) }))} /></section>
        </div>
      )}
      <div className="admin-section">
        <PendingList items={[
          { title: 'Website visitor figures', detail: 'Visits and page views are not shown in this workspace yet.' },
          { title: 'Stripe figures', detail: 'Fees, payouts and refunds from Stripe are not included because Stripe is not connected.' },
        ]} />
      </div>
    </>
  );
}
