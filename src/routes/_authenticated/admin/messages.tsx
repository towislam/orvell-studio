import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { AdminError, AdminHeading, AdminNotFound, formatDate, PendingList } from '@/components/admin-ui';
import { enquiriesQuery } from '@/lib/admin-queries';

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
      <p className="admin-lead">Enquiries sent through the website contact form, newest first. Reply from your own email.</p>
      {enquiries.length === 0 ? (
        <div className="admin-empty"><h2>No enquiries yet.</h2><p>Messages sent from the website contact form will appear here.</p></div>
      ) : (
        <ul className="admin-messages">
          {enquiries.map((item) => (
            <li key={item.id} className="admin-panel">
              <div className="admin-message-head">
                <div><h2>{item.name}</h2><p className="admin-muted">{item.business_name} · {formatDate(item.created_at, true)}</p></div>
                <a href={`mailto:${item.email}`} className="admin-side-link">Reply by email</a>
              </div>
              <dl className="admin-facts">
                <div><dt>Email</dt><dd>{item.email}</dd></div>
                <div><dt>Service</dt><dd>{item.service}</dd></div>
                {item.photo_count !== null && <div><dt>Photographs</dt><dd>{item.photo_count.toLocaleString('en-GB')}</dd></div>}
                {item.website && <div><dt>Website or Instagram</dt><dd>{item.website}</dd></div>}
              </dl>
              <p className="admin-note-text admin-message-body">{item.message}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="admin-section">
        <PendingList items={[
          { title: 'Replying from this workspace', detail: 'Email sending is not set up, so replies go from your own email.' },
          { title: 'Read, unread and archive', detail: 'Enquiries cannot be marked or removed here yet; that needs a small addition to how they are stored.' },
          { title: 'Messages with photographers on an order', detail: 'There is no photographer sign-in yet, so order conversations are not available.' },
        ]} />
      </div>
    </>
  );
}
