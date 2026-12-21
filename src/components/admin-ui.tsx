import { Link, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { paymentLabels, workflowLabels, workflowStatuses, type PaymentStatus, type WorkflowStatus } from '@/lib/order-workflow';

export function AdminHeading({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="admin-head">
      <div><p className="eyebrow text-olive">{eyebrow}</p><h1>{title}</h1></div>
      {children && <div className="admin-head-actions">{children}</div>}
    </div>
  );
}

const workflowTone: Record<WorkflowStatus, string> = { awaiting_file_upload: 'wait', files_received: 'progress', awaiting_editing: 'wait', editing_in_progress: 'progress', quality_control: 'progress', ready_for_delivery: 'progress', delivered: 'done', completed: 'done' };
const paymentTone = { pending: 'wait', paid: 'done', failed: 'alert', refunded: 'alert', waived_test: 'progress' } as Record<PaymentStatus, string>;

export function WorkflowBadge({ status }: { status: WorkflowStatus }) {
  return <span className="admin-badge" data-tone={workflowTone[status]}>{workflowLabels[status]}</span>;
}

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  return <span className="admin-badge" data-tone={paymentTone[status]}>{paymentLabels[status]}</span>;
}

export function WorkflowSteps({ status }: { status: WorkflowStatus }) {
  const current = workflowStatuses.indexOf(status);
  return (
    <ol className="admin-steps" aria-label="Project workflow">
      {workflowStatuses.map((step, index) => (
        <li key={step} data-state={index < current ? 'done' : index === current ? 'current' : 'todo'} aria-current={index === current ? 'step' : undefined}>
          <span className="admin-step-number">{String(index + 1).padStart(2, '0')}</span>
          <span>{workflowLabels[step]}</span>
        </li>
      ))}
    </ol>
  );
}

export function formatDate(value: string | null, withTime = false): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-GB', withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(new Date(value));
}

export function ConfirmDelete({ label, title, description, onConfirm, disabled }: { label: string; title: string; description: string; onConfirm: () => void; disabled?: boolean }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild><Button variant="ghost" size="sm" disabled={disabled}>{label}</Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription>{description}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={onConfirm}>{label}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function AdminError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="admin-empty" role="alert">
      <h2>This page could not be loaded.</h2>
      <p>Please try again. If it keeps happening, sign out and back in.</p>
      <Button variant="outline" className="studio-button mt-6" onClick={() => { void router.invalidate(); reset(); }}>Try Again</Button>
    </div>
  );
}

export function AdminNotFound() {
  return (
    <div className="admin-empty">
      <h2>Nothing was found here.</h2>
      <p>The record may have been removed.</p>
      <Button asChild variant="outline" className="studio-button mt-6"><Link to="/admin/orders">Back to Orders</Link></Button>
    </div>
  );
}

/** Lists what a section cannot do yet, so nothing unfinished is mistaken for working. */
export function PendingList({ items }: { items: { title: string; detail: string }[] }) {
  return (
    <section className="admin-panel admin-pending" aria-label="Pending features">
      <h2>Not available yet</h2>
      <ul>
        {items.map((item) => (
          <li key={item.title}><span className="admin-badge" data-tone="wait">Pending</span><div><p className="admin-pending-title">{item.title}</p><p className="admin-muted">{item.detail}</p></div></li>
        ))}
      </ul>
    </section>
  );
}
