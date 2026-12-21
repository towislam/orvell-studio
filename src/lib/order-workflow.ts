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

// `waived_test` (owner test order, no payment) is added by the Phase 1 schema change; listed here already so the
// label exists the moment the generated types include it. It is never revenue: revenue counts `paid` only.
export const paymentLabels = {
  pending: 'Pending',
  paid: 'Paid',
  failed: 'Failed',
  refunded: 'Refunded',
  waived_test: 'Owner test (no payment)',
} as Record<PaymentStatus, string>;

/** Statuses an administrator may pick by hand. An owner test order is made only by createOwnerTestOrder. */
export const editablePaymentStatuses: readonly PaymentStatus[] = paymentStatuses.filter((status) => (status as string) !== 'waived_test');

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

export function nextStatus(status: WorkflowStatus): WorkflowStatus | null {
  return workflowStatuses[workflowStatuses.indexOf(status) + 1] ?? null;
}

type AnalyticsOrder = SummaryOrder & { package_name: string; created_at: string; upload_received_at: string | null; delivered_at: string | null };

/** Orders and paid revenue per calendar month of the order date, oldest first. */
export function monthlyTotals(orders: readonly AnalyticsOrder[]) {
  const months = new Map<string, { month: string; orders: number; paidPence: number }>();
  for (const order of orders) {
    const month = order.created_at.slice(0, 7);
    const entry = months.get(month) ?? { month, orders: 0, paidPence: 0 };
    entry.orders += 1;
    if (order.payment_status === 'paid') entry.paidPence += order.amount_pence;
    months.set(month, entry);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** Orders and paid revenue per package name, most ordered first. */
export function packageTotals(orders: readonly AnalyticsOrder[]) {
  const totals = new Map<string, { name: string; orders: number; paidPence: number }>();
  for (const order of orders) {
    const entry = totals.get(order.package_name) ?? { name: order.package_name, orders: 0, paidPence: 0 };
    entry.orders += 1;
    if (order.payment_status === 'paid') entry.paidPence += order.amount_pence;
    totals.set(order.package_name, entry);
  }
  return [...totals.values()].sort((a, b) => b.orders - a.orders || a.name.localeCompare(b.name));
}

export function paymentTotals(orders: readonly SummaryOrder[]) {
  const totals = Object.fromEntries(paymentStatuses.map((status) => [status, { count: 0, pence: 0 }])) as Record<PaymentStatus, { count: number; pence: number }>;
  for (const order of orders) {
    totals[order.payment_status].count += 1;
    totals[order.payment_status].pence += order.amount_pence;
  }
  return totals;
}

/** Mean days from files received to delivered, over orders that have both times; null when none do. */
export function averageTurnaroundDays(orders: readonly AnalyticsOrder[]): number | null {
  const spans = orders.flatMap((order) => (order.upload_received_at && order.delivered_at ? [(Date.parse(order.delivered_at) - Date.parse(order.upload_received_at)) / 86_400_000] : []));
  return spans.length ? spans.reduce((sum, days) => sum + days, 0) / spans.length : null;
}

export type TransferState = 'upload_link_needed' | 'waiting_for_files' | 'files_received' | 'delivery_link_added' | 'delivered';
export const transferLabels: Record<TransferState, string> = {
  upload_link_needed: 'Upload link needed',
  waiting_for_files: 'Waiting for files',
  files_received: 'Files received',
  delivery_link_added: 'Delivery link added',
  delivered: 'Delivered',
};

/** Where an order stands for file transfer, from its stage and the two stored links. */
export function transferState(order: { workflow_status: WorkflowStatus; masv_upload_link: string | null; delivery_link: string | null }): TransferState {
  const stage = workflowStatuses.indexOf(order.workflow_status);
  if (stage >= workflowStatuses.indexOf('delivered')) return 'delivered';
  if (stage < workflowStatuses.indexOf('files_received')) return order.masv_upload_link ? 'waiting_for_files' : 'upload_link_needed';
  return order.delivery_link ? 'delivery_link_added' : 'files_received';
}
