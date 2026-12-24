import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { AdminError, AdminHeading, AdminNotFound, formatDate, PendingList } from '@/components/admin-ui';
import { replyToEnquiry } from '@/lib/admin-messages.functions';
import { enquiriesQuery } from '@/lib/admin-queries';
import { enquiryReplyMessage, type EnquiryReplyInput } from '@/lib/enquiry-reply';

export const Route = createFileRoute('/_authenticated/admin/messages')({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(enquiriesQuery());
  },
  head: () => ({ meta: [{ title: 'Messages | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Messages,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

function Messages() {
  const { data: enquiries } = useSuspenseQuery(enquiriesQuery());

  return (
    <>
      <AdminHeading eyebrow="Inbox" title="Messages" />
      <p className="admin-lead">Enquiries sent through the website contact form, newest first. You get an email for each new one, and your reply here is emailed to the customer.</p>
      {enquiries.length === 0 ? (
        <div className="admin-empty"><h2>No enquiries yet.</h2><p>Messages sent from the website contact form will appear here.</p></div>
      ) : (
        <ul className="admin-messages">
          {enquiries.map((item) => (
            <li key={item.id} className="admin-panel">
              <div className="admin-message-head">
                <div><h2>{item.name}</h2><p className="admin-muted">{item.business_name} · {formatDate(item.created_at, true)}</p></div>
                <span className="admin-muted">{item.replies.some((reply) => reply.sent_at) ? 'Replied' : 'Waiting for a reply'}</span>
              </div>
              <dl className="admin-facts">
                <div><dt>Email</dt><dd>{item.email}</dd></div>
                <div><dt>Service</dt><dd>{item.service}</dd></div>
                {item.photo_count !== null && <div><dt>Photographs</dt><dd>{item.photo_count.toLocaleString('en-GB')}</dd></div>}
                {item.website && <div><dt>Website or Instagram</dt><dd>{item.website}</dd></div>}
              </dl>
              <p className="admin-note-text admin-message-body">{item.message}</p>
              <Replies enquiryId={item.id} email={item.email} replies={item.replies} />
            </li>
          ))}
        </ul>
      )}
      <div className="admin-section">
        <PendingList items={[
          { title: "The customer's answer to your reply", detail: 'When a customer answers your email, it arrives in the hello@orvellstudio.com inbox, not here.' },
          { title: 'Read, unread and archive', detail: 'Enquiries cannot be marked or removed here yet; that needs a small addition to how they are stored.' },
          { title: 'Messages with photographers on an order', detail: 'There is no photographer sign-in yet, so order conversations are not available.' },
        ]} />
      </div>
    </>
  );
}

function Replies({ enquiryId, email, replies }: { enquiryId: string; email: string; replies: { id: string; message: string; created_at: string; sent_at: string | null }[] }) {
  const queryClient = useQueryClient();
  const replyFn = useServerFn(replyToEnquiry);
  const [draft, setDraft] = useState('');
  const send = useMutation({
    mutationFn: (input: EnquiryReplyInput) => replyFn({ data: input }),
    onSuccess: ({ outcome }, input) => {
      const message = enquiryReplyMessage(outcome);
      if (message.ok) toast.success(message.text);
      else toast.error(message.text);
      if (outcome !== 'not_found') setDraft((current) => (current.trim() === input.message ? '' : current));
    },
    onError: () => toast.error('The reply may not have been sent. Check below before trying again.'),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['admin', 'enquiries'], refetchType: 'all' }),
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (message && !send.isPending) send.mutate({ id: crypto.randomUUID(), enquiryId, message });
  }

  return (
    <>
      {replies.length > 0 && (
        <ul className="admin-notes" aria-label="Your replies">
          {replies.map((reply) => (
            <li key={reply.id}>
              <p className="admin-note-text">{reply.message}</p>
              <div className="admin-note-meta">
                <span>{reply.sent_at ? `Your reply, sent ${formatDate(reply.sent_at, true)}` : 'Your reply, not sent yet'}</span>
                {!reply.sent_at && <Button type="button" variant="outline" disabled={send.isPending} onClick={() => send.mutate({ id: reply.id, enquiryId, message: reply.message })}>Try Again</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="admin-note-form" onSubmit={handleSubmit}>
        <div className="form-field"><label htmlFor={`reply-${enquiryId}`}>Reply to {email}</label><textarea id={`reply-${enquiryId}`} maxLength={5000} required value={draft} onChange={(event) => setDraft(event.target.value)} /></div>
        <Button type="submit" className="studio-button" disabled={send.isPending}>{send.isPending ? 'Sending…' : 'Send Reply'}</Button>
      </form>
    </>
  );
}
