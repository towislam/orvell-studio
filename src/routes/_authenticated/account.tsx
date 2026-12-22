import { createFileRoute, Link, redirect, useNavigate, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { formatDate, PaymentBadge, WorkflowBadge, WorkflowSteps } from '@/components/admin-ui';
import { PageHeading } from '@/components/studio-layout';
import { AiObjectionControl } from '@/components/ai-objection-control';
import { supabase } from '@/integrations/supabase/client';
import { accountQuery, type AccountOrder } from '@/lib/account-queries';
import { formatPence } from '@/lib/order-workflow';

// A photographer's private page. Administrators are sent to their own workspace instead.
export const Route = createFileRoute('/_authenticated/account')({
  beforeLoad: async ({ context }) => {
    const { data } = await supabase.rpc('has_role', { _user_id: context.user.id, _role: 'admin' });
    if (data === true) throw redirect({ to: '/admin' });
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(accountQuery(context.user.id)),
  head: () => ({ meta: [{ title: 'Your Orders | ORVELL Studio' }, { name: 'description', content: 'Your ORVELL Studio orders, payments and project progress.' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Account,
  errorComponent: AccountError,
  notFoundComponent: () => <main><PageHeading eyebrow="Your account" title="Page not found" description="This page does not exist." /></main>,
});

function AccountError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <main>
      <PageHeading eyebrow="Your account" title="Your orders could not be loaded" description="Please try again in a moment." />
      <section className="section"><Button variant="outline" className="studio-button" onClick={() => { void router.invalidate(); reset(); }}>Try Again</Button></section>
    </main>
  );
}

function Account() {
  const { user } = Route.useRouteContext();
  const { data } = useSuspenseQuery(accountQuery(user.id));
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: '/auth', replace: true });
  }

  return (
    <main>
      <PageHeading eyebrow={data.photographer?.business_name || 'Your account'} title="Your orders" description={`Signed in as ${user.email ?? 'your account'}. Only you and ORVELL Studio can see this page.`} />
      <section className="section">
        {data.orders.length === 0 ? (
          <div className="admin-empty"><h2>No orders yet.</h2><p>Orders paid with this email address appear here automatically.</p></div>
        ) : (
          <div className="admin-stack">{data.orders.map((order) => <OrderCard key={order.id} order={order} />)}</div>
        )}
        <div className="admin-head-actions mt-10">
          <Button asChild className="studio-button"><Link to="/services">Order another gallery</Link></Button>
          <Button variant="outline" className="studio-button" onClick={handleSignOut}>Sign Out</Button>
        </div>
      </section>
    </main>
  );
}

function OrderCard({ order }: { order: AccountOrder }) {
  const headingId = `order-${order.id}`;
  return (
    <article className="admin-panel" aria-labelledby={headingId}>
      <div className="admin-panel-head"><h2 id={headingId}>{order.order_reference}</h2><div className="admin-badges"><WorkflowBadge status={order.workflow_status} /><PaymentBadge status={order.payment_status} /></div></div>
      <WorkflowSteps status={order.workflow_status} />
      <dl className="admin-facts">
        <div><dt>Package</dt><dd>{order.package_name}</dd></div>
        <div><dt>Photographs</dt><dd>{order.photograph_count.toLocaleString('en-GB')}</dd></div>
        <div><dt>Amount</dt><dd>{formatPence(order.amount_pence, order.currency)}</dd></div>
        <div><dt>Ordered</dt><dd>{formatDate(order.created_at)}</dd></div>
        <div><dt>Files received</dt><dd>{formatDate(order.upload_received_at)}</dd></div>
        <div><dt>Delivered</dt><dd>{formatDate(order.delivered_at)}</dd></div>
        {order.download_available_until && <div><dt>Download available until</dt><dd>{formatDate(order.download_available_until)}</dd></div>}
      </dl>
      <AiObjectionControl orderId={order.id} />
      {order.workflow_status === 'awaiting_file_upload' && (
        <p className="admin-gap">
          {order.masv_upload_link?.startsWith('https://')
            ? <a href={order.masv_upload_link} target="_blank" rel="noopener noreferrer" className="text-link">Upload your photographs</a>
            : <span className="admin-muted">Your upload instructions are sent to you by email.</span>}
        </p>
      )}
      {order.delivered_at && <p className="admin-muted admin-gap">Your gallery was sent through MASV to your email address. Check your inbox for the download link.</p>}
    </article>
  );
}
