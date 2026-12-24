import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Archive, ArrowLeft, Inbox, MailOpen } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { AdminError, AdminHeading, AdminNotFound, formatDate } from '@/components/admin-ui';
import { replyToEnquiry, updateEnquiry, type listEnquiries } from '@/lib/admin-messages.functions';
import { enquiriesQuery } from '@/lib/admin-queries';
import { enquiryReplyMessage, type EnquiryReplyInput } from '@/lib/enquiry-reply';
import { folderCount, inboxEmptyText, inboxFolderLabels, inboxFolders, inFolder, isReplied, type EnquiryChange, type InboxFolder } from '@/lib/inbox';

export const Route = createFileRoute('/_authenticated/admin/messages')({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(enquiriesQuery());
  },
  head: () => ({ meta: [{ title: 'Messages | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Messages,
  errorComponent: AdminError,
  notFoundComponent: AdminNotFound,
});

type Enquiry = Awaited<ReturnType<typeof listEnquiries>>[number];

function Messages() {
  const { data: enquiries } = useSuspenseQuery(enquiriesQuery());
  const queryClient = useQueryClient();
  const updateFn = useServerFn(updateEnquiry);
  const [folder, setFolder] = useState<InboxFolder>('inbox');
  const [openId, setOpenId] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: (input: EnquiryChange) => updateFn({ data: input }),
    onSuccess: (_result, input) => {
      if (input.change === 'archive') toast.success('Archived.');
      if (input.change === 'restore') toast.success('Moved back to the inbox.');
    },
    onError: () => toast.error('The change could not be saved. Please try again.'),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['admin', 'enquiries'], refetchType: 'all' }),
  });

  // The open message stays in the list after it is marked as read, so it does not vanish while being read.
  const shown = enquiries.filter((item) => inFolder(item, folder) || item.id === openId);
  const open = shown.find((item) => item.id === openId) ?? null;

  function openMessage(item: Enquiry) {
    setOpenId(item.id);
    if (!item.read_at) change.mutate({ id: item.id, change: 'read' });
  }

  function closeWith(input: EnquiryChange) {
    setOpenId(null);
    change.mutate(input);
  }

  return (
    <>
      <AdminHeading eyebrow="Inbox" title="Messages" />
      <div className="inbox-tabs" role="group" aria-label="Message folders">
        {inboxFolders.map((name) => (
          <button key={name} type="button" aria-pressed={folder === name} onClick={() => { setFolder(name); setOpenId(null); }}>
            {inboxFolderLabels[name]}<span>{folderCount(enquiries, name)}</span>
          </button>
        ))}
      </div>
      <div className="inbox" data-open={open ? 'true' : 'false'}>
        <div className="inbox-list">
          {shown.length === 0 ? <p className="inbox-none">{inboxEmptyText[folder]}</p> : (
            <ul>
              {shown.map((item) => (
                <li key={item.id}>
                  <button type="button" className="inbox-row" data-unread={!item.read_at} aria-current={item.id === openId ? 'true' : undefined} onClick={() => openMessage(item)}>
                    <span className="inbox-row-top"><strong>{item.name}</strong><time dateTime={item.created_at}>{formatDate(item.created_at)}</time></span>
                    <span className="inbox-row-text">{item.message}</span>
                    <span className="inbox-row-state">{item.read_at ? '' : 'Unread · '}{isReplied(item) ? 'Replied' : 'To reply'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <section className="inbox-message" aria-label="Message">
          {!open ? <div className="inbox-pick"><Inbox aria-hidden="true" /><p>Choose a message to read it.</p></div> : (
            <>
              <div className="inbox-actions">
                <Button type="button" variant="ghost" size="sm" className="inbox-back" onClick={() => setOpenId(null)}><ArrowLeft /> Back</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => closeWith({ id: open.id, change: 'unread' })}><MailOpen /> Mark Unread</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => closeWith({ id: open.id, change: open.archived_at ? 'restore' : 'archive' })}><Archive /> {open.archived_at ? 'Move to Inbox' : 'Archive'}</Button>
              </div>
              <h2>{open.name}</h2>
              <p className="admin-muted">{[open.business_name, open.email, formatDate(open.created_at, true)].filter(Boolean).join(' · ')}</p>
              <p className="inbox-about">{[open.service, open.photo_count === null ? '' : `${open.photo_count.toLocaleString('en-GB')} photographs`, open.website].filter(Boolean).join(' · ')}</p>
              <p className="admin-note-text inbox-body">{open.message}</p>
              <Replies key={open.id} enquiryId={open.id} name={open.name} replies={open.replies} />
            </>
          )}
        </section>
      </div>
    </>
  );
}

function Replies({ enquiryId, name, replies }: { enquiryId: string; name: string; replies: Enquiry['replies'] }) {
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
        <ul className="inbox-replies" aria-label="Your replies">
          {replies.map((reply) => (
            <li key={reply.id}>
              <p className="admin-note-text">{reply.message}</p>
              <div className="admin-note-meta">
                <span>{reply.sent_at ? `You, ${formatDate(reply.sent_at, true)}` : 'Not sent yet'}</span>
                {!reply.sent_at && <Button type="button" variant="outline" size="sm" disabled={send.isPending} onClick={() => send.mutate({ id: reply.id, enquiryId, message: reply.message })}>Try Again</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="admin-note-form" onSubmit={handleSubmit}>
        <div className="form-field"><label htmlFor="reply">Reply to {name}</label><textarea id="reply" maxLength={5000} required value={draft} onChange={(event) => setDraft(event.target.value)} /></div>
        <Button type="submit" className="studio-button" disabled={send.isPending}>{send.isPending ? 'Sending…' : 'Send Reply'}</Button>
      </form>
      <p className="admin-muted">Sent by email. If the customer answers, it arrives in hello@orvellstudio.com.</p>
    </>
  );
}
