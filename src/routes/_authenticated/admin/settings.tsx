import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AdminError, AdminHeading } from '@/components/admin-ui';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { adminSettingsQuery, saveErrorMessage } from '@/lib/admin-queries';

export const Route = createFileRoute('/_authenticated/admin/settings')({
  loader: ({ context }) => context.queryClient.ensureQueryData(adminSettingsQuery()),
  errorComponent: AdminError,
  head: () => ({ meta: [{ title: 'Settings | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Settings,
});

const connections: { name: string; state: 'Active' | 'Pending'; detail: string }[] = [
  { name: 'Database and sign-in', state: 'Active', detail: 'Orders, photographers, notes and your administrator account.' },
  { name: 'Website enquiry form', state: 'Active', detail: 'Enquiries are saved and shown under Messages.' },
  { name: 'Stripe payment links on the website', state: 'Active', detail: 'Each package button opens its Stripe checkout page.' },
  { name: 'Stripe payment recording', state: 'Pending', detail: 'Payments do not create or update orders automatically.' },
  { name: 'MASV file transfers', state: 'Pending', detail: 'Upload and delivery links are pasted into orders by hand.' },
  { name: 'Order emails', state: 'Pending', detail: 'Customer confirmations and new order notifications are built and a test send succeeded; waiting on a first real order.' },
  { name: 'Photographer sign-in', state: 'Pending', detail: 'Photographers cannot sign in to see their own orders yet.' },
];

function Settings() {
  const { user } = Route.useRouteContext();
  return (
    <>
      <AdminHeading eyebrow="Workspace" title="Settings" />
      <div className="admin-columns">
        <div className="admin-stack">
          <section className="admin-panel" aria-labelledby="account-heading">
            <h2 id="account-heading">Your account</h2>
            <dl className="admin-facts"><div><dt>Email</dt><dd>{user.email ?? '—'}</dd></div><div><dt>Role</dt><dd>Administrator</dd></div></dl>
            <p className="admin-muted admin-gap">To change your password, sign out and choose “Forgot or need to set your password?” on the sign-in page.</p>
          </section>
          <Notifications />
          <section className="admin-panel" aria-labelledby="access-heading">
            <h2 id="access-heading">Access</h2>
            <ul className="admin-list">
              <li>Only accounts with the administrator role can open this workspace or read its records.</li>
              <li>The sign-in page has no registration form; accounts are created by the studio.</li>
              <li>Administrator roles cannot be granted from the website.</li>
              <li>Internal notes are visible to administrators only.</li>
            </ul>
          </section>
        </div>
        <section className="admin-panel" aria-labelledby="connections-heading">
          <h2 id="connections-heading">Connections</h2>
          <ul className="admin-connections">
            {connections.map((item) => (
              <li key={item.name}><div><p className="admin-pending-title">{item.name}</p><p className="admin-muted">{item.detail}</p></div><span className="admin-badge" data-tone={item.state === 'Active' ? 'done' : 'wait'}>{item.state}</span></li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

function Notifications() {
  const queryClient = useQueryClient();
  const { data: settings } = useSuspenseQuery(adminSettingsQuery());
  const save = useMutation({
    mutationFn: async (enabled: boolean) => {
      const { error } = await supabase.from('admin_settings').update({ new_order_emails_enabled: enabled, updated_at: new Date().toISOString() }).eq('id', true);
      if (error) throw error;
    },
    onSuccess: async (_, enabled) => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'], refetchType: 'all' });
      toast.success(enabled ? 'New order notifications switched on.' : 'New order notifications switched off.');
    },
    onError: (error) => toast.error(saveErrorMessage(error)),
  });
  return (
    <section className="admin-panel" aria-labelledby="notifications-heading">
      <h2 id="notifications-heading">Notifications</h2>
      <ul className="admin-connections">
        <li>
          <div><p className="admin-pending-title" id="new-order-emails-label">New order notification emails</p><p className="admin-muted">Emails hello@orvellstudio.com when a paid order is created. Customer confirmation emails are always sent and are not affected by this switch.</p></div>
          <Switch aria-labelledby="new-order-emails-label" checked={settings.new_order_emails_enabled} disabled={save.isPending} onCheckedChange={(checked) => save.mutate(checked)} />
        </li>
      </ul>
    </section>
  );
}
