import { createFileRoute } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AdminError, AdminHeading } from '@/components/admin-ui';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { adminSettingsQuery, connectionsQuery, engineApprovalKeyQuery, saveErrorMessage } from '@/lib/admin-queries';
import { checkUploadPortal } from '@/lib/admin-upload.functions';
import { normaliseLink } from '@/lib/order-workflow';

export const Route = createFileRoute('/_authenticated/admin/settings')({
  loader: async ({ context }) => {
    await Promise.all([context.queryClient.ensureQueryData(adminSettingsQuery()), context.queryClient.ensureQueryData(connectionsQuery()), context.queryClient.ensureQueryData(engineApprovalKeyQuery())]);
  },
  errorComponent: AdminError,
  head: () => ({ meta: [{ title: 'Settings | ORVELL Admin' }, { name: 'robots', content: 'noindex, nofollow' }] }),
  component: Settings,
});

const stateTone = { Active: 'done', Ready: 'progress', Pending: 'wait' } as const;

function Settings() {
  const { user } = Route.useRouteContext();
  const { data: connections } = useSuspenseQuery(connectionsQuery());
  const { data: approvalKey } = useSuspenseQuery(engineApprovalKeyQuery());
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
          <UploadPortal />
          <section className="admin-panel" aria-labelledby="access-heading">
            <h2 id="access-heading">Access</h2>
            <ul className="admin-list">
              <li>Only accounts with the administrator role can open this workspace or read its records.</li>
              <li>The sign-in page has no registration form. A photographer’s account is created automatically for the email used at checkout, after their first paid order.</li>
              <li>Photographers see only their own orders.</li>
              <li>Administrator roles cannot be granted from the website.</li>
              <li>Internal notes are visible to administrators only.</li>
            </ul>
          </section>
        </div>
        <section className="admin-panel" aria-labelledby="connections-heading">
          <h2 id="connections-heading">Connections</h2>
          <p className="admin-muted">Active means it has been seen working with a real record. Ready means it is built and set up but has not handled a real record yet. Pending means something is still missing.</p>
          <ul className="admin-connections">
            {connections.map((item) => (
              <li key={item.name}><div><p className="admin-pending-title">{item.name}</p><p className="admin-muted">{item.detail}</p></div><span className="admin-badge" data-tone={stateTone[item.state]}>{item.state}</span></li>
            ))}
          </ul>
        </section>
        <section className="admin-panel" aria-labelledby="engine-key-heading">
          <h2 id="engine-key-heading">Production engine approval key</h2>
          <p className="admin-muted">The Mac mini uses these two values to check that an approval or rejection really came from you. They are safe to copy: they can only check a decision, never make one. Enter them in the engine’s setting “website.approval_public_keys”.</p>
          {approvalKey ? (
            <dl className="admin-facts admin-gap">
              <div><dt>Key name (kid)</dt><dd className="break-all font-mono">{approvalKey.kid}</dd></div>
              <div><dt>Public key</dt><dd className="break-all font-mono">{approvalKey.publicKeyB64}</dd></div>
            </dl>
          ) : <p className="admin-muted admin-gap">The approval signing key is missing, so no public key can be shown.</p>}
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

function UploadPortal() {
  const queryClient = useQueryClient();
  const { data: settings } = useSuspenseQuery(adminSettingsQuery());
  const save = useMutation({
    mutationFn: async (value: string | null) => {
      const { error } = await supabase.from('admin_settings').update({ masv_upload_portal_url: value, updated_at: new Date().toISOString() }).eq('id', true);
      if (error) throw error;
    },
    onSuccess: async (_, value) => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['admin', 'settings'], refetchType: 'all' }), queryClient.invalidateQueries({ queryKey: ['admin', 'connections'], refetchType: 'all' })]);
      setChecked('');
      toast.success(value ? 'MASV upload portal address saved.' : 'MASV upload portal address removed.');
    },
    onError: (error) => toast.error(saveErrorMessage(error)),
  });
  const [checked, setChecked] = useState('');
  const runCheck = useServerFn(checkUploadPortal);
  const check = useMutation({
    mutationFn: () => runCheck(),
    onSuccess: (result) => {
      if (result.status === 'no_portal') return setChecked('The saved address is not a MASV portal address. It should look like https://your-name.portal.massive.io.');
      if (result.status === 'not_found') return setChecked('MASV does not know a portal at this address. Check the address and save it again.');
      if (result.status === 'unreachable') return setChecked('MASV could not be reached just now. Please try again.');
      const portal = `MASV recognises this portal${result.name ? ` as “${result.name}”` : ''}.`;
      if (!result.apiKeySet) return setChecked(`${portal} The MASV key has not been added yet, so completed uploads cannot be confirmed and no invitations are sent.`);
      if (!result.keyAccepted) return setChecked(`${portal} MASV did not accept the saved key for this portal; check that it belongs to the same MASV team.`);
      if (result.unmatchedFields?.length) return setChecked(`${portal} The key works, but the portal form requires fields the website cannot fill in: ${result.unmatchedFields.join(', ')}.`);
      if (result.orderReferenceField === false) return setChecked(`${portal} The key works, but the portal form has no field named orvell_order_reference yet, so the order reference is carried only in the package name and message.`);
      setChecked(`${portal} The key works${result.formFields ? ' and the portal form can be filled in from the customer’s project information' : ''}. No upload has been tested by this check.`);
    },
    onError: () => setChecked('The check could not be run. Nothing was changed.'),
  });
  return (
    <section className="admin-panel" aria-labelledby="upload-portal-heading">
      <h2 id="upload-portal-heading">Customer uploads</h2>
      <p className="admin-muted">{settings.masv_upload_portal_url
        ? 'Each new paid order gets its own personal upload invitation by email. Customers upload on this website and their files go into this portal; the portal address itself is never shown to them.'
        : 'No portal address is saved, so upload invitations are not created or emailed yet. Once it is saved and the MASV key is added, new paid orders get one automatically, and you can issue one for an existing order from its page.'}</p>
      <form
        key={settings.masv_upload_portal_url ?? ''}
        className="admin-form admin-gap"
        onSubmit={(event) => {
          event.preventDefault();
          const link = normaliseLink(String(new FormData(event.currentTarget).get('masv_upload_portal_url') ?? ''));
          if (!link.ok) return void toast.error('Enter a secure address that starts with https://, or leave the field empty.');
          save.mutate(link.value);
        }}
      >
        <div className="form-field form-wide"><label htmlFor="masv_upload_portal_url">MASV upload portal address</label><input id="masv_upload_portal_url" name="masv_upload_portal_url" type="url" inputMode="url" placeholder="https://" maxLength={2000} defaultValue={settings.masv_upload_portal_url ?? ''} /></div>
        <div className="form-wide admin-head-actions">
          <Button type="submit" className="studio-button" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save address'}</Button>
          <Button type="button" variant="outline" className="studio-button" disabled={check.isPending || !settings.masv_upload_portal_url} onClick={() => check.mutate()}>{check.isPending ? 'Checking…' : 'Check with MASV'}</Button>
        </div>
      </form>
      {checked && <p className="admin-muted admin-gap" role="status">{checked}</p>}
    </section>
  );
}
