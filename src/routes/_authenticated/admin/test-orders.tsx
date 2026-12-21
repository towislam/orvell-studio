import { createFileRoute, Link } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { AdminError, AdminHeading, AdminNotFound } from '@/components/admin-ui';
import { createOwnerTestOrder } from '@/lib/admin-test-orders.functions';
import { packages } from '@/lib/pricing-catalog';
import { TEST_ORDER_LABEL, testOrderInputSchema, type TestOrderInput } from '@/lib/test-orders';

export const Route = createFileRoute('/_authenticated/admin/test-orders')({
  head: () => ({ meta: [{ title: 'Owner Test Order | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: TestOrders,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

function TestOrders() {
  const queryClient = useQueryClient();
  const createFn = useServerFn(createOwnerTestOrder);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ orderId: string; orderReference: string | null; followUp: string } | null>(null);
  const create = useMutation({
    mutationFn: (data: TestOrderInput) => createFn({ data }),
    onSuccess: async (result) => {
      setCreated(result);
      toast.success(result.followUp === 'done' ? 'Test order created; the upload invitation has been sent (no order confirmation email).' : 'Test order created. Some follow-up steps failed: check the order page.');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'orders'], refetchType: 'all' });
    },
    onError: () => setError('The test order could not be created. Nothing was saved.'),
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = testOrderInputSchema.safeParse({
      packageName: form.get('packageName'),
      email: form.get('email'),
      name: form.get('name'),
      businessName: form.get('businessName'),
      purpose: form.get('purpose'),
    });
    if (!parsed.success) return setError('Please complete every field with a valid email address.');
    setError('');
    create.mutate(parsed.data);
  }

  return (
    <>
      <AdminHeading eyebrow="Projects" title="Owner Test Order" />
      <section className="admin-panel" aria-labelledby="test-order-heading">
        <h2 id="test-order-heading">Create a test order</h2>
        <p className="admin-muted">
          Runs the customer journey (account, upload invitation, production, approval and delivery) for a real package without taking a payment.
          It is marked "{TEST_ORDER_LABEL}", is never counted as revenue and has no Stripe reference. The order confirmation and new-order emails are not sent, because both confirm a payment. Use an email address you control.
        </p>
        <form className="admin-form" onSubmit={handleSubmit}>
          <div className="form-field"><label htmlFor="packageName">Package</label><select id="packageName" name="packageName" defaultValue="ESSENTIAL">{packages.map((item) => <option key={item.name} value={item.name}>{item.name} ({item.photographs.toLocaleString('en-GB')} photographs)</option>)}</select></div>
          <div className="form-field"><label htmlFor="email">Recipient email</label><input id="email" name="email" type="email" required maxLength={255} /></div>
          <div className="form-field"><label htmlFor="name">Name</label><input id="name" name="name" required maxLength={120} /></div>
          <div className="form-field"><label htmlFor="businessName">Studio name</label><input id="businessName" name="businessName" required maxLength={160} /></div>
          <div className="form-field form-wide"><label htmlFor="purpose">Purpose</label><input id="purpose" name="purpose" required maxLength={300} placeholder="e.g. First full-gallery production test" /></div>
          {error && <p className="form-wide text-sm text-destructive" role="alert">{error}</p>}
          <div className="form-wide"><Button type="submit" className="studio-button" disabled={create.isPending}>{create.isPending ? 'Creating…' : 'Create test order'}</Button></div>
        </form>
        {created && <p>Created {created.orderReference ?? 'the order'}. <Link to="/admin/orders/$orderId" params={{ orderId: created.orderId }}>Open the order</Link></p>}
      </section>
    </>
  );
}
