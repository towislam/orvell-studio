import { isTestOrder, TEST_ORDER_LABEL, TEST_ORDER_PAYMENT_STATUS } from '@/lib/test-orders';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { AdminError, AdminHeading, AdminNotFound, ConfirmDelete, formatDate, PaymentBadge, WorkflowBadge, WorkflowSteps } from '@/components/admin-ui';
import { DeliveryReview } from '@/components/delivery-review';
import { UploadInvitationPanel } from '@/components/upload-invitation-panel';
import { OrderRetentionPanel } from '@/components/order-retention-panel';
import { AiObjectionControl } from '@/components/ai-objection-control';
import { TermsAcceptancePanel } from '@/components/terms-acceptance-panel';
import { supabase } from '@/integrations/supabase/client';
import type { TablesUpdate } from '@/integrations/supabase/types';
import { resendOrderEmail } from '@/lib/admin-order-emails.functions';
import { deliveriesQuery, notesQuery, orderQuery, orderUploadsQuery, saveErrorMessage, type OrderRow } from '@/lib/admin-queries';
import { formatPence, isPaymentStatus, isWorkflowStatus, normaliseLink, paymentLabels, paymentStatuses, statusTimestamps, workflowLabels, workflowStatuses } from '@/lib/order-workflow';

export const Route = createFileRoute('/_authenticated/admin/orders/$orderId')({
  loader: async ({ context, params }) => {
    await Promise.all([context.queryClient.ensureQueryData(orderQuery(params.orderId)), context.queryClient.ensureQueryData(notesQuery(params.orderId)), context.queryClient.ensureQueryData(deliveriesQuery(params.orderId)), context.queryClient.ensureQueryData(orderUploadsQuery(params.orderId))]);
  },
  head: () => ({ meta: [{ title: 'Order | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: OrderDetail,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

function OrderDetail() {
  const { orderId } = Route.useParams();
  const { data: order } = useSuspenseQuery(orderQuery(orderId));

  return (
    <>
      <Link to="/admin/orders" className="admin-back">← All orders</Link>
      <AdminHeading eyebrow={order.photographer?.business_name ?? 'Order'} title={order.order_reference}>
        <WorkflowBadge status={order.workflow_status} /><PaymentBadge status={order.payment_status} />
      </AdminHeading>
      <WorkflowSteps status={order.workflow_status} />
      <div className="admin-columns admin-columns-detail">
        <OrderForm key={order.updated_at} order={order} />
        <div className="admin-stack">
          <DeliveryReview orderId={order.id} />
          <UploadInvitationPanel order={order} />
          <OrderRetentionPanel orderId={order.id} />
          <AiObjectionControl orderId={order.id} />
          <TermsAcceptancePanel orderId={order.id} />
          <OrderSummary order={order} />
          <OrderEmails order={order} />
          <InternalNotes orderId={order.id} />
        </div>
      </div>
    </>
  );
}

function OrderForm({ order }: { order: OrderRow }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState('');

  const save = useMutation({
    mutationFn: async (changes: TablesUpdate<'orders'>) => {
      const { error: updateError } = await supabase.from('orders').update(changes).eq('id', order.id);
      if (updateError) throw updateError;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'orders'], refetchType: 'all' });
      toast.success('Order saved.');
    },
    onError: (mutationError) => setError(saveErrorMessage(mutationError)),
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const workflow = form.get('workflow_status');
    const payment = form.get('payment_status');
    const masv = normaliseLink(String(form.get('masv_upload_link') ?? ''));
    const delivery = normaliseLink(String(form.get('delivery_link') ?? ''));
    if (!isWorkflowStatus(workflow) || !isPaymentStatus(payment)) return setError('Please choose a workflow stage and payment status.');
    if (!masv.ok) return setError('The MASV upload link must be a full address starting with https://');
    if (!delivery.ok) return setError('The final delivery link must be a full address starting with https://');
    setError('');
    const reference = String(form.get('stripe_payment_reference') ?? '').trim();
    save.mutate({
      workflow_status: workflow,
      payment_status: payment,
      masv_upload_link: masv.value,
      delivery_link: delivery.value,
      stripe_payment_reference: reference || null,
      editing_instructions: String(form.get('editing_instructions') ?? '').trim(),
      style_preferences: String(form.get('style_preferences') ?? '').trim(),
      ...statusTimestamps(order, workflow, new Date().toISOString()),
    });
  }

  return (
    <section className="admin-panel" aria-labelledby="project-heading">
      <h2 id="project-heading">Project</h2>
      <form className="admin-form" onSubmit={handleSubmit}>
        <div className="form-field"><label htmlFor="workflow_status">Workflow stage</label><select id="workflow_status" name="workflow_status" defaultValue={order.workflow_status}>{workflowStatuses.map((status, index) => <option key={status} value={status}>{index + 1}. {workflowLabels[status]}</option>)}</select></div>
        {isTestOrder(order) ? (
          // An owner test order never becomes a payment, and a payment never becomes a test order (the database refuses both).
          <div className="form-field"><label htmlFor="payment_status">Payment status</label><input type="hidden" name="payment_status" value={order.payment_status} /><p id="payment_status" className="admin-muted">{TEST_ORDER_LABEL}</p></div>
        ) : (
          <div className="form-field"><label htmlFor="payment_status">Payment status</label><select id="payment_status" name="payment_status" defaultValue={order.payment_status}>{paymentStatuses.filter((status) => (status as string) !== TEST_ORDER_PAYMENT_STATUS).map((status) => <option key={status} value={status}>{paymentLabels[status]}</option>)}</select></div>
        )}
        <div className="form-field form-wide"><label htmlFor="masv_upload_link">MASV upload link</label><input id="masv_upload_link" name="masv_upload_link" type="url" inputMode="url" placeholder="https://" maxLength={2000} defaultValue={order.masv_upload_link ?? ''} /></div>
        <div className="form-field form-wide"><label htmlFor="delivery_link">Final delivery link</label><input id="delivery_link" name="delivery_link" type="url" inputMode="url" placeholder="https://" maxLength={2000} defaultValue={order.delivery_link ?? ''} /></div>
        <div className="form-field form-wide"><label htmlFor="editing_instructions">Editing instructions</label><textarea id="editing_instructions" name="editing_instructions" maxLength={10000} defaultValue={order.editing_instructions} /></div>
        <div className="form-field form-wide"><label htmlFor="style_preferences">Style preferences</label><textarea id="style_preferences" name="style_preferences" maxLength={10000} defaultValue={order.style_preferences} /></div>
        <div className="form-field form-wide"><label htmlFor="stripe_payment_reference">Stripe payment reference</label><input id="stripe_payment_reference" name="stripe_payment_reference" maxLength={200} placeholder="Optional" defaultValue={order.stripe_payment_reference ?? ''} /></div>
        {error && <p className="form-wide text-sm text-destructive" role="alert">{error}</p>}
        <div className="form-wide"><Button type="submit" className="studio-button" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save Changes'}</Button></div>
      </form>
    </section>
  );
}

function OrderSummary({ order }: { order: OrderRow }) {
  const rows: [string, string][] = [
    ['Package', order.package_name],
    ['Photographs', order.photograph_count.toLocaleString('en-GB')],
    ['Amount', formatPence(order.amount_pence, order.currency)],
    ['Created', formatDate(order.created_at, true)],
    ['Files received', formatDate(order.upload_received_at, true)],
    ['Delivered', formatDate(order.delivered_at, true)],
  ];
  return (
    <section className="admin-panel" aria-labelledby="summary-heading">
      <h2 id="summary-heading">Summary</h2>
      <dl className="admin-facts">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {order.photographer && (
        <div className="admin-contact"><p className="eyebrow text-olive">Photographer</p><p>{order.photographer.name}</p><p>{order.photographer.business_name}</p><p><a href={`mailto:${order.photographer.email}`}>{order.photographer.email}</a></p>{order.photographer.phone && <p>{order.photographer.phone}</p>}</div>
      )}
      <div className="admin-links">
        {order.masv_upload_link?.startsWith('https://') && <a href={order.masv_upload_link} target="_blank" rel="noopener noreferrer" className="text-link">Open MASV upload <ArrowUpRight size={14} /></a>}
        {order.delivery_link?.startsWith('https://') && <a href={order.delivery_link} target="_blank" rel="noopener noreferrer" className="text-link">Open final delivery <ArrowUpRight size={14} /></a>}
      </div>
    </section>
  );
}

const emailRows = [
  { kind: 'confirmation', label: 'Customer confirmation', column: 'confirmation_email_sent_at' },
  { kind: 'admin', label: 'Admin notification', column: 'admin_email_sent_at' },
] as const;

const resendMessages: Record<string, string> = {
  sent: 'Email sent.',
  already_sent: 'This email has already been sent, so it was not sent again.',
  switched_off: 'New order notifications are switched off in Settings.',
  suppressed: 'This address can no longer be emailed (it bounced, reported spam or unsubscribed).',
  not_eligible: 'Order emails are only sent for paid Stripe orders. Owner test orders get none, because both emails confirm a payment.',
  order_not_found: 'This order could not be found.',
};

function OrderEmails({ order }: { order: OrderRow }) {
  const queryClient = useQueryClient();
  const resend = useServerFn(resendOrderEmail);
  const send = useMutation({
    mutationFn: (kind: (typeof emailRows)[number]['kind']) => resend({ data: { orderId: order.id, kind } }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'orders'], refetchType: 'all' });
      const message = resendMessages[result.outcome];
      if (result.outcome === 'sent') toast.success(message);
      else if (message) toast.message(message);
      else toast.error(result.reason === 'domain_not_verified' ? 'The sender domain is still being verified, so the email was not sent. The order is unaffected.' : 'The email could not be sent. The order is unaffected; please try again later.');
    },
    onError: () => toast.error('The email could not be sent. The order is unaffected; please try again later.'),
  });
  const eligible = order.payment_status === 'paid' && Boolean(order.stripe_payment_reference);

  return (
    <section className="admin-panel" aria-labelledby="emails-heading">
      <h2 id="emails-heading">Emails</h2>
      {!eligible ? <p className="admin-muted">Order emails are only sent for paid Stripe orders. Owner test orders get none, because both emails confirm a payment.</p> : (
        <ul className="admin-connections">
          {emailRows.map((row) => {
            const sentAt = order[row.column];
            return (
              <li key={row.kind}>
                <div><p className="admin-pending-title">{row.label}</p><p className="admin-muted">{sentAt ? `Sent ${formatDate(sentAt, true)}` : 'Not sent'}</p></div>
                {sentAt ? <span className="admin-badge" data-tone="done">Sent</span> : <Button type="button" variant="outline" className="studio-button" disabled={send.isPending} onClick={() => send.mutate(row.kind)}>{send.isPending && send.variables === row.kind ? 'Sending…' : 'Send again'}</Button>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function InternalNotes({ orderId }: { orderId: string }) {
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const { data: notes } = useSuspenseQuery(notesQuery(orderId));
  const [draft, setDraft] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin', 'notes', orderId], refetchType: 'all' });

  const add = useMutation({
    mutationFn: async (note: string) => {
      const { error } = await supabase.from('order_internal_notes').insert({ order_id: orderId, author_id: user.id, note });
      if (error) throw error;
    },
    onSuccess: async () => { await refresh(); setDraft(''); toast.success('Note added.'); },
    onError: (mutationError) => toast.error(saveErrorMessage(mutationError)),
  });
  const remove = useMutation({
    mutationFn: async (noteId: string) => {
      const { error } = await supabase.from('order_internal_notes').delete().eq('id', noteId);
      if (error) throw error;
    },
    onSuccess: async () => { await refresh(); toast.success('Note removed.'); },
    onError: (mutationError) => toast.error(saveErrorMessage(mutationError)),
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = draft.trim();
    if (note) add.mutate(note);
  }

  return (
    <section className="admin-panel" aria-labelledby="notes-heading">
      <h2 id="notes-heading">Internal notes</h2>
      <p className="admin-muted">Visible to administrators only. Photographers never see these.</p>
      <form className="admin-note-form" onSubmit={handleSubmit}>
        <div className="form-field"><label htmlFor="new-note">Add a note</label><textarea id="new-note" maxLength={5000} required value={draft} onChange={(event) => setDraft(event.target.value)} /></div>
        <Button type="submit" variant="outline" className="studio-button" disabled={add.isPending}>{add.isPending ? 'Saving…' : 'Add Note'}</Button>
      </form>
      {notes.length === 0 ? <p className="admin-muted">No internal notes yet.</p> : (
        <ul className="admin-notes">
          {notes.map((note) => (
            <li key={note.id}>
              <p className="admin-note-text">{note.note}</p>
              <div className="admin-note-meta"><span>{formatDate(note.created_at, true)}</span><ConfirmDelete label="Remove" title="Remove this note?" description="The note will be permanently removed." onConfirm={() => remove.mutate(note.id)} disabled={remove.isPending} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
