import { createFileRoute, Link } from '@tanstack/react-router';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { AdminError, AdminHeading, AdminNotFound, formatDate, PaymentBadge, WorkflowBadge } from '@/components/admin-ui';
import { supabase } from '@/integrations/supabase/client';
import { ordersQuery, photographersQuery, saveErrorMessage, type Photographer } from '@/lib/admin-queries';
import { editablePaymentStatuses, filterOrders, formatPence, isPaymentStatus, isWorkflowStatus, parsePoundsToPence, paymentLabels, paymentStatuses, workflowLabels, workflowStatuses, type PaymentStatus, type WorkflowStatus } from '@/lib/order-workflow';
import { packages } from '@/lib/pricing-catalog';

type OrdersSearch = { q?: string; status?: WorkflowStatus; payment?: PaymentStatus };

export const Route = createFileRoute('/_authenticated/admin/orders/')({
  validateSearch: (search: Record<string, unknown>): OrdersSearch => {
    const result: OrdersSearch = {};
    const q = search['q'];
    if (typeof q === 'string' && q.trim()) result.q = q.slice(0, 100);
    const status = search['status'];
    if (isWorkflowStatus(status)) result.status = status;
    const payment = search['payment'];
    if (isPaymentStatus(payment)) result.payment = payment;
    return result;
  },
  loader: async ({ context }) => {
    await Promise.all([context.queryClient.ensureQueryData(ordersQuery()), context.queryClient.ensureQueryData(photographersQuery())]);
  },
  head: () => ({ meta: [{ title: 'Orders | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Orders,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

function Orders() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: orders } = useSuspenseQuery(ordersQuery());
  const { data: photographers } = useSuspenseQuery(photographersQuery());
  const visible = filterOrders(orders, search);
  const filtered = Boolean(search.q || search.status || search.payment);

  function update(change: { q?: string; status?: string; payment?: string }) {
    const merged = { ...search, ...change };
    const next: OrdersSearch = {};
    if (merged.q) next.q = merged.q;
    if (isWorkflowStatus(merged.status)) next.status = merged.status;
    if (isPaymentStatus(merged.payment)) next.payment = merged.payment;
    void navigate({ to: '.', search: next, replace: true });
  }

  return (
    <>
      <AdminHeading eyebrow="Projects" title="Orders"><Link to="/admin/test-orders" className="admin-side-link">Owner test order</Link><NewOrder photographers={photographers} /></AdminHeading>
      <div className="admin-filters">
        <div className="form-field"><label htmlFor="order-search">Search</label><input id="order-search" type="search" placeholder="Reference, photographer or package" value={search.q ?? ''} onChange={(event) => update({ q: event.target.value })} /></div>
        <div className="form-field"><label htmlFor="order-status">Workflow stage</label><select id="order-status" value={search.status ?? ''} onChange={(event) => update({ status: event.target.value })}><option value="">All stages</option>{workflowStatuses.map((status) => <option key={status} value={status}>{workflowLabels[status]}</option>)}</select></div>
        <div className="form-field"><label htmlFor="order-payment">Payment</label><select id="order-payment" value={search.payment ?? ''} onChange={(event) => update({ payment: event.target.value })}><option value="">All payments</option>{paymentStatuses.map((status) => <option key={status} value={status}>{paymentLabels[status]}</option>)}</select></div>
      </div>
      <p className="admin-count" role="status">{visible.length} of {orders.length} {orders.length === 1 ? 'order' : 'orders'}{filtered && <> · <button type="button" className="underline underline-offset-4" onClick={() => void navigate({ to: '.', search: {}, replace: true })}>Clear filters</button></>}</p>
      {visible.length === 0 ? (
        <div className="admin-empty"><h2>{orders.length === 0 ? 'No orders yet.' : 'No orders match these filters.'}</h2><p>{orders.length === 0 ? 'Orders you create will appear here.' : 'Try a different search or clear the filters.'}</p></div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Reference</th><th>Photographer</th><th>Package</th><th>Amount</th><th>Payment</th><th>Workflow stage</th><th>Created</th></tr></thead>
            <tbody>
              {visible.map((order) => (
                <tr key={order.id}>
                  <td><Link to="/admin/orders/$orderId" params={{ orderId: order.id }} className="admin-ref">{order.order_reference}</Link></td>
                  <td>{order.photographer?.business_name ?? '—'}<span className="admin-sub">{order.photographer?.name}</span></td>
                  <td>{order.package_name}<span className="admin-sub">{order.photograph_count.toLocaleString('en-GB')} photographs</span></td>
                  <td>{formatPence(order.amount_pence, order.currency)}</td>
                  <td><PaymentBadge status={order.payment_status} /></td>
                  <td><WorkflowBadge status={order.workflow_status} /></td>
                  <td>{formatDate(order.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const CUSTOM = 'CUSTOM';

function NewOrder({ photographers }: { photographers: Photographer[] }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [packageName, setPackageName] = useState('');
  const [count, setCount] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');

  const create = useMutation({
    mutationFn: async (input: { photographer_id: string; package_name: string; photograph_count: number; amount_pence: number; payment_status: PaymentStatus; stripe_payment_reference: string | null }) => {
      const { data, error: insertError } = await supabase.from('orders').insert(input).select('order_reference').single();
      if (insertError) throw insertError;
      return data;
    },
    onSuccess: async (data) => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'orders'], refetchType: 'all' });
      toast.success(`Order ${data.order_reference} created.`);
      setOpen(false);
      setPackageName(''); setCount(''); setAmount(''); setError('');
    },
    onError: (mutationError) => setError(saveErrorMessage(mutationError)),
  });

  function choosePackage(name: string) {
    setPackageName(name);
    const item = packages.find((entry) => entry.name === name);
    if (item) { setCount(String(item.photographs)); setAmount((item.pricePence / 100).toFixed(2)); }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const photographs = Number(count);
    const pence = parsePoundsToPence(amount);
    const payment = form.get('payment_status');
    const customName = String(form.get('custom_name') ?? '').trim();
    const name = packageName === CUSTOM ? customName : packageName;
    if (!name) return setError('Please choose a package or name the custom order.');
    if (!Number.isInteger(photographs) || photographs <= 0) return setError('Please enter the number of photographs as a whole number.');
    if (pence === null) return setError('Please enter the amount in pounds, for example 320 or 320.00.');
    if (!isPaymentStatus(payment)) return setError('Please choose a payment status.');
    setError('');
    const reference = String(form.get('stripe_payment_reference') ?? '').trim();
    create.mutate({ photographer_id: String(form.get('photographer_id')), package_name: name, photograph_count: photographs, amount_pence: pence, payment_status: payment, stripe_payment_reference: reference || null });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button className="studio-button">New Order</Button></DialogTrigger>
      <DialogContent className="admin-dialog">
        <DialogHeader><DialogTitle>New order</DialogTitle><DialogDescription>Record an order for an existing photographer. The reference is assigned automatically.</DialogDescription></DialogHeader>
        {photographers.length === 0 ? (
          <div><p className="admin-muted">Add a photographer before creating an order.</p><Button asChild variant="outline" className="studio-button mt-6"><Link to="/admin/photographers">Go to Photographers</Link></Button></div>
        ) : (
          <form className="admin-form" onSubmit={handleSubmit}>
            <div className="form-field form-wide"><label htmlFor="new-photographer">Photographer</label><select id="new-photographer" name="photographer_id" required defaultValue=""><option value="" disabled>Select a photographer</option>{photographers.map((item) => <option key={item.id} value={item.id}>{item.business_name} — {item.name}</option>)}</select></div>
            <div className="form-field form-wide"><label htmlFor="new-package">Package</label><select id="new-package" required value={packageName} onChange={(event) => choosePackage(event.target.value)}><option value="" disabled>Select a package</option>{packages.map((item) => <option key={item.name} value={item.name}>{item.name} — {item.photographs.toLocaleString('en-GB')} photographs</option>)}<option value={CUSTOM}>Custom quotation</option></select></div>
            {packageName === CUSTOM && <div className="form-field form-wide"><label htmlFor="new-custom-name">Custom order name</label><input id="new-custom-name" name="custom_name" required maxLength={100} /></div>}
            <div className="form-field"><label htmlFor="new-count">Photographs</label><input id="new-count" inputMode="numeric" required value={count} onChange={(event) => setCount(event.target.value)} /></div>
            <div className="form-field"><label htmlFor="new-amount">Amount (£)</label><input id="new-amount" inputMode="decimal" required value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
            <div className="form-field"><label htmlFor="new-payment">Payment status</label><select id="new-payment" name="payment_status" defaultValue="pending">{editablePaymentStatuses.map((status) => <option key={status} value={status}>{paymentLabels[status]}</option>)}</select></div>
            <div className="form-field"><label htmlFor="new-stripe">Stripe payment reference</label><input id="new-stripe" name="stripe_payment_reference" maxLength={200} placeholder="Optional" /></div>
            {error && <p className="form-wide text-sm text-destructive" role="alert">{error}</p>}
            <div className="form-wide"><Button type="submit" className="studio-button" disabled={create.isPending}>{create.isPending ? 'Saving…' : 'Create Order'}</Button></div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
