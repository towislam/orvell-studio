import { toEngineOrder } from '@/lib/engine-order-feed';
import { isProductionOrder } from '@/lib/test-orders';
import type { WorkflowStatus } from '@/lib/order-workflow';
import { isMasvDownloadUrl } from '@/lib/download-link';
import { authenticateEngineRequest, ENGINE_MAX_BODY_BYTES, ENGINE_PREFIX, splitRawUrl, type EngineRequest } from '@/lib/engine-auth';

// Rules for the production engine API: the seven routes of the engine's contract, the download-link handoff and progress reports. Pure: the database and
// keys are supplied by the caller so the rules can be tested.
// The engine can read orders, stage a delivery, acknowledge the owner's decision and report what MASV did.
// It has no way to approve a delivery.

export type RpcResult = { outcome: string } & Record<string, unknown>;
export type StoredResponse = { method: string; endpoint: string; bodyHash: string; status: number; body: unknown };
export type EngineOrder = { orderReference: string; paymentStatus: string; paymentReference: string | null; email: string };
export type ChangeRow = {
  order_id: string;
  changed_at: string;
  /** Time MASV finalisation was verified, from the accepted upload attempt; never a manual status stamp. */
  upload_received_at: string | null;
  upload_masv_package_id: string | null;
} & Record<string, unknown>;
export type Cursor = { changed_at: string; order_id: string };

export type EngineDeps = {
  secret: string | undefined;
  now: Date;
  /** Records a request nonce; false when it has been used before. */
  claimNonce: (nonce: string) => Promise<boolean>;
  findIdempotent: (key: string) => Promise<StoredResponse | null>;
  /** Saves the first response for a key; returns the response that is now stored. */
  saveIdempotent: (key: string, orderId: string | null, response: StoredResponse) => Promise<StoredResponse>;
  loadOrder: (orderId: string) => Promise<EngineOrder | null>;
  /** Orders after the cursor in (changed_at, order_id) order, at most `take` of them. */
  listChanges: (after: Cursor | null, take: number) => Promise<ChangeRow[]>;
  stageDelivery: (input: { orderId: string; orderReference: string; recipientEmail: string; deliveryVersion: string; photoCount: number; manifestChecksum: string; qc: unknown }) => Promise<RpcResult>;
  /** Signed owner decisions the engine has not acknowledged yet, already in the contract's shape. */
  listPendingDecisions: () => Promise<unknown[]>;
  recordDecisionOutcome: (input: { orderId: string; deliveryVersion: string; nonce: string | null; outcome: string; reason: string | null }) => Promise<RpcResult>;
  loadDelivery: (orderId: string, deliveryVersion: string) => Promise<{ status: string; masvPackageId: string | null } | null>;
  markDispatched: (input: { orderId: string; deliveryVersion: string; approvalNonce: string; manifestChecksum: string; masvPackageId: string; masvTransferId: string | null }) => Promise<RpcResult>;
  /** Moves an order on to a production stage, forward only: true when it moved. Never reaches quality control or later. */
  advanceWorkflow: (input: { orderId: string; from: WorkflowStatus[]; to: WorkflowStatus }) => Promise<boolean>;
  loadWorkflowStatus: (orderId: string) => Promise<WorkflowStatus | null>;
  markDownloaded: (input: { orderId: string; deliveryVersion: string; masvPackageId: string; evidence: unknown }) => Promise<RpcResult>;
  /** Stores the download link encrypted. The address goes nowhere else: not into answers, logs or stored responses. */
  recordDownloadLink: (input: { orderId: string; deliveryVersion: string; masvPackageId: string; linkId: string; downloadUrl: string }) => Promise<RpcResult>;
};

/** What the caller should do after a first-time result; never set on a repeated request. */
export type EngineEffect = { kind: 'staged'; deliveryId: string } | { kind: 'download_link'; deliveryId: string } | { kind: 'approval_refused'; orderId: string; deliveryVersion: string };

export type EngineResponse = {
  status: number;
  body: unknown;
  /** Path and request nonce the response signature is bound to. */
  path: string;
  nonce: string;
  effect?: EngineEffect;
  log: { endpoint: string; outcome: string; order_id: string | null; replayed: boolean };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHECKSUM = /^[0-9a-f]{64}$/;
// Whole numbers only: the signed decision carries the version as a number.
const VERSION = /^[1-9]\d{0,8}$/;
const MASV_ID = /^[A-Za-z0-9_-]{1,200}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const ORDER_ROUTE = new RegExp(`^${ENGINE_PREFIX}/orders/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/(contact|deliveries/stage|deliveries/decision-outcome|deliveries/dispatched|deliveries/downloaded|deliveries/download-link|progress)$`);
// The website's order statuses as the engine names them. Only the upload stage is named differently
// (the engine's "awaiting_upload"); every other status, including delivered and completed, is the same word.
// The website's own statuses and workflow are unchanged; this only translates what the engine reads.
export const ENGINE_WORKFLOW_STATUS: Record<WorkflowStatus, string> = {
  awaiting_file_upload: 'awaiting_upload',
  files_received: 'files_received',
  awaiting_editing: 'awaiting_editing',
  editing_in_progress: 'editing_in_progress',
  quality_control: 'quality_control',
  ready_for_delivery: 'ready_for_delivery',
  delivered: 'delivered',
  completed: 'completed',
};
export const toEngineWorkflowStatus = (status: unknown): unknown =>
  typeof status === 'string' && Object.hasOwn(ENGINE_WORKFLOW_STATUS, status) ? ENGINE_WORKFLOW_STATUS[status as WorkflowStatus] : status;

// The two stages only the engine knows about, and the stages each may follow. Quality control and everything after
// it still come from the delivery itself (database trigger), so a progress report can never skip the owner's check.
export const PROGRESS_STAGES: Record<string, WorkflowStatus[]> = {
  awaiting_editing: ['files_received'],
  editing_in_progress: ['files_received', 'awaiting_editing'],
};
const PROGRESS_FIELDS = ['order_reference', 'stage'];
const LINK_FIELDS = ['delivery_version', 'masv_package_id', 'link_id', 'download_url'];
const STAGE_FIELDS = ['order_reference', 'recipient_email', 'delivery_version', 'photo_count', 'manifest_checksum', 'qc'];

type Body = Record<string, unknown>;
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function parseObject(bytes: Uint8Array): Body | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Body) : null;
  } catch {
    return null;
  }
}

export async function handleEngineRequest(request: EngineRequest, deps: EngineDeps): Promise<EngineResponse> {
  const raw = splitRawUrl(request.url);
  const path = raw?.path ?? '';
  const nonce = request.header('x-orvell-nonce') ?? '';
  const reply = (status: number, body: unknown, endpoint: string, outcome: string, orderId: string | null = null, replayed = false, effect?: EngineEffect): EngineResponse => ({
    status, body, path, nonce, log: { endpoint, outcome, order_id: orderId, replayed }, ...(effect && !replayed ? { effect } : {}),
  });

  if (!deps.secret) return reply(503, { error: 'engine_not_configured' }, 'unauthenticated', 'engine_not_configured');
  if (request.rawBody.length > ENGINE_MAX_BODY_BYTES) return reply(413, { error: 'body_too_large' }, 'unauthenticated', 'body_too_large');
  const auth = raw ? await authenticateEngineRequest(request, path, deps.secret, Math.floor(deps.now.getTime() / 1000), deps.claimNonce) : ({ ok: false } as const);
  if (!auth.ok) return reply(401, { error: 'unauthorized' }, 'unauthenticated', 'unauthorized');
  if (!request.secure) return reply(400, { error: 'https_required' }, 'unknown', 'https_required');
  // No route takes query parameters, and the signature does not cover them.
  if (raw?.query) return reply(400, { error: 'unexpected_query' }, 'unknown', 'unexpected_query');

  if (request.method === 'GET') {
    if (path !== `${ENGINE_PREFIX}/deliveries/pending-approval`) return reply(404, { error: 'not_found' }, 'unknown', 'not_found');
    return reply(200, { deliveries: await deps.listPendingDecisions() }, 'pending-approval', 'listed');
  }
  if (request.method !== 'POST') return reply(404, { error: 'not_found' }, 'unknown', 'not_found');

  const json = parseObject(request.rawBody);
  if (!json) return reply(400, { error: 'invalid_json' }, 'unknown', 'invalid_json');

  if (path === `${ENGINE_PREFIX}/orders/changes`) {
    const limit = json['limit'] === undefined || json['limit'] === null || json['limit'] === 0 ? 100 : Number(json['limit']);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) return reply(400, { error: 'invalid_limit' }, 'changes', 'invalid_limit');
    let after: Cursor | null = null;
    if (json['after'] !== undefined && json['after'] !== null) {
      const given = json['after'] as Body;
      const changedAt = typeof given === 'object' ? text(given['changed_at']) : null;
      const orderId = typeof given === 'object' ? text(given['order_id']) : null;
      if (!changedAt || !orderId || !ISO.test(changedAt) || !UUID.test(orderId)) return reply(400, { error: 'invalid_after' }, 'changes', 'invalid_after');
      after = { changed_at: changedAt, order_id: orderId };
    }
    // One more than asked for, only to learn whether another page exists.
    const rows = await deps.listChanges(after, limit + 1);
    const page = rows.slice(0, limit).map((row) => ({ ...toEngineOrder(row), workflow_status: toEngineWorkflowStatus(row['workflow_status']) }) as unknown as ChangeRow);
    const last = page[page.length - 1];
    return reply(200, { orders: page, next: last ? { changed_at: last.changed_at, order_id: last.order_id } : after, more: rows.length > limit, as_of: deps.now.toISOString() }, 'changes', 'listed');
  }

  const route = ORDER_ROUTE.exec(path);
  if (!route) return reply(404, { error: 'not_found' }, 'unknown', 'not_found');
  const orderId = route[1] as string;
  const endpoint = (route[2] as string).replace('deliveries/', '');

  if (endpoint === 'contact') {
    const order = await deps.loadOrder(orderId);
    if (!order) return reply(404, { error: 'order_not_found' }, endpoint, 'order_not_found', orderId);
    if (json['purpose'] !== 'prepare' && json['purpose'] !== 'dispatch') return reply(400, { error: 'invalid_purpose' }, endpoint, 'invalid_purpose', orderId);
    // The customer's address is released for paid orders and owner test orders only.
    if (!isProductionOrder({ payment_status: order.paymentStatus, stripe_payment_reference: order.paymentReference })) return reply(409, { error: 'not_paid' }, endpoint, 'not_paid', orderId);
    return reply(200, { email: order.email }, endpoint, `contact_${json['purpose']}`, orderId);
  }

  // The reports: each carries an Idempotency-Key that belongs to the first request that used it.
  const idempotencyKey = (request.header('idempotency-key') ?? '').toLowerCase();
  if (!UUID.test(idempotencyKey)) return reply(400, { error: 'idempotency_key_required' }, endpoint, 'idempotency_key_required', orderId);
  const same = (stored: StoredResponse) => stored.method === request.method && stored.endpoint === path && stored.bodyHash === auth.bodyHash;
  const existing = await deps.findIdempotent(idempotencyKey);
  if (existing) return same(existing) ? reply(existing.status, existing.body, endpoint, 'replayed', orderId, true) : reply(409, { error: 'idempotency_conflict' }, endpoint, 'idempotency_conflict', orderId);

  const order = await deps.loadOrder(orderId);
  const finish = async (status: number, body: Body, effect?: EngineEffect): Promise<EngineResponse> => {
    const outcome = String(body['outcome'] ?? body['error'] ?? 'unknown');
    const stored = await deps.saveIdempotent(idempotencyKey, order ? orderId : null, { method: request.method, endpoint: path, bodyHash: auth.bodyHash, status, body });
    if (!same(stored)) return reply(409, { error: 'idempotency_conflict' }, endpoint, 'idempotency_conflict', orderId);
    // If another delivery of the same request finished first, its answer stands and nothing is sent twice.
    const first = stored.status === status && JSON.stringify(stored.body) === JSON.stringify(body);
    return reply(stored.status, stored.body, endpoint, outcome, orderId, !first, effect);
  };
  if (!order) return finish(404, { error: 'order_not_found' });

  if (endpoint === 'progress') {
    const stage = text(json['stage']);
    const from = stage !== null && Object.hasOwn(PROGRESS_STAGES, stage) ? PROGRESS_STAGES[stage] : undefined;
    if (Object.keys(json).some((key) => !PROGRESS_FIELDS.includes(key)) || !from) return finish(400, { error: 'invalid_body' });
    if (text(json['order_reference']) !== order.orderReference) return finish(409, { outcome: 'order_mismatch' });
    if (!isProductionOrder({ payment_status: order.paymentStatus, stripe_payment_reference: order.paymentReference })) return reply(409, { outcome: 'not_paid' }, endpoint, 'not_paid', orderId);
    if (await deps.advanceWorkflow({ orderId, from, to: stage as WorkflowStatus })) return finish(200, { outcome: 'updated' });
    // Not saved under the key: the upload may be confirmed a moment later, and the engine then asks again.
    if ((await deps.loadWorkflowStatus(orderId)) === 'awaiting_file_upload') return reply(409, { outcome: 'upload_not_confirmed' }, endpoint, 'upload_not_confirmed', orderId);
    return finish(200, { outcome: 'already_there' });
  }

  const deliveryVersion = text(json['delivery_version']);

  if (endpoint === 'stage') {
    if (Object.keys(json).some((key) => !STAGE_FIELDS.includes(key))) return finish(400, { error: 'unexpected_field' });
    const reference = text(json['order_reference']);
    const recipient = text(json['recipient_email']);
    if (reference === null || recipient === null) return finish(400, { error: 'invalid_body' });
    if (reference !== order.orderReference) return finish(409, { outcome: 'order_mismatch' });
    if (!sameEmail(recipient, order.email)) return finish(409, { outcome: 'recipient_mismatch' });
    if (deliveryVersion === null) return finish(400, { error: 'delivery_version_must_be_text' });
    const photoCount = json['photo_count'];
    const checksum = text(json['manifest_checksum']);
    const qc = json['qc'] ?? null;
    if (!VERSION.test(deliveryVersion) || typeof photoCount !== 'number' || !Number.isInteger(photoCount) || photoCount < 1 || photoCount > 1_000_000 || !checksum || !CHECKSUM.test(checksum) || (qc !== null && (typeof qc !== 'object' || Array.isArray(qc)))) {
      return finish(400, { error: 'invalid_body' });
    }
    const result = await deps.stageDelivery({ orderId, orderReference: reference, recipientEmail: recipient, deliveryVersion, photoCount, manifestChecksum: checksum, qc });
    if (result.outcome === 'staged') return finish(201, { outcome: 'staged' }, typeof result['delivery_id'] === 'string' ? { kind: 'staged', deliveryId: result['delivery_id'] } : undefined);
    if (result.outcome === 'version_exists') return finish(200, { outcome: 'version_exists' });
    if (result.outcome === 'order_not_found') return finish(404, { error: 'order_not_found' });
    return finish(409, { outcome: result.outcome });
  }

  if (endpoint === 'decision-outcome') {
    const outcome = text(json['outcome']);
    const decisionNonce = json['nonce'] === undefined || json['nonce'] === null ? null : text(json['nonce']);
    const reason = json['reason'] === undefined || json['reason'] === null ? null : text(json['reason']);
    if (deliveryVersion === null) return finish(404, { error: 'delivery_not_found' });
    if (!outcome || outcome.length > 64 || (json['nonce'] != null && (decisionNonce === null || decisionNonce.length > 128)) || (json['reason'] != null && reason === null)) return finish(400, { error: 'invalid_body' });
    const result = await deps.recordDecisionOutcome({ orderId, deliveryVersion, nonce: decisionNonce, outcome, reason: reason === null ? null : reason.slice(0, 1000) });
    if (result.outcome === 'recorded') return finish(200, { outcome: 'recorded' }, result['invalidated'] === true ? { kind: 'approval_refused', orderId, deliveryVersion } : undefined);
    return finish(404, { error: result.outcome === 'order_not_found' ? 'order_not_found' : 'delivery_not_found' });
  }

  const delivery = deliveryVersion === null ? null : await deps.loadDelivery(orderId, deliveryVersion);
  const packageId = text(json['masv_package_id']);

  if (endpoint === 'dispatched') {
    if (!delivery || deliveryVersion === null) return finish(404, { outcome: 'delivery_not_found' });
    if (delivery.status === 'dispatched' || delivery.status === 'downloaded') return finish(200, { outcome: 'already_dispatched' });
    const approvalNonce = text(json['approval_nonce']);
    const checksum = text(json['manifest_checksum']);
    // Only the owner's approval of exactly this version and file list allows a transfer to be recorded.
    if (delivery.status !== 'approved' || !approvalNonce || !UUID.test(approvalNonce) || !checksum) return finish(409, { outcome: 'not_approved' });
    if (!packageId || !MASV_ID.test(packageId)) return finish(400, { error: 'invalid_body' });
    const transferId = text(json['masv_transfer_id']);
    const result = await deps.markDispatched({ orderId, deliveryVersion, approvalNonce: approvalNonce.toLowerCase(), manifestChecksum: checksum, masvPackageId: packageId, masvTransferId: transferId && MASV_ID.test(transferId) ? transferId : null });
    if (result.outcome === 'dispatched') return finish(200, { outcome: 'dispatched' });
    if (result.outcome === 'already_dispatched') return finish(200, { outcome: 'already_dispatched' });
    if (result.outcome === 'delivery_not_found') return finish(404, { outcome: 'delivery_not_found' });
    return finish(409, { outcome: result.outcome === 'package_in_use' ? 'package_in_use' : 'not_approved' });
  }

  // download-link: the engine hands over the address the customer downloads from. It is accepted only for a
  // delivery MASV has already sent, for exactly that package, and once; the delivery email follows it.
  if (endpoint === 'download-link') {
    if (Object.keys(json).some((key) => !LINK_FIELDS.includes(key))) return finish(400, { error: 'unexpected_field' });
    const linkId = text(json['link_id']);
    if (deliveryVersion === null || !VERSION.test(deliveryVersion) || !packageId || !MASV_ID.test(packageId) || !linkId || !MASV_ID.test(linkId)) return finish(400, { error: 'invalid_body' });
    const downloadUrl = json['download_url'];
    if (!isMasvDownloadUrl(downloadUrl)) return finish(400, { error: 'invalid_download_url' });
    if (!delivery) return finish(404, { outcome: 'delivery_not_found' });
    if (delivery.status !== 'dispatched' && delivery.status !== 'downloaded') return finish(409, { outcome: 'not_dispatched' });
    if (delivery.masvPackageId !== packageId) return finish(409, { outcome: 'package_mismatch' });
    const result = await deps.recordDownloadLink({ orderId, deliveryVersion, masvPackageId: packageId, linkId, downloadUrl });
    const deliveryId = typeof result['delivery_id'] === 'string' ? result['delivery_id'] : null;
    if (result.outcome === 'received') return finish(200, { outcome: 'received' }, deliveryId ? { kind: 'download_link', deliveryId } : undefined);
    // The same link again changes nothing. The email is tried again only if it has never gone out.
    if (result.outcome === 'already_received') return finish(200, { outcome: 'already_received' }, deliveryId && result['emailed'] !== true ? { kind: 'download_link', deliveryId } : undefined);
    if (result.outcome === 'delivery_not_found') return finish(404, { outcome: 'delivery_not_found' });
    return finish(409, { outcome: result.outcome === 'not_dispatched' || result.outcome === 'package_mismatch' ? result.outcome : 'link_conflict' });
  }

  // downloaded: the only report that completes an order, and only with evidence that came from MASV itself.
  if (!delivery || deliveryVersion === null || (delivery.status !== 'dispatched' && delivery.status !== 'downloaded')) return finish(409, { outcome: 'not_dispatched' });
  if (delivery.masvPackageId !== packageId || packageId === null) return finish(409, { outcome: 'package_mismatch' });
  const event = json['download_event'];
  const source = event && typeof event === 'object' && !Array.isArray(event) ? (event as Body)['source'] : undefined;
  if (source !== 'masv_webhook' && source !== 'masv_api') return finish(400, { error: 'invalid_source' });
  if (delivery.status === 'downloaded') return finish(200, { outcome: 'already_downloaded' });
  const result = await deps.markDownloaded({ orderId, deliveryVersion, masvPackageId: packageId, evidence: event });
  if (result.outcome === 'downloaded' || result.outcome === 'already_downloaded') return finish(200, { outcome: result.outcome });
  return finish(409, { outcome: result.outcome === 'package_mismatch' ? 'package_mismatch' : 'not_dispatched' });
}
