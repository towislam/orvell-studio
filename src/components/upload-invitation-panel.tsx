import { isProductionOrder } from '@/lib/test-orders';
import { useServerFn } from '@tanstack/react-start';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/components/admin-ui';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { issueOrderUploadInvitation, recheckOrderUploadsWithMasv, revokeOrderUploadInvitation, withdrawOrderPortfolioPermission } from '@/lib/admin-upload.functions';
import { portfolioPermissionStatus, type PermissionStatus } from '@/lib/portfolio-permission';
import { orderUploadsQuery, type OrderRow } from '@/lib/admin-queries';
import { invitationState, type InvitationState, type InvitationStatus } from '@/lib/upload-invitations';

const stateLabels: Record<InvitationState, string> = { active: 'Waiting for upload', expired: 'Expired', completed: 'Upload confirmed by MASV', revoked: 'Cancelled' };
const stateTones: Record<InvitationState, string> = { active: 'wait', expired: 'alert', completed: 'done', revoked: 'alert' };
const attemptLabels: Record<string, string> = {
  started: 'Started, not finished',
  reported: 'Browser says finished; MASV has not confirmed',
  verified: 'Confirmed by MASV',
  extra: 'Extra package confirmed by MASV',
  late: 'Confirmed by MASV after the allowance',
  failed: 'Stopped or failed',
  abandoned: 'Abandoned for a newer attempt',
};
const issueMessages: Record<string, string> = {
  sent: 'A new invitation was created and emailed to the customer. Any earlier link has stopped working.',
  uploads_not_ready: 'Uploads are not set up yet, so no invitation was created. Add the MASV portal address in Settings and the MASV key first.',
  order_not_eligible: 'Invitations are only created for paid orders.',
  email_suppressed: 'The invitation was created, but this address can no longer be emailed (it bounced, reported spam or unsubscribed).',
  email_failed: 'The invitation was created, but the email could not be sent. Try again; a new link replaces this one.',
  failed: 'The invitation could not be created. Nothing was sent.',
};

const permissionLabels: Record<PermissionStatus, string> = { yes: 'YES', no: 'NO', withdrawn: 'NO (withdrawn)', unanswered: 'Not answered' };
const permissionTones: Record<PermissionStatus, string> = { yes: 'done', no: 'wait', withdrawn: 'alert', unanswered: 'wait' };
const withdrawMessages: Record<string, string> = {
  withdrawn: 'Permission withdrawn. This order now counts as NO for portfolio and marketing use.',
  already_withdrawn: 'Permission had already been withdrawn for this order.',
  not_given: 'This order has no YES to withdraw.',
};

const gigabytes = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

/** The customer's upload for one order: the invitation, every attempt, and what MASV has confirmed. */
export function UploadInvitationPanel({ order }: { order: OrderRow }) {
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery(orderUploadsQuery(order.id));
  const issue = useServerFn(issueOrderUploadInvitation);
  const revoke = useServerFn(revokeOrderUploadInvitation);
  const recheck = useServerFn(recheckOrderUploadsWithMasv);
  const withdraw = useServerFn(withdrawOrderPortfolioPermission);
  const permission = portfolioPermissionStatus(order);
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ['admin', 'uploads', order.id], refetchType: 'all' }), queryClient.invalidateQueries({ queryKey: ['admin', 'orders'], refetchType: 'all' })]);

  const issuing = useMutation({
    mutationFn: () => issue({ data: { orderId: order.id } }),
    onSuccess: async (result) => {
      await refresh();
      const message = issueMessages[result.outcome] ?? issueMessages['failed'] ?? '';
      if (result.outcome === 'sent') toast.success(message);
      else toast.error(message);
    },
    onError: () => toast.error(issueMessages['failed'] ?? ''),
  });
  const revoking = useMutation({
    mutationFn: () => revoke({ data: { orderId: order.id } }),
    onSuccess: async (result) => { await refresh(); toast.success(result.revoked ? 'The invitation was cancelled. Its link no longer works.' : 'There was no usable invitation to cancel.'); },
    onError: () => toast.error('The invitation could not be cancelled. Please try again.'),
  });
  const checking = useMutation({
    mutationFn: () => recheck({ data: { orderId: order.id } }),
    onSuccess: async (result) => {
      await refresh();
      if (!result.masvReachable) toast.error('MASV could not be asked just now. Nothing was changed.');
      else if (result.open === 0) toast.message('There is no unfinished upload to check.');
      else toast.message(result.confirmed > 0 ? 'MASV confirmed a completed upload. The order has been updated.' : 'MASV has not confirmed a completed upload for this order.');
    },
    onError: () => toast.error('The check could not be run. Nothing was changed.'),
  });

  const withdrawing = useMutation({
    mutationFn: () => withdraw({ data: { orderId: order.id } }),
    onSuccess: async (result) => {
      await refresh();
      const message = withdrawMessages[result.outcome];
      if (message && result.outcome !== 'not_given') toast.success(message);
      else toast.error(message ?? 'The withdrawal could not be saved. Nothing was changed.');
    },
    onError: () => toast.error('The withdrawal could not be saved. Nothing was changed.'),
  });

  const current = data.invitations[0];
  const state = current ? invitationState({ status: current.status as InvitationStatus, expiresAt: current.expires_at }, new Date()) : null;
  const attempts = current ? data.attempts.filter((attempt) => attempt.invitation_id === current.id) : [];
  const pending = data.attempts.some((attempt) => attempt.status === 'started' || attempt.status === 'reported');
  const working = issuing.isPending || revoking.isPending || checking.isPending || withdrawing.isPending;
  const paid = isProductionOrder(order);

  return (
    <section className="admin-panel" aria-labelledby="upload-heading">
      <h2 id="upload-heading">Customer upload</h2>
      {!current || !state ? (
        <p className="admin-muted">{paid ? 'No upload invitation has been created for this order.' : 'Upload invitations are only created for paid orders.'}</p>
      ) : (
        <>
          <p className="admin-gap"><span className="admin-badge" data-tone={stateTones[state]}>{stateLabels[state]}</span></p>
          <dl className="admin-facts">
            <div><dt>Created</dt><dd>{formatDate(current.created_at, true)}</dd></div>
            <div><dt>Emailed to customer</dt><dd>{current.email_sent_at ? formatDate(current.email_sent_at, true) : 'Not sent'}</dd></div>
            <div><dt>Link opened</dt><dd>{formatDate(current.opened_at, true)}</dd></div>
            <div><dt>{state === 'expired' ? 'Expired' : 'Valid until'}</dt><dd>{formatDate(current.expires_at, true)}</dd></div>
            {current.completed_at && <div><dt>Upload completed</dt><dd>{formatDate(current.completed_at, true)}</dd></div>}
            <div><dt>Wedding date</dt><dd>{formatDate(order.wedding_date)}</dd></div>
            <div><dt>Project name</dt><dd>{order.project_name || '—'}</dd></div>
            <div><dt>Editing style</dt><dd>{order.editing_style || '—'}</dd></div>
            <div><dt>Portfolio &amp; marketing permission</dt><dd>{order.portfolio_permission === true ? 'YES' : order.portfolio_permission === false ? 'NO' : 'Not answered'}</dd></div>
            {order.portfolio_permission_at && <div><dt>Customer answered</dt><dd>{formatDate(order.portfolio_permission_at, true)}</dd></div>}
            <div><dt>Current permission status</dt><dd><span className="admin-badge" data-tone={permissionTones[permission]}>{permissionLabels[permission]}</span></dd></div>
            {order.portfolio_permission_withdrawn_at && <div><dt>Permission withdrawn</dt><dd>{formatDate(order.portfolio_permission_withdrawn_at, true)}, recorded by an administrator</dd></div>}
            <div><dt>Project information</dt><dd>{order.project_info_submitted_at ? `Submitted ${formatDate(order.project_info_submitted_at, true)}` : 'Not submitted'}</dd></div>
          </dl>
          {attempts.length > 0 && (
            <ul className="admin-list admin-gap">
              {attempts.map((attempt) => (
                <li key={attempt.id}>{formatDate(attempt.started_at, true)}: {attemptLabels[attempt.status] ?? attempt.status}. {attempt.file_count.toLocaleString('en-GB')} files, {gigabytes(attempt.total_bytes)}. <span className="admin-muted">MASV package {attempt.masv_package_id}</span></li>
              ))}
            </ul>
          )}
          {data.invitations.length > 1 && <p className="admin-muted admin-gap">{data.invitations.length - 1} earlier {data.invitations.length === 2 ? 'invitation' : 'invitations'} for this order no longer work.</p>}
        </>
      )}
      {paid && (
        <div className="admin-head-actions admin-gap">
          <Button type="button" variant="outline" className="studio-button" disabled={working} onClick={() => issuing.mutate()}>{issuing.isPending ? 'Sending…' : current ? 'Issue New Invitation' : 'Issue Invitation'}</Button>
          {pending && <Button type="button" variant="outline" className="studio-button" disabled={working} onClick={() => checking.mutate()}>{checking.isPending ? 'Checking…' : 'Check with MASV'}</Button>}
          {state === 'active' && <Button type="button" variant="outline" className="studio-button" disabled={working} onClick={() => revoking.mutate()}>{revoking.isPending ? 'Cancelling…' : 'Cancel Invitation'}</Button>}
        </div>
      )}
      {permission === 'yes' && (
        <div className="admin-head-actions admin-gap">
          <AlertDialog>
            <AlertDialogTrigger asChild><Button type="button" variant="outline" className="studio-button" disabled={working}>{withdrawing.isPending ? 'Saving…' : 'Withdraw Permission'}</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Withdraw portfolio and marketing permission?</AlertDialogTitle>
                <AlertDialogDescription>Use this when the customer has asked to withdraw their YES for order {order.order_reference}. The order will count as NO from now on. Their original answer and its date are kept, the withdrawal time is recorded, and it cannot be changed back here. The order, payment, delivery and files are not affected.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep Permission</AlertDialogCancel>
                <AlertDialogAction onClick={() => withdrawing.mutate()}>Withdraw Permission</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
      <p className="admin-muted admin-gap">An order is marked as received only when MASV itself reports the package as complete. The customer’s link is never shown here; it exists only in their email.</p>
    </section>
  );
}
