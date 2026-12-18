import { z } from 'zod';
import { buildApprovalPayload } from '@/lib/delivery-approval';
import { authenticateEngineRequest, ENGINE_PREFIX, type EngineRequest } from '@/lib/engine-auth';

// Rules for the production engine API. Pure: authentication, routing, idempotency and approval checks
// are decided here, with the database and keys supplied by the caller so the rules can be tested.
// The engine can stage a delivery and report what MASV did. It has no way to approve one.

export type RpcResult = { outcome: string } & Record<string, unknown>;
export type StoredResponse = { method: string; endpoint: string; bodyHash: string; status: number; body: unknown };

export type PendingDelivery = {
  id: string;
  orderId: string;
  orderReference: string;
  deliveryVersion: string;
  photoCount: number;
  manifestChecksum: string;
  recipientEmail: string;
  registeredEmail: string;
  status: 'staged' | 'approved' | 'rejected';
  stagedAt: string;
  rejectionReason: string | null;
  rejectedAt: string | null;
  approvedAt: string | null;
  approvalNonce: string | null;
  approvalPayload: string | null;
  approvalSignature: string | null;
};

export type DeliveryRecord = Omit<PendingDelivery, 'status'> & { status: string };

export type EngineDeps = {
  secret: string | undefined;
  nowSeconds: number;
  /** Checks an owner approval against the public key of the server's signing key. */
  verifyApprovalSignature: (payload: string, signature: string) => Promise<boolean>;
  findIdempotent: (key: string) => Promise<StoredResponse | null>;
  /** Saves the first response for a key; returns the response that is now stored. */
  saveIdempotent: (key: string, orderId: string | null, response: StoredResponse) => Promise<StoredResponse>;
  stageDelivery: (input: { orderId: string; orderReference: string; recipientEmail: string; deliveryVersion: string; photoCount: number; manifestChecksum: string }) => Promise<RpcResult>;
  listPending: () => Promise<PendingDelivery[]>;
  loadDelivery: (orderId: string, deliveryVersion: string) => Promise<DeliveryRecord | null>;
  markDispatched: (input: { orderId: string; deliveryVersion: string; approvalNonce: string; manifestChecksum: string; masvPackageId: string; masvTransferId: string | null }) => Promise<RpcResult>;
  markDownloaded: (input: { orderId: string; deliveryVersion: string; masvPackageId: string; evidence: { source: string; event_id: string | null; downloaded_at: string } }) => Promise<RpcResult>;
};

export type EngineResponse = { status: number; body: unknown; log: { endpoint: string; outcome: string; order_id: string | null; replayed: boolean } };

const version = z.string().regex(/^[A-Za-z0-9._-]{1,32}$/);
const checksum = z.string().regex(/^[0-9a-f]{64}$/);
const masvId = z.string().regex(/^[A-Za-z0-9_-]{6,128}$/);

const stageBody = z.strictObject({
  order_reference: z.string().regex(/^ORV-\d{4}-\d{4,9}$/),
  recipient_email: z.string().email().max(320),
  delivery_version: version,
  photo_count: z.number().int().min(1).max(100_000),
  manifest_checksum: checksum,
});
const dispatchedBody = z.strictObject({ delivery_version: version, approval_nonce: z.string().uuid(), manifest_checksum: checksum, masv_package_id: masvId, masv_transfer_id: masvId.optional() });
const downloadedBody = z.strictObject({
  delivery_version: version,
  masv_package_id: masvId,
  // A download is only recorded with evidence that came from MASV itself.
  download_event: z.strictObject({ source: z.enum(['masv_webhook', 'masv_api']), event_id: z.string().min(1).max(200).optional(), downloaded_at: z.string().datetime() }),
});

const OUTCOME_STATUS: Record<string, number> = { staged: 201, dispatched: 200, already_dispatched: 200, downloaded: 200, already_downloaded: 200, order_not_found: 404, delivery_not_found: 404 };
const ORDER_ROUTE = new RegExp(`^${ENGINE_PREFIX}/orders/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/deliveries/(stage|dispatched|downloaded)$`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** True when the stored approval is the owner's signature over exactly this delivery as it stands now. */
export async function approvalIsValid(delivery: DeliveryRecord, verify: EngineDeps['verifyApprovalSignature']): Promise<boolean> {
  if (delivery.status !== 'approved' || !delivery.approvedAt || !delivery.approvalNonce || !delivery.approvalPayload || !delivery.approvalSignature) return false;
  const expected = buildApprovalPayload({
    orderId: delivery.orderId,
    orderReference: delivery.orderReference,
    deliveryVersion: delivery.deliveryVersion,
    manifestChecksum: delivery.manifestChecksum,
    photoCount: delivery.photoCount,
    // The address registered today, so an approval stops working if the photographer's email is changed.
    recipientEmail: delivery.registeredEmail.toLowerCase(),
    approvedAt: new Date(delivery.approvedAt).toISOString(),
    approvalNonce: delivery.approvalNonce,
  });
  return expected === delivery.approvalPayload && (await verify(delivery.approvalPayload, delivery.approvalSignature));
}

export async function handleEngineRequest(request: EngineRequest, deps: EngineDeps): Promise<EngineResponse> {
  const auth = await authenticateEngineRequest(request, deps.secret, deps.nowSeconds);
  if (!auth.ok) return { status: auth.status, body: { error: auth.error }, log: { endpoint: 'unauthenticated', outcome: auth.error, order_id: null, replayed: false } };

  // Routing uses the very path that was signed, never a decoded or tidied copy.
  const path = auth.path;
  const reply = (status: number, body: unknown, endpoint: string, outcome: string, orderId: string | null = null, replayed = false): EngineResponse => ({ status, body, log: { endpoint, outcome, order_id: orderId, replayed } });

  if (path === `${ENGINE_PREFIX}/deliveries/pending-approval`) {
    if (request.method !== 'GET') return reply(405, { error: 'method_not_allowed' }, 'pending-approval', 'method_not_allowed');
    const deliveries = await Promise.all(
      (await deps.listPending()).map(async (delivery) => {
        const base = {
          delivery_id: delivery.id,
          order_id: delivery.orderId,
          order_reference: delivery.orderReference,
          delivery_version: delivery.deliveryVersion,
          photo_count: delivery.photoCount,
          manifest_checksum: delivery.manifestChecksum,
          recipient_email: delivery.recipientEmail,
          staged_at: delivery.stagedAt,
        };
        if (delivery.status === 'rejected') return { ...base, status: 'rejected', rejected_at: delivery.rejectedAt, rejection_reason: delivery.rejectionReason };
        if (delivery.status === 'approved') {
          // An approval is handed out only while it still verifies; otherwise the engine is told to wait.
          if (!(await approvalIsValid(delivery, deps.verifyApprovalSignature))) return { ...base, status: 'approval_invalid' };
          return { ...base, status: 'approved', approval: { algorithm: 'ed25519', approved_at: new Date(delivery.approvedAt as string).toISOString(), approval_nonce: delivery.approvalNonce, payload: delivery.approvalPayload, signature: delivery.approvalSignature } };
        }
        return { ...base, status: 'staged' };
      }),
    );
    return reply(200, { deliveries }, 'pending-approval', 'listed');
  }

  const route = ORDER_ROUTE.exec(path);
  if (!route) return reply(404, { error: 'not_found' }, 'unknown', 'not_found');
  const orderId = route[1] as string;
  const endpoint = route[2] as 'stage' | 'dispatched' | 'downloaded';
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' }, endpoint, 'method_not_allowed', orderId);

  const idempotencyKey = request.header('idempotency-key') ?? '';
  if (!UUID.test(idempotencyKey)) return reply(400, { error: 'idempotency_key_required' }, endpoint, 'idempotency_key_required', orderId);

  // A key belongs to the first request that used it: same method, endpoint and body, or it is refused.
  const same = (stored: StoredResponse) => stored.method === request.method && stored.endpoint === path && stored.bodyHash === auth.bodyHash;
  const existing = await deps.findIdempotent(idempotencyKey);
  if (existing) return same(existing) ? reply(existing.status, existing.body, endpoint, 'replayed', orderId, true) : reply(409, { error: 'idempotency_conflict' }, endpoint, 'idempotency_conflict', orderId);

  const finish = async (status: number, body: Record<string, unknown>): Promise<EngineResponse> => {
    const outcome = String(body['outcome'] ?? body['error'] ?? 'unknown');
    const stored = await deps.saveIdempotent(idempotencyKey, status === 404 ? null : orderId, { method: request.method, endpoint: path, bodyHash: auth.bodyHash, status, body });
    if (!same(stored)) return reply(409, { error: 'idempotency_conflict' }, endpoint, 'idempotency_conflict', orderId);
    return reply(stored.status, stored.body, endpoint, outcome, orderId);
  };
  const fromRpc = (result: RpcResult) => finish(OUTCOME_STATUS[result.outcome] ?? 409, result);

  const json = parseJson(request.rawBody);

  if (endpoint === 'stage') {
    const body = stageBody.safeParse(json);
    if (!body.success) return finish(400, { error: 'invalid_body' });
    return fromRpc(await deps.stageDelivery({ orderId, orderReference: body.data.order_reference, recipientEmail: body.data.recipient_email, deliveryVersion: body.data.delivery_version, photoCount: body.data.photo_count, manifestChecksum: body.data.manifest_checksum }));
  }

  if (endpoint === 'dispatched') {
    const body = dispatchedBody.safeParse(json);
    if (!body.success) return finish(400, { error: 'invalid_body' });
    const delivery = await deps.loadDelivery(orderId, body.data.delivery_version);
    if (!delivery) return finish(404, { outcome: 'delivery_not_found' });
    // A transfer is only accepted against an owner approval that still verifies. A repeat report of a
    // transfer already recorded goes to the database, which answers with the original result.
    if (delivery.status !== 'dispatched' && delivery.status !== 'downloaded') {
      if (delivery.status !== 'approved') return finish(409, { outcome: 'not_approved', status: delivery.status });
      if (!(await approvalIsValid(delivery, deps.verifyApprovalSignature))) return finish(409, { outcome: 'approval_invalid' });
    }
    return fromRpc(await deps.markDispatched({ orderId, deliveryVersion: body.data.delivery_version, approvalNonce: body.data.approval_nonce, manifestChecksum: body.data.manifest_checksum, masvPackageId: body.data.masv_package_id, masvTransferId: body.data.masv_transfer_id ?? null }));
  }

  const body = downloadedBody.safeParse(json);
  if (!body.success) return finish(400, { error: 'invalid_body' });
  const event = body.data.download_event;
  return fromRpc(await deps.markDownloaded({ orderId, deliveryVersion: body.data.delivery_version, masvPackageId: body.data.masv_package_id, evidence: { source: event.source, event_id: event.event_id ?? null, downloaded_at: event.downloaded_at } }));
}
