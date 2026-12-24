import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { Json } from '@/integrations/supabase/types';
import { signEngineResponse, splitRawUrl } from '@/lib/engine-auth';
import { withRejectionNotes } from '@/lib/rejection-note';
import { downloadUrlFingerprint, sealDownloadUrl } from '@/lib/download-link';
import { notifyDeliveryReady } from '@/lib/delivery-email-start.server';
import { alertOwner, notifyDeliveryStaged } from '@/lib/notifications.server';
import { handleEngineRequest, type ChangeRow, type EngineDeps, type EngineEffect, type RpcResult, type StoredResponse } from '@/lib/engine-api';

function rpcResult(data: Json | null, error: { code?: string } | null, what: string): RpcResult {
  if (error) throw new Error(`${what} failed: ${error.code ?? 'unknown'}`);
  if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data['outcome'] !== 'string') throw new Error(`${what} returned no outcome`);
  return data as RpcResult;
}

function rpcList(data: Json | null, error: { code?: string } | null, what: string): unknown[] {
  if (error) throw new Error(`${what} failed: ${error.code ?? 'unknown'}`);
  if (!Array.isArray(data)) throw new Error(`${what} returned no list`);
  return data;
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
    now: new Date(),
    async claimNonce(nonce) {
      const { data, error } = await supabaseAdmin.rpc('engine_claim_nonce', { p_nonce: nonce });
      if (error) throw new Error(`nonce check failed: ${error.code}`);
      return data === true;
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
    async loadOrder(orderId) {
      const { data, error } = await supabaseAdmin.from('orders').select('order_reference, payment_status, stripe_payment_reference, photographer:photographers!inner(email)').eq('id', orderId).maybeSingle();
      if (error) throw new Error(`order lookup failed: ${error.code}`);
      return data ? { orderReference: data.order_reference, paymentStatus: data.payment_status, paymentReference: data.stripe_payment_reference, email: data.photographer.email } : null;
    },
    async listChanges(after, take) {
      // Both cursor arguments are nullable in the database; the generated argument types are not.
      const { data, error } = await supabaseAdmin.rpc('engine_order_changes', { p_after_changed_at: (after?.changed_at ?? null) as string, p_after_order_id: (after?.order_id ?? null) as string, p_limit: take });
      const rows = rpcList(data, error, 'order changes') as ChangeRow[];
      // Orders with a paid storage extension: attach the database's own link expiry (download_link_expiry, the
      // rule the daily cleanup uses) for the newest sent delivery, so the engine never adds months itself.
      for (const row of rows) {
        const events = Array.isArray(row['retention_events']) ? (row['retention_events'] as { kind?: unknown }[]) : [];
        if (!events.some((e) => e.kind === 'storage_extension')) continue;
        const { data: sent } = await supabaseAdmin.from('order_deliveries').select('dispatched_at').eq('order_id', row.order_id).not('dispatched_at', 'is', null).order('dispatched_at', { ascending: false }).limit(1).maybeSingle();
        if (!sent?.dispatched_at) continue;
        const { data: expiry, error: expiryError } = await supabaseAdmin.rpc('download_link_expiry' as never, { p_order_id: row.order_id, p_dispatched_at: sent.dispatched_at } as never);
        if (expiryError) throw new Error(`link expiry lookup failed: ${(expiryError as { code?: string }).code ?? 'unknown'}`);
        if (typeof expiry === 'string') row['authoritative_link_expiry'] = expiry;
      }
      // The customer's own portfolio and marketing answer, read fresh on every request so a withdrawal shows at once.
      if (rows.length > 0) {
        const { data: answers, error: answerError } = await supabaseAdmin.from('orders').select('id, portfolio_permission, portfolio_permission_at, portfolio_permission_withdrawn_at').in('id', rows.map((row) => row.order_id));
        if (answerError) throw new Error(`portfolio permission lookup failed: ${answerError.code}`);
        const byOrder = new Map(answers.map(({ id, ...answer }) => [id, answer]));
        for (const row of rows) row['portfolio_answer'] = byOrder.get(row.order_id) ?? null;
      }
      return rows;
    },
    async stageDelivery(input) {
      const { data, error } = await supabaseAdmin.rpc('engine_stage_delivery', { p_order_id: input.orderId, p_order_reference: input.orderReference, p_recipient_email: input.recipientEmail, p_delivery_version: input.deliveryVersion, p_photo_count: input.photoCount, p_manifest_checksum: input.manifestChecksum, p_qc: input.qc as Json });
      return rpcResult(data, error, 'stage');
    },
    async listPendingDecisions() {
      const { data, error } = await supabaseAdmin.rpc('engine_pending_decisions');
      return withRejectionNotes(rpcList(data, error, 'pending decisions'), async (orderIds) => {
        const { data: rows, error: failed } = await supabaseAdmin.from('order_deliveries').select('order_id, delivery_version, rejection_reason').in('order_id', orderIds).eq('status', 'rejected');
        if (failed) throw new Error(`rejection notes lookup failed: ${failed.code}`);
        return rows;
      });
    },
    async recordDecisionOutcome(input) {
      const { data, error } = await supabaseAdmin.rpc('engine_record_decision_outcome', { p_order_id: input.orderId, p_delivery_version: input.deliveryVersion, p_nonce: input.nonce as string, p_outcome: input.outcome, p_reason: input.reason as string });
      return rpcResult(data, error, 'decision outcome');
    },
    async loadDelivery(orderId, deliveryVersion) {
      const { data, error } = await supabaseAdmin.from('order_deliveries').select('status, masv_package_id').eq('order_id', orderId).eq('delivery_version', deliveryVersion).maybeSingle();
      if (error) throw new Error(`delivery lookup failed: ${error.code}`);
      return data ? { status: data.status, masvPackageId: data.masv_package_id } : null;
    },
    async markDispatched(input) {
      // The optional transfer reference is nullable in the database; the generated argument type is not.
      const { data, error } = await supabaseAdmin.rpc('engine_mark_dispatched', { p_order_id: input.orderId, p_delivery_version: input.deliveryVersion, p_nonce: input.approvalNonce, p_manifest_checksum: input.manifestChecksum, p_masv_package_id: input.masvPackageId, p_masv_transfer_id: input.masvTransferId as string });
      return rpcResult(data, error, 'dispatch');
    },
    async markDownloaded(input) {
      const { data, error } = await supabaseAdmin.rpc('engine_mark_downloaded', { p_order_id: input.orderId, p_delivery_version: input.deliveryVersion, p_masv_package_id: input.masvPackageId, p_evidence: input.evidence as Json });
      // The sealed link is kept after a verified download so the customer can download again from the tracked
      // page until its keep period ends or the delivery is superseded (owner decision, 21 Dec 2026).
      return rpcResult(data, error, 'download');
    },
    async advanceWorkflow({ orderId, from, to }) {
      // The current stage is part of the condition, so a later stage is never moved back.
      const { data, error } = await supabaseAdmin.from('orders').update({ workflow_status: to }).eq('id', orderId).in('workflow_status', from).select('id');
      if (error) throw new Error(`progress update failed: ${error.code}`);
      return data.length > 0;
    },
    async loadWorkflowStatus(orderId) {
      const { data, error } = await supabaseAdmin.from('orders').select('workflow_status').eq('id', orderId).maybeSingle();
      if (error) throw new Error(`order lookup failed: ${error.code}`);
      return data?.workflow_status ?? null;
    },
    async recordDownloadLink(input) {
      const secret = process.env['DELIVERY_SIGNING_PRIVATE_KEY'];
      if (!secret) throw new Error('download link storage is not configured');
      const { data: delivery, error: lookupError } = await supabaseAdmin.from('order_deliveries').select('id').eq('order_id', input.orderId).eq('delivery_version', input.deliveryVersion).maybeSingle();
      if (lookupError) throw new Error(`delivery lookup failed: ${lookupError.code}`);
      if (!delivery) return { outcome: 'delivery_not_found' };
      // Only the encrypted address and a keyed fingerprint reach the database.
      const { data, error } = await supabaseAdmin.rpc('engine_record_download_link', { p_order_id: input.orderId, p_delivery_version: input.deliveryVersion, p_masv_package_id: input.masvPackageId, p_link_id: input.linkId, p_url_ciphertext: await sealDownloadUrl(secret, delivery.id, input.downloadUrl), p_url_fingerprint: await downloadUrlFingerprint(secret, input.downloadUrl) });
      return rpcResult(data, error, 'download link');
    },
  };
}

/** Emails that follow a first-time result. A repeated request never reaches here, so nothing is sent twice. */
async function afterEffect(effect: EngineEffect): Promise<void> {
  if (effect.kind === 'staged') await notifyDeliveryStaged(effect.deliveryId);
  else if (effect.kind === 'download_link') await notifyDeliveryReady(effect.deliveryId);
  else await alertOwner(`approval-refused-${effect.orderId}-${effect.deliveryVersion}`, 'The production engine refused an approval', `The production engine could not use your approval of delivery version ${effect.deliveryVersion}, so nothing was sent to the photographer. The order page shows the reason the engine gave.`, `/admin/orders/${effect.orderId}`, 'Open the order');
}

/** One entry point for every engine route: authenticate, decide, log one line, sign the answer. */
export async function respondToEngine(request: Request): Promise<Response> {
  const secret = process.env['ENGINE_API_SECRET'];
  // Every answer, errors included, is signed over its exact bytes and bound to the request's nonce.
  const answer = async (status: number, body: unknown, path: string, nonce: string) => {
    const text = JSON.stringify(body);
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    if (secret) headers['X-Orvell-Response-Signature'] = await signEngineResponse(secret, { status, path, nonce, body: text });
    return new Response(text, { status, headers });
  };
  try {
    const rawBody = request.method === 'GET' ? new Uint8Array(0) : new Uint8Array(await request.arrayBuffer());
    const host = new URL(request.url).hostname;
    const proto = request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol.replace(':', '');
    const result = await handleEngineRequest({ method: request.method, url: request.url, secure: proto === 'https' || host === 'localhost' || host === '127.0.0.1', header: (name) => request.headers.get(name), rawBody }, createEngineDeps());
    // References and outcomes only: never bodies, signatures, keys or customer details.
    const line = JSON.stringify({ method: request.method, status: result.status, ...result.log });
    if (result.status >= 400) console.warn('[engine-api]', line);
    else console.info('[engine-api]', line);
    if (result.effect) await afterEffect(result.effect);
    return await answer(result.status, result.body, result.path, result.nonce);
  } catch (error) {
    console.error('[engine-api]', JSON.stringify({ method: request.method, status: 500, outcome: 'processing_failed', error: error instanceof Error ? error.message.slice(0, 200) : 'unknown' }));
    // At most one alert an hour, however often the engine retries.
    await alertOwner(`engine-${new Date().toISOString().slice(0, 13)}`, 'The production engine connection reported a failure', 'A request from the production engine could not be processed. The engine will try again by itself; if this repeats, check the order it was working on.', '/admin/orders', 'Open orders');
    return answer(500, { error: 'processing_failed' }, splitRawUrl(request.url)?.path ?? '', request.headers.get('x-orvell-nonce') ?? '');
  }
}
