import { Constants, type Enums } from '@/integrations/supabase/types';

export type WorkflowStatus = Enums<'workflow_status'>;
export type PaymentStatus = Enums<'payment_status'>;

/** The eight stages, in the order a project moves through them. */
export const workflowStatuses: readonly WorkflowStatus[] = Constants.public.Enums.workflow_status;
export const paymentStatuses: readonly PaymentStatus[] = Constants.public.Enums.payment_status;

export const workflowLabels: Record<WorkflowStatus, string> = {
  awaiting_file_upload: 'Awaiting file upload',
  files_received: 'Files received',
  awaiting_editing: 'Awaiting editing',
  editing_in_progress: 'Editing in progress',
  quality_control: 'Quality control',
  ready_for_delivery: 'Ready for delivery',
  delivered: 'Delivered',
  completed: 'Completed',
};

export const paymentLabels: Record<PaymentStatus, string> = {
  pending: 'Pending',
  paid: 'Paid',
  failed: 'Failed',
  refunded: 'Refunded',
};

export function isWorkflowStatus(value: unknown): value is WorkflowStatus {
  return typeof value === 'string' && (workflowStatuses as readonly string[]).includes(value);
}

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === 'string' && (paymentStatuses as readonly string[]).includes(value);
}

type SummaryOrder = { workflow_status: WorkflowStatus; payment_status: PaymentStatus; amount_pence: number };

/** Overview figures. Revenue counts only orders marked paid; a project is active until it is marked completed. */
export function summariseOrders(orders: readonly SummaryOrder[]) {
  const byStatus = Object.fromEntries(workflowStatuses.map((status) => [status, 0])) as Record<WorkflowStatus, number>;
  let completed = 0;
  let paidRevenuePence = 0;
  for (const order of orders) {
    byStatus[order.workflow_status] += 1;
    if (order.workflow_status === 'completed') completed += 1;
    if (order.payment_status === 'paid') paidRevenuePence += order.amount_pence;
  }
  return { total: orders.length, active: orders.length - completed, completed, paidRevenuePence, byStatus };
}

export function formatPence(pence: number, currency = 'gbp'): string {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency.toUpperCase() }).format(pence / 100);
}

/** "320" or "320.50" to whole pence; null when it is not a plain amount. */
export function parsePoundsToPence(raw: string): number | null {
  const value = raw.trim().replace(/^£/, '');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) return null;
  return Math.round(Number(value) * 100);
}

/** File links are stored as text and later shown as clickable links, so only secure web addresses are accepted. */
export function normaliseLink(raw: string): { ok: true; value: string | null } | { ok: false } {
  const value = raw.trim();
  if (!value) return { ok: true, value: null };
  try {
    return new URL(value).protocol === 'https:' ? { ok: true, value } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** Records when files first arrived and when the project was first delivered; never overwrites an existing time. */
export function statusTimestamps(order: { upload_received_at: string | null; delivered_at: string | null }, next: WorkflowStatus, now: string) {
  const stage = workflowStatuses.indexOf(next);
  const stamps: { upload_received_at?: string; delivered_at?: string } = {};
  if (!order.upload_received_at && stage >= workflowStatuses.indexOf('files_received')) stamps.upload_received_at = now;
  if (!order.delivered_at && stage >= workflowStatuses.indexOf('delivered')) stamps.delivered_at = now;
  return stamps;
}

type FilterOrder = SummaryOrder & { order_reference: string; package_name: string; photographer: { name: string; business_name: string; email: string } | null };

export function filterOrders<T extends FilterOrder>(orders: readonly T[], filters: { q?: string; status?: WorkflowStatus; payment?: PaymentStatus }): T[] {
  const needle = filters.q?.trim().toLowerCase() ?? '';
  return orders.filter((order) => {
    if (filters.status && order.workflow_status !== filters.status) return false;
    if (filters.payment && order.payment_status !== filters.payment) return false;
    if (!needle) return true;
    const haystack = [order.order_reference, order.package_name, order.photographer?.name, order.photographer?.business_name, order.photographer?.email];
    return haystack.some((text) => text?.toLowerCase().includes(needle));
  });
}
