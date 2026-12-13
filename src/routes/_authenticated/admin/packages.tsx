import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { AdminError, AdminHeading, AdminNotFound, PendingList } from '@/components/admin-ui';
import { ordersQuery } from '@/lib/admin-queries';
import { formatPence, packageTotals } from '@/lib/order-workflow';
import { packageInclusions, packages, pricePerPhotographPence } from '@/lib/pricing-catalog';

export const Route = createFileRoute('/_authenticated/admin/packages')({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(ordersQuery());
  },
  head: () => ({ meta: [{ title: 'Packages | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Packages,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

function Packages() {
  const { data: orders } = useSuspenseQuery(ordersQuery());
  const totals = packageTotals(orders);
  const known = new Set<string>(packages.map((item) => item.name));
  const custom = totals.filter((entry) => !known.has(entry.name));

  return (
    <>
      <AdminHeading eyebrow="Catalogue" title="Packages" />
      <p className="admin-lead">The five packages shown on the website, at {formatPence(pricePerPhotographPence)} per final edited photograph, with the orders recorded against each.</p>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr><th>Package</th><th>Photographs</th><th>Price</th><th>Orders</th><th>Paid revenue</th><th>Website checkout</th></tr></thead>
          <tbody>
            {packages.map((item) => {
              const entry = totals.find((total) => total.name === item.name);
              return (
                <tr key={item.name}>
                  <td>{item.name}{item.recommended && <span className="admin-sub">Recommended on the website</span>}</td>
                  <td>{item.photographs.toLocaleString('en-GB')}</td>
                  <td>{formatPence(item.pricePence)}</td>
                  <td>{entry?.orders ?? 0}</td>
                  <td>{formatPence(entry?.paidPence ?? 0)}</td>
                  <td><a href={item.paymentUrl} target="_blank" rel="noopener noreferrer" className="admin-ref">Stripe payment link</a></td>
                </tr>
              );
            })}
            {custom.map((entry) => (
              <tr key={entry.name}><td>{entry.name}<span className="admin-sub">Custom order</span></td><td>—</td><td>—</td><td>{entry.orders}</td><td>{formatPence(entry.paidPence)}</td><td>—</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="admin-columns admin-section">
        <section className="admin-panel" aria-labelledby="inclusions-heading">
          <h2 id="inclusions-heading">Included in every package</h2>
          <ul className="admin-list">{packageInclusions.map((item) => <li key={item}>{item}</li>)}</ul>
        </section>
        <PendingList items={[
          { title: 'Editing packages here', detail: 'Names, quantities, prices and payment links are part of the website itself. Ask for a change and it will be updated everywhere at once.' },
          { title: 'Automatic link between checkout and orders', detail: 'A payment made through a Stripe link does not create an order here yet.' },
        ]} />
      </div>
    </>
  );
}
