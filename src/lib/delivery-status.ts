// Delivery review wording shared by the order page and File Transfers.
export const deliveryStatuses = ['staged', 'approved', 'approval_invalid', 'rejected', 'superseded', 'dispatched', 'downloaded'] as const;
export type DeliveryStatus = (typeof deliveryStatuses)[number];

export const deliveryLabels: Record<DeliveryStatus, string> = {
  staged: 'Ready for QC',
  approved: 'Approved, waiting to send',
  approval_invalid: 'Approval refused by the engine',
  rejected: 'Rejected',
  superseded: 'Superseded',
  dispatched: 'Sent by MASV',
  downloaded: 'Downloaded',
};

export const deliveryTones: Record<DeliveryStatus, string> = { staged: 'alert', approved: 'progress', approval_invalid: 'alert', rejected: 'wait', superseded: 'wait', dispatched: 'done', downloaded: 'done' };

export function asDeliveryStatus(value: string): DeliveryStatus {
  return (deliveryStatuses as readonly string[]).includes(value) ? (value as DeliveryStatus) : 'superseded';
}

/** Only these can still lead to a transfer; rejected, superseded and used approvals never can. */
export function canDispatch(status: string): boolean {
  return status === 'approved';
}

/** Newest delivery per order, from rows already sorted newest first. */
export function latestDeliveryByOrder<T extends { order_id: string }>(rows: readonly T[]): Map<string, T> {
  const latest = new Map<string, T>();
  for (const row of rows) if (!latest.has(row.order_id)) latest.set(row.order_id, row);
  return latest;
}
