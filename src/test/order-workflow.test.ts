import { describe, expect, it } from 'vitest';
import { filterOrders, normaliseLink, parsePoundsToPence, statusTimestamps, summariseOrders, workflowStatuses } from '@/lib/order-workflow';

const photographer = { name: 'Amy Hart', business_name: 'Hart Weddings', email: 'amy@example.com' };
const orders = [
  { order_reference: 'ORV-2026-0001', package_name: 'SIGNATURE', workflow_status: 'editing_in_progress', payment_status: 'paid', amount_pence: 32000, photographer },
  { order_reference: 'ORV-2026-0002', package_name: 'CLASSIC', workflow_status: 'completed', payment_status: 'paid', amount_pence: 20000, photographer },
  { order_reference: 'ORV-2026-0003', package_name: 'ESSENTIAL', workflow_status: 'awaiting_file_upload', payment_status: 'pending', amount_pence: 12000, photographer: null },
  { order_reference: 'ORV-2026-0004', package_name: 'PREMIUM', workflow_status: 'delivered', payment_status: 'refunded', amount_pence: 40000, photographer },
] as const;

describe('dashboard overview', () => {
  it('tracks the eight workflow stages in order', () => {
    expect(workflowStatuses).toEqual(['awaiting_file_upload', 'files_received', 'awaiting_editing', 'editing_in_progress', 'quality_control', 'ready_for_delivery', 'delivered', 'completed']);
  });
  it('counts revenue only from paid orders', () => {
    expect(summariseOrders(orders).paidRevenuePence).toBe(52000);
  });
  it('counts total, active and completed projects', () => {
    expect(summariseOrders(orders)).toMatchObject({ total: 4, active: 3, completed: 1 });
  });
  it('shows zero everywhere when there are no orders', () => {
    expect(summariseOrders([])).toMatchObject({ total: 0, active: 0, completed: 0, paidRevenuePence: 0 });
  });
});

describe('order search and filters', () => {
  it('searches reference, package and photographer', () => {
    expect(filterOrders(orders, { q: '0003' })).toHaveLength(1);
    expect(filterOrders(orders, { q: 'hart' })).toHaveLength(3);
    expect(filterOrders(orders, { q: 'signature' })).toHaveLength(1);
  });
  it('combines workflow and payment filters', () => {
    expect(filterOrders(orders, { payment: 'paid' })).toHaveLength(2);
    expect(filterOrders(orders, { payment: 'paid', status: 'completed' }).map((o) => o.order_reference)).toEqual(['ORV-2026-0002']);
  });
});

describe('order entry rules', () => {
  it('accepts only secure web addresses as file links', () => {
    expect(normaliseLink(' https://get.massive.io/abc ')).toEqual({ ok: true, value: 'https://get.massive.io/abc' });
    expect(normaliseLink('')).toEqual({ ok: true, value: null });
    expect(normaliseLink('javascript:alert(1)')).toEqual({ ok: false });
    expect(normaliseLink('http://example.com')).toEqual({ ok: false });
  });
  it('turns pounds into whole pence', () => {
    expect(parsePoundsToPence('320')).toBe(32000);
    expect(parsePoundsToPence('£120.50')).toBe(12050);
    expect(parsePoundsToPence('abc')).toBeNull();
    expect(parsePoundsToPence('-5')).toBeNull();
  });
  it('records arrival and delivery times once', () => {
    const blank = { upload_received_at: null, delivered_at: null };
    expect(statusTimestamps(blank, 'awaiting_file_upload', 'now')).toEqual({});
    expect(statusTimestamps(blank, 'files_received', 'now')).toEqual({ upload_received_at: 'now' });
    expect(statusTimestamps(blank, 'delivered', 'now')).toEqual({ upload_received_at: 'now', delivered_at: 'now' });
    expect(statusTimestamps({ upload_received_at: 'earlier', delivered_at: 'earlier' }, 'completed', 'now')).toEqual({});
  });
});

import { averageTurnaroundDays, monthlyTotals, nextStatus, packageTotals, paymentTotals, transferState } from '@/lib/order-workflow';

const dated = [
  { package_name: 'SIGNATURE', workflow_status: 'completed', payment_status: 'paid', amount_pence: 32000, created_at: '2026-11-03T10:00:00Z', upload_received_at: '2026-11-04T00:00:00Z', delivered_at: '2026-11-06T00:00:00Z' },
  { package_name: 'SIGNATURE', workflow_status: 'delivered', payment_status: 'paid', amount_pence: 32000, created_at: '2026-12-01T10:00:00Z', upload_received_at: '2026-12-02T00:00:00Z', delivered_at: '2026-12-06T00:00:00Z' },
  { package_name: 'CLASSIC', workflow_status: 'awaiting_file_upload', payment_status: 'pending', amount_pence: 20000, created_at: '2026-12-09T10:00:00Z', upload_received_at: null, delivered_at: null },
] as const;

describe('analytics and payments', () => {
  it('groups orders and paid revenue by month', () => {
    expect(monthlyTotals(dated)).toEqual([{ month: '2026-11', orders: 1, paidPence: 32000 }, { month: '2026-12', orders: 2, paidPence: 32000 }]);
  });
  it('groups orders and paid revenue by package', () => {
    expect(packageTotals(dated)).toEqual([{ name: 'SIGNATURE', orders: 2, paidPence: 64000 }, { name: 'CLASSIC', orders: 1, paidPence: 0 }]);
  });
  it('totals each payment status separately', () => {
    expect(paymentTotals(dated)).toMatchObject({ paid: { count: 2, pence: 64000 }, pending: { count: 1, pence: 20000 }, failed: { count: 0, pence: 0 }, refunded: { count: 0, pence: 0 } });
  });
  it('averages turnaround only over delivered orders', () => {
    expect(averageTurnaroundDays(dated)).toBe(3);
    expect(averageTurnaroundDays([])).toBeNull();
  });
});

describe('project and transfer tracking', () => {
  it('moves one stage at a time and stops at completed', () => {
    expect(nextStatus('awaiting_file_upload')).toBe('files_received');
    expect(nextStatus('delivered')).toBe('completed');
    expect(nextStatus('completed')).toBeNull();
  });
  it('derives the transfer state from stage and links', () => {
    expect(transferState({ workflow_status: 'awaiting_file_upload', masv_upload_link: null, delivery_link: null })).toBe('upload_link_needed');
    expect(transferState({ workflow_status: 'awaiting_file_upload', masv_upload_link: 'https://x', delivery_link: null })).toBe('waiting_for_files');
    expect(transferState({ workflow_status: 'quality_control', masv_upload_link: 'https://x', delivery_link: null })).toBe('files_received');
    expect(transferState({ workflow_status: 'ready_for_delivery', masv_upload_link: 'https://x', delivery_link: 'https://y' })).toBe('delivery_link_added');
    expect(transferState({ workflow_status: 'completed', masv_upload_link: null, delivery_link: null })).toBe('delivered');
  });
});
