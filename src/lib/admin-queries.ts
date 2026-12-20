import { queryOptions } from '@tanstack/react-query';
import { notFound } from '@tanstack/react-router';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { getConnectionStatuses, getEngineApprovalKey } from './admin-connections.functions';
import { listEnquiries } from './admin-messages.functions';

// Every read here runs as the signed-in user, so the database's own access rules decide what comes back.
export type Photographer = Tables<'photographers'>;
export type InternalNote = Tables<'order_internal_notes'>;
export type OrderRow = Tables<'orders'> & { photographer: Pick<Photographer, 'id' | 'name' | 'business_name' | 'email' | 'phone'> | null };

const ORDER_SELECT = '*, photographer:photographers(id, name, business_name, email, phone)';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ordersQuery = () =>
  queryOptions({
    queryKey: ['admin', 'orders'],
    queryFn: async (): Promise<OrderRow[]> => {
      const { data, error } = await supabase.from('orders').select(ORDER_SELECT).order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });

export const orderQuery = (orderId: string) =>
  queryOptions({
    queryKey: ['admin', 'orders', orderId],
    queryFn: async (): Promise<OrderRow> => {
      if (!UUID.test(orderId)) throw notFound();
      const { data, error } = await supabase.from('orders').select(ORDER_SELECT).eq('id', orderId).maybeSingle();
      if (error) throw error;
      if (!data) throw notFound();
      return data;
    },
  });

export const notesQuery = (orderId: string) =>
  queryOptions({
    queryKey: ['admin', 'notes', orderId],
    queryFn: async (): Promise<InternalNote[]> => {
      if (!UUID.test(orderId)) return [];
      const { data, error } = await supabase.from('order_internal_notes').select('*').eq('order_id', orderId).order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });

export const photographersQuery = () =>
  queryOptions({
    queryKey: ['admin', 'photographers'],
    queryFn: async (): Promise<Photographer[]> => {
      const { data, error } = await supabase.from('photographers').select('*').order('business_name');
      if (error) throw error;
      return data;
    },
  });

export type PaymentException = Tables<'stripe_payment_exceptions'> & { order: { id: string; order_reference: string } | null };

export const paymentExceptionsQuery = () =>
  queryOptions({
    queryKey: ['admin', 'payment-exceptions'],
    queryFn: async (): Promise<PaymentException[]> => {
      const { data, error } = await supabase.from('stripe_payment_exceptions').select('*, order:orders(id, order_reference)').order('created_at', { ascending: false }).limit(500);
      if (error) throw error;
      return data;
    },
  });

export const enquiriesQuery = () => queryOptions({ queryKey: ['admin', 'enquiries'], queryFn: () => listEnquiries() });

/** Plain-language message for a failed save. */
export function saveErrorMessage(error: unknown): string {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === '23505') return 'A photographer with this email already exists.';
  if (code === '23503') return 'This photographer has orders, so they cannot be removed.';
  if (code === '42501') return 'Your account is not allowed to make this change.';
  return 'The change could not be saved. Please try again.';
}

export const adminSettingsQuery = () =>
  queryOptions({
    queryKey: ['admin', 'settings'],
    queryFn: async (): Promise<Tables<'admin_settings'>> => {
      const { data, error } = await supabase.from('admin_settings').select('*').single();
      if (error) throw error;
      return data;
    },
  });

export type DeliveryRow = Pick<Tables<'order_deliveries'>, 'id' | 'order_id' | 'delivery_version' | 'photo_count' | 'manifest_checksum' | 'recipient_email' | 'status' | 'rejection_reason' | 'staged_at' | 'approved_at' | 'rejected_at' | 'dispatched_at' | 'downloaded_at' | 'download_link_received_at' | 'download_email_sent_at' | 'download_email_attempts' | 'download_email_last_error' | 'download_email_failed_at'>;
const DELIVERY_COLUMNS = 'id, order_id, delivery_version, photo_count, manifest_checksum, recipient_email, status, rejection_reason, staged_at, approved_at, rejected_at, dispatched_at, downloaded_at, download_link_received_at, download_email_sent_at, download_email_attempts, download_email_last_error, download_email_failed_at';

/** Every version handed in for one order, newest first. */
export const deliveriesQuery = (orderId: string) =>
  queryOptions({
    queryKey: ['admin', 'deliveries', orderId],
    queryFn: async (): Promise<DeliveryRow[]> => {
      if (!UUID.test(orderId)) return [];
      const { data, error } = await supabase.from('order_deliveries').select(DELIVERY_COLUMNS).eq('order_id', orderId).order('staged_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });

export type ReviewItem = Pick<DeliveryRow, 'id' | 'order_id' | 'delivery_version' | 'photo_count' | 'staged_at'> & { order: { order_reference: string } | null };

/** Deliveries waiting for the owner's quality check, oldest first. */
export const reviewQueueQuery = () =>
  queryOptions({
    queryKey: ['admin', 'deliveries', 'review-queue'],
    queryFn: async (): Promise<ReviewItem[]> => {
      const { data, error } = await supabase.from('order_deliveries').select('id, order_id, delivery_version, photo_count, staged_at, order:orders(order_reference)').eq('status', 'staged').order('staged_at').limit(200);
      if (error) throw error;
      return data;
    },
  });

export const connectionsQuery = () => queryOptions({ queryKey: ['admin', 'connections'], queryFn: () => getConnectionStatuses() });
export const engineApprovalKeyQuery = () => queryOptions({ queryKey: ['admin', 'engine-approval-key'], queryFn: () => getEngineApprovalKey() });

export type UploadInvitationRow = Pick<Tables<'upload_invitations'>, 'id' | 'status' | 'reason' | 'expires_at' | 'email_sent_at' | 'opened_at' | 'completed_at' | 'revoked_at' | 'created_at'>;
export type UploadAttemptRow = Pick<Tables<'upload_attempts'>, 'id' | 'invitation_id' | 'masv_package_id' | 'status' | 'file_count' | 'total_bytes' | 'started_at' | 'reported_at' | 'verified_at' | 'last_checked_at' | 'failure_reason'>;

/** The upload invitations of one order, newest first, with every upload started through them. */
export const orderUploadsQuery = (orderId: string) =>
  queryOptions({
    queryKey: ['admin', 'uploads', orderId],
    queryFn: async (): Promise<{ invitations: UploadInvitationRow[]; attempts: UploadAttemptRow[] }> => {
      if (!UUID.test(orderId)) return { invitations: [], attempts: [] };
      const [invitations, attempts] = await Promise.all([
        supabase.from('upload_invitations').select('id, status, reason, expires_at, email_sent_at, opened_at, completed_at, revoked_at, created_at').eq('order_id', orderId).order('created_at', { ascending: false }),
        supabase.from('upload_attempts').select('id, invitation_id, masv_package_id, status, file_count, total_bytes, started_at, reported_at, verified_at, last_checked_at, failure_reason').eq('order_id', orderId).order('started_at', { ascending: false }).limit(50),
      ]);
      if (invitations.error) throw invitations.error;
      if (attempts.error) throw attempts.error;
      return { invitations: invitations.data, attempts: attempts.data };
    },
  });
