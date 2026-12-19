import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { Json } from '@/integrations/supabase/types';
import { deliveryPublicKeyHex, verifyApproval } from '@/lib/delivery-approval';
import { alertOwner, notifyDeliverySent, notifyDeliveryStaged } from '@/lib/notifications.server';
import { handleEngineRequest, type DeliveryRecord, type EngineDeps, type PendingDelivery, type RpcResult, type StoredResponse } from '@/lib/engine-api';

export const DELIVERY_SELECT = 'id, order_id, delivery_version, photo_count, manifest_checksum, recipient_email, status, staged_at, rejection_reason, rejected_at, approved_at, approval_nonce, approval_payload, approval_signature, order:orders!inner(order_reference, photographer:photographers!inner(email))';

export type DeliveryRow = {
  id: string; order_id: string; delivery_version: string; photo_count: number; manifest_checksum: string; recipient_email: string; status: string; staged_at: string;
  rejection_reason: string | null; rejected_at: string | null; approved_at: string | null; approval_nonce: string | null; approval_payload: string | null; approval_signature: string | null;
  order: { order_reference: string; photographer: { email: string } };
};

export const toRecord = (row: DeliveryRow): DeliveryRecord => ({
  id: row.id, orderId: row.order_id, orderReference: row.order.order_reference, deliveryVersion: row.delivery_version, photoCount: row.photo_count, manifestChecksum: row.manifest_checksum,
  recipientEmail: row.recipient_email, registeredEmail: row.order.photographer.email, status: row.status, stagedAt: row.staged_at, rejectionReason: row.rejection_reason, rejectedAt: row.rejected_at,
  approvedAt: row.approved_at, approvalNonce: row.approval_nonce, approvalPayload: row.approval_payload, approvalSignature: row.approval_signature,
});

function rpcResult(data: Json | null, error: { code?: string } | null, what: string): RpcResult {
  if (error) throw new Error(`${what} failed: ${error.code ?? 'unknown'}`);
  if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data['outcome'] !== 'string') throw new Error(`${what} returned no outcome`);
  return data as RpcResult;
}

const fromStored = (row: { http_method: string; endpoint: string; request_body_hash: string; response_status: number; response_body: Json }): StoredResponse => ({ method: row.http_method, endpoint: row.endpoint, bodyHash: row.request_body_hash, status: row.response_status, body: row.response_body });
const STORED = 'http_method, endpoint, request_body_hash, response_status, response_body';

export function createEngineDeps(): EngineDeps {
  const findIdempotent = async (key: string) => {
    const { data, error } = await supabaseAdmin.from('engine_idempotency_keys').select(STORED).eq('key', key).maybeSingle();
    if (error) throw new Error(`idempotency lookup failed: ${error.code}`);
    return data ? fromStored(data) : null;
  };
  return {
    secret: process.env['ENGINE_API_SECRET'],
    nowSeconds: Math.floor(Date.now() / 1000),
    async verifyApprovalSignature(payload, signature) {
      const secret = process.env['DELIVERY_SIGNING_PRIVATE_KEY'];
      return secret ? verifyApproval(payload, signature, await deliveryPublicKeyHex(secret)) : false;
    },
    findIdempotent,
    async saveIdempotent(key, orderId, response) {
      const { error } = await supabaseAdmin.from('engine_idempotency_keys').insert({ key, order_id: orderId, http_method: response.method, endpoint: response.endpoint, request_body_hash: response.bodyHash, response_status: response.status, response_body: response.body as NonNullable<Json> });
      if (!error) return response;
      // Another delivery of the same key finished first; its response is the one that stands.
      if (error.code === '23505') {
        const stored = await findIdempotent(key);
        if (stored) return stored;
      }
      throw new Error(`idempotency save failed: ${error.code}`);
    },
    async stageDelivery(input) {
      const { data, error } = await supabaseAdmin.rpc('engine_stage_delivery', { p_order_id: input.orderId, p_order_reference: input.orderReference, p_recipient_email: input.recipientEmail, p_delivery_version: input.deliveryVersion, p_photo_count: input.photoCount, p_manifest_checksum: input.manifestChecksum });
      return rpcResult(data, error, 'stage');
    },
    async listPending() {
      const { data, error } = await supabaseAdmin.from('order_deliveries').select(DELIVERY_SELECT).in('status', ['staged', 'approved', 'rejected']).order('staged_at', { ascending: false }).limit(500);
      if (error) throw new Error(`pending deliveries lookup failed: ${error.code}`);
      const rows = (data as unknown as DeliveryRow[]).map(toRecord);
      const rejectedOrders = [...new Set(rows.filter((row) => row.status === 'rejected').map((row) => row.orderId))];
      // A rejection is only reported while it is still the newest version of its order.
      const newest = new Map<string, string>();
      if (rejectedOrders.length) {
        const { data: all, error: allError } = await supabaseAdmin.from('order_deliveries').select('order_id, staged_at').in('order_id', rejectedOrders).order('staged_at', { ascending: false });
        if (allError) throw new Error(`delivery history lookup failed: ${allError.code}`);
        for (const row of all) if (!newest.has(row.order_id)) newest.set(row.order_id, row.staged_at);
      }
      return rows.filter((row) => row.status !== 'rejected' || newest.get(row.orderId) === row.stagedAt) as PendingDelivery[];
    },
    async loadDelivery(orderId, deliveryVersion) {
      const { data, error } = await supabaseAdmin.from('order_deliveries').select(DELIVERY_SELECT).eq('order_id', orderId).eq('delivery_version', deliveryVersion).maybeSingle();
      if (error) throw new Error(`delivery lookup failed: ${error.code}`);
      return data ? toRecord(data as unknown as DeliveryRow) : null;
    },
    async markDispatched(input) {
      // The optional transfer reference is nullable in the database; the generated argument type is not.
      const { data, error } = await supabaseAdmin.rpc('engine_mark_dispatched', { p_order_id: input.orderId, p_delivery_version: input.deliveryVersion, p_nonce: input.approvalNonce, p_manifest_checksum: input.manifestChecksum, p_masv_package_id: input.masvPackageId, p_masv_transfer_id: input.masvTransferId as string });
      return rpcResult(data, error, 'dispatch');
    },
    async markDownloaded(input) {
      const { data, error } = await supabaseAdmin.rpc('engine_mark_downloaded', { p_order_id: input.orderId, p_delivery_version: input.deliveryVersion, p_masv_package_id: input.masvPackageId, p_evidence: input.evidence });
      return rpcResult(data, error, 'download');
    },
  };
}

/** One entry point for all four engine routes: authenticate, decide, log one line, answer. */
export async function respondToEngine(request: Request): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const rawBody = request.method === 'GET' ? '' : await request.text();
    const host = new URL(request.url).hostname;
    const proto = request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol.replace(':', '');
    const result = await handleEngineRequest({ method: request.method, url: request.url, secure: proto === 'https' || host === 'localhost' || host === '127.0.0.1', header: (name) => request.headers.get(name), rawBody }, createEngineDeps());
    // References and outcomes only: never bodies, signatures, keys or customer details.
    const line = JSON.stringify({ method: request.method, status: result.status, ...result.log });
    if (result.status >= 400) console.warn('[engine-api]', line);
    else console.info('[engine-api]', line);
    // A first-time result only: a repeated request never sends a second email.
    if (!result.log.replayed && result.log.outcome === 'staged') {
      const deliveryId = (result.body as { delivery_id?: unknown } | null)?.delivery_id;
      if (typeof deliveryId === 'string') await notifyDeliveryStaged(deliveryId);
    }
    if (!result.log.replayed && result.log.outcome === 'dispatched' && result.log.order_id) await notifyDeliverySent(result.log.order_id);
    return Response.json(result.body, { status: result.status, headers });
  } catch (error) {
    console.error('[engine-api]', JSON.stringify({ method: request.method, status: 500, outcome: 'processing_failed', error: error instanceof Error ? error.message.slice(0, 200) : 'unknown' }));
    // At most one alert an hour, however often the engine retries.
    await alertOwner(`engine-${new Date().toISOString().slice(0, 13)}`, 'The production engine connection reported a failure', 'A request from the production engine could not be processed. The engine will try again by itself; if this repeats, check the order it was working on.', '/admin/orders', 'Open orders');
    return Response.json({ error: 'processing_failed' }, { status: 500, headers });
  }
}
