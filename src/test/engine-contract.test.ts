import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { approvalKeyInfo, canonicalJson, signDecision, verifyDecision, type DecisionPayload } from '@/lib/delivery-approval';
import { ENGINE_WORKFLOW_STATUS, handleEngineRequest, toEngineWorkflowStatus, type ChangeRow, type EngineDeps, type StoredResponse } from '@/lib/engine-api';
import { engineIdempotencyKey, hmacSha256Hex, requestCanonical, responseCanonical, sha256Hex, signEngineRequest, signEngineResponse } from '@/lib/engine-auth';

// The engine's own contract file. Every key in it is a public test value and is used nowhere else.
const contract = JSON.parse(readFileSync('src/test/fixtures/website_contract.json', 'utf8')) as {
  request_signature: { key_utf8: string; method: string; path: string; timestamp: string; nonce: string; body_utf8: string; canonical: string; expected_header: string };
  response_signature: { key_utf8: string; status: number; path: string; request_nonce: string; body_utf8: string; canonical: string; expected_header: string };
  idempotency_key: { namespace: string; report_key: string; body_utf8: string; expected: string };
  approval: { ed25519_seed_hex: string; public_key_b64: string; expected_kid: string; payload: DecisionPayload; expected_canonical_utf8: string; expected_envelope: { format: string; kid: string; payload: string; signature: string } };
};
const hexBytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

describe('Engine contract vectors, byte for byte', () => {
  it('request signature', async () => {
    const v = contract.request_signature;
    expect(requestCanonical({ method: v.method, path: v.path, timestamp: v.timestamp, nonce: v.nonce, bodyHash: await sha256Hex(v.body_utf8) })).toBe(v.canonical);
    expect(await signEngineRequest(v.key_utf8, { method: v.method, path: v.path, timestamp: v.timestamp, nonce: v.nonce, body: v.body_utf8 })).toBe(v.expected_header);
  });
  it('uses the Keychain key as the literal text of its 64 hex characters, never hex-decoded', async () => {
    const keyText = 'ab'.repeat(32);
    const asText = await hmacSha256Hex(keyText, 'm');
    const key = await crypto.subtle.importKey('raw', hexBytes(keyText), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const decoded = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('m'))), (b) => b.toString(16).padStart(2, '0')).join('');
    expect(asText).toBe('556c09bf8cf33ce4320ca61b36c2e6292bc28f9ed9bc8de770455896d9f419e0'); // Python: hmac.new(key_text.encode('utf-8'), b'm', sha256)
    expect(asText).not.toBe(decoded);
  });
  it('response signature', async () => {
    const v = contract.response_signature;
    expect(responseCanonical({ status: v.status, path: v.path, nonce: v.request_nonce, bodyHash: await sha256Hex(v.body_utf8) })).toBe(v.canonical);
    expect(await signEngineResponse(v.key_utf8, { status: v.status, path: v.path, nonce: v.request_nonce, body: v.body_utf8 })).toBe(v.expected_header);
  });
  it('idempotency key', async () => {
    const v = contract.idempotency_key;
    expect(await engineIdempotencyKey(v.namespace, v.report_key, v.body_utf8)).toBe(v.expected);
  });
  it('canonical approval payload and Ed25519 envelope', async () => {
    const v = contract.approval;
    const seed = hexBytes(v.ed25519_seed_hex);
    expect(canonicalJson(v.payload)).toBe(v.expected_canonical_utf8);
    expect(await approvalKeyInfo(seed)).toEqual({ kid: v.expected_kid, publicKeyB64: v.public_key_b64 });
    const envelope = await signDecision(v.payload, seed);
    expect(envelope).toEqual(v.expected_envelope);
    expect(verifyDecision(envelope, v.public_key_b64)).toEqual(v.payload);
  });
});

// ---- Behaviour of the seven routes, with an in-memory stand-in for the database ----
const KEY = 'route-test-request-key';
const NOW = new Date('2026-12-20T10:00:00.000Z');
const HOST = 'https://orvellstudio.com';
const PREFIX = '/api/public/engine/v1';
const PAID = '0f4f1c2e-7302-4a6b-9c1d-000000007302';
const UNPAID = '0f4f1c2e-7302-4a6b-9c1d-000000007303';
const SUM = 'a'.repeat(64);
type Delivery = { version: string; checksum: string; status: string; nonce: string | null; packageId: string | null };

function world() {
  const orders = new Map([
    [PAID, { orderReference: 'ORV-2026-7302', paymentStatus: 'paid', email: 'Emma@Example.com' }],
    [UNPAID, { orderReference: 'ORV-2026-7303', paymentStatus: 'pending', email: 'unpaid@example.com' }],
  ]);
  const deliveries: Delivery[] = [];
  const nonces = new Set<string>();
  const stored = new Map<string, StoredResponse>();
  const calls: string[] = [];
  const find = (version: string) => deliveries.find((item) => item.version === version);
  const rows: ChangeRow[] = [1, 2, 3].map((n) => ({ order_id: `0f4f1c2e-7302-4a6b-9c1d-00000000000${n}`, changed_at: `2026-12-19T10:00:0${n}.000Z`, workflow_status: n === 3 ? 'completed' : 'awaiting_file_upload' }));
  const deps: EngineDeps = {
    secret: KEY, now: NOW,
    claimNonce: async (nonce) => !nonces.has(nonce) && Boolean(nonces.add(nonce)),
    findIdempotent: async (key) => stored.get(key) ?? null,
    saveIdempotent: async (key, _order, response) => { if (!stored.has(key)) stored.set(key, response); return stored.get(key) as StoredResponse; },
    loadOrder: async (id) => orders.get(id) ?? null,
    listChanges: async (after, take) => rows.filter((row) => !after || row.changed_at > after.changed_at).slice(0, take),
    stageDelivery: async (input) => {
      calls.push('stage');
      const existing = find(input.deliveryVersion);
      if (existing) return { outcome: existing.checksum === input.manifestChecksum ? 'version_exists' : 'version_conflict' };
      for (const item of deliveries) if (item.status === 'staged' || item.status === 'approved') item.status = 'superseded';
      deliveries.push({ version: input.deliveryVersion, checksum: input.manifestChecksum, status: 'staged', nonce: null, packageId: null });
      return { outcome: 'staged', delivery_id: 'd-1' };
    },
    listPendingDecisions: async () => [],
    recordDecisionOutcome: async (input) => {
      const item = find(input.deliveryVersion);
      if (!item) return { outcome: 'delivery_not_found' };
      const invalidated = input.outcome === 'refused' && item.status === 'approved';
      if (invalidated) item.status = 'approval_invalid';
      return { outcome: 'recorded', invalidated };
    },
    loadDelivery: async (_order, version) => { const item = find(version); return item ? { status: item.status, masvPackageId: item.packageId } : null; },
    markDispatched: async (input) => {
      const item = find(input.deliveryVersion);
      if (!item || item.status !== 'approved' || item.nonce !== input.approvalNonce || item.checksum !== input.manifestChecksum) return { outcome: 'not_approved' };
      item.status = 'dispatched'; item.packageId = input.masvPackageId;
      return { outcome: 'dispatched' };
    },
    markDownloaded: async (input) => { const item = find(input.deliveryVersion); if (item) item.status = 'downloaded'; return { outcome: 'downloaded' }; },
  };
  let counter = 0;
  const send = async (method: string, route: string, body: unknown, over: { key?: string; idem?: string; nonce?: string; timestamp?: string; signature?: string; signedBody?: string } = {}) => {
    const path = `${PREFIX}/${route}`;
    const raw = method === 'GET' ? '' : JSON.stringify(body);
    const nonce = over.nonce ?? `eng_${(counter += 1)}`;
    const timestamp = over.timestamp ?? String(Math.floor(NOW.getTime() / 1000));
    const signature = over.signature ?? (await signEngineRequest(over.key ?? KEY, { method, path, timestamp, nonce, body: over.signedBody ?? raw }));
    const headers: Record<string, string> = { 'x-orvell-timestamp': timestamp, 'x-orvell-nonce': nonce, 'x-orvell-signature': signature, ...(over.idem ? { 'idempotency-key': over.idem } : {}) };
    const result = await handleEngineRequest({ method, url: `${HOST}${path}`, secure: true, header: (name) => headers[name.toLowerCase()] ?? null, rawBody: new TextEncoder().encode(raw) }, deps);
    return { status: result.status, body: result.body, effect: result.effect, nonce: result.nonce, path: result.path };
  };
  return { send, deliveries, calls, find };
}
const stageBody = (over: Record<string, unknown> = {}) => ({ order_reference: 'ORV-2026-7302', recipient_email: 'emma@example.com', delivery_version: '1', photo_count: 300, manifest_checksum: SUM, qc: { result: 'PASS', warnings: 0 }, ...over });
const idem = (n: number) => `00000000-0000-5000-8000-00000000000${n}`;
const stage = `orders/${PAID}/deliveries/stage`;

describe('Engine request authentication', () => {
  it('accepts a correctly signed request and binds the answer to its nonce and path', async () => {
    const { send } = world();
    const result = await send('POST', 'orders/changes', { after: null, bootstrap: false, limit: 100 }, { nonce: 'eng_abc' });
    expect(result.status).toBe(200);
    expect([result.nonce, result.path]).toEqual(['eng_abc', `${PREFIX}/orders/changes`]);
  });
  it.each([
    ['a wrong key', { key: 'another-key' }],
    ['a timestamp 301 seconds old', { timestamp: String(Math.floor(NOW.getTime() / 1000) - 301) }],
    ['a signature made for a different body', { signedBody: '{"limit":1}' }],
    ['the old signature format without the v1= prefix', { signature: 'f'.repeat(64) }],
  ])('refuses %s with 401', async (_name, over) => {
    expect(await world().send('POST', 'orders/changes', { limit: 100 }, over)).toMatchObject({ status: 401, body: { error: 'unauthorized' } });
  });
  it('refuses a nonce that has been used before', async () => {
    const { send } = world();
    expect((await send('POST', 'orders/changes', {}, { nonce: 'eng_once' })).status).toBe(200);
    expect((await send('POST', 'orders/changes', {}, { nonce: 'eng_once' })).status).toBe(401);
  });
});

describe('Order feed and contact', () => {
  it('pages through orders and returns the cursor for the next call', async () => {
    const { send } = world();
    const first = (await send('POST', 'orders/changes', { after: null, bootstrap: true, limit: 2 })).body as { orders: ChangeRow[]; next: unknown; more: boolean; as_of: string };
    expect([first.orders.length, first.more, first.as_of]).toEqual([2, true, '2026-12-20T10:00:00.000Z']);
    const second = (await send('POST', 'orders/changes', { after: first.next, limit: 2 })).body as { orders: ChangeRow[]; next: unknown; more: boolean };
    expect([second.orders.length, second.more]).toEqual([1, false]);
    // Nothing new: the cursor is handed back unchanged.
    expect(((await send('POST', 'orders/changes', { after: second.next })).body as { next: unknown }).next).toEqual(second.next);
    expect((await send('POST', 'orders/changes', { limit: 101 })).body).toEqual({ error: 'invalid_limit' });
  });
  it('names order statuses the way the engine does, without changing the website status', async () => {
    expect(toEngineWorkflowStatus('awaiting_file_upload')).toBe('awaiting_upload');
    expect([toEngineWorkflowStatus('delivered'), toEngineWorkflowStatus('completed')]).toEqual(['delivered', 'completed']);
    expect(Object.keys(ENGINE_WORKFLOW_STATUS)).toHaveLength(8);
    const { send } = world();
    const feed = (await send('POST', 'orders/changes', { after: null, limit: 100 })).body as { orders: ChangeRow[] };
    expect(feed.orders.map((order) => order['workflow_status'])).toEqual(['awaiting_upload', 'awaiting_upload', 'completed']);
  });
  it('releases a customer email for paid orders only', async () => {
    const { send } = world();
    expect(await send('POST', `orders/${PAID}/contact`, { purpose: 'dispatch' })).toMatchObject({ status: 200, body: { email: 'Emma@Example.com' } });
    expect(await send('POST', `orders/${UNPAID}/contact`, { purpose: 'prepare' })).toMatchObject({ status: 409, body: { error: 'not_paid' } });
    expect(await send('POST', `orders/${PAID}/contact`, { purpose: 'marketing' })).toMatchObject({ status: 400, body: { error: 'invalid_purpose' } });
    expect(await send('POST', `orders/0f4f1c2e-7302-4a6b-9c1d-0000000099ff/contact`, { purpose: 'prepare' })).toMatchObject({ status: 404, body: { error: 'order_not_found' } });
  });
});

describe('Delivery reports', () => {
  it('requires a UUID Idempotency-Key, replays the same request and refuses a different body with 409', async () => {
    const { send, calls } = world();
    expect(await send('POST', stage, stageBody())).toMatchObject({ status: 400, body: { error: 'idempotency_key_required' } });
    const first = await send('POST', stage, stageBody(), { idem: idem(1) });
    expect(first).toMatchObject({ status: 201, body: { outcome: 'staged' }, effect: { kind: 'staged', deliveryId: 'd-1' } });
    const again = await send('POST', stage, stageBody(), { idem: idem(1) });
    expect(again).toMatchObject({ status: 201, body: { outcome: 'staged' } });
    // The repeat did no work and triggers no second email.
    expect(again.effect).toBeUndefined();
    expect(calls).toEqual(['stage']);
    expect(await send('POST', stage, stageBody({ photo_count: 301 }), { idem: idem(1) })).toMatchObject({ status: 409, body: { error: 'idempotency_conflict' } });
  });
  it('checks a staged delivery against the order, and supersedes the earlier version', async () => {
    const { send, find } = world();
    expect(await send('POST', stage, stageBody({ extra: 1 }), { idem: idem(1) })).toMatchObject({ status: 400, body: { error: 'unexpected_field' } });
    expect(await send('POST', stage, stageBody({ order_reference: 'ORV-2026-0001' }), { idem: idem(2) })).toMatchObject({ status: 409, body: { outcome: 'order_mismatch' } });
    expect(await send('POST', stage, stageBody({ recipient_email: 'other@example.com' }), { idem: idem(3) })).toMatchObject({ status: 409, body: { outcome: 'recipient_mismatch' } });
    expect(await send('POST', stage, stageBody({ delivery_version: 1 }), { idem: idem(4) })).toMatchObject({ status: 400, body: { error: 'delivery_version_must_be_text' } });
    expect((await send('POST', stage, stageBody(), { idem: idem(5) })).status).toBe(201);
    expect(await send('POST', stage, stageBody({ qc: { result: 'PASS', warnings: 1 } }), { idem: idem(6) })).toMatchObject({ status: 200, body: { outcome: 'version_exists' } });
    expect(await send('POST', stage, stageBody({ manifest_checksum: 'b'.repeat(64) }), { idem: idem(7) })).toMatchObject({ status: 409, body: { outcome: 'version_conflict' } });
    expect((await send('POST', stage, stageBody({ delivery_version: '2' }), { idem: idem(8) })).status).toBe(201);
    expect([find('1')?.status, find('2')?.status]).toEqual(['superseded', 'staged']);
  });
  it('never records a transfer without the owner approval of that exact version', async () => {
    const { send, find } = world();
    const dispatched = `orders/${PAID}/deliveries/dispatched`;
    const nonce = '5b0f8a52-9d1e-4c33-8f7a-1d2e3f405162';
    const report = { delivery_version: '1', approval_nonce: nonce, manifest_checksum: SUM, masv_package_id: 'PKG0001' };
    expect(await send('POST', dispatched, report, { idem: idem(1) })).toMatchObject({ status: 404, body: { outcome: 'delivery_not_found' } });
    await send('POST', stage, stageBody(), { idem: idem(2) });
    // Staged but not approved: the engine cannot release it.
    expect(await send('POST', dispatched, report, { idem: idem(3) })).toMatchObject({ status: 409, body: { outcome: 'not_approved' } });
    const delivery = find('1');
    if (delivery) { delivery.status = 'approved'; delivery.nonce = nonce; }
    expect(await send('POST', dispatched, { ...report, approval_nonce: '00000000-0000-4000-8000-000000000000' }, { idem: idem(4) })).toMatchObject({ status: 409, body: { outcome: 'not_approved' } });
    expect(await send('POST', dispatched, report, { idem: idem(5) })).toMatchObject({ status: 200, body: { outcome: 'dispatched' }, effect: { kind: 'dispatched', orderId: PAID } });
    const repeat = await send('POST', dispatched, report, { idem: idem(6) });
    expect(repeat).toMatchObject({ status: 200, body: { outcome: 'already_dispatched' } });
    expect(repeat.effect).toBeUndefined();
  });
  it('completes an order only on a MASV download of the dispatched package', async () => {
    const { send, find, deliveries } = world();
    const downloaded = `orders/${PAID}/deliveries/downloaded`;
    const report = { delivery_version: '1', masv_package_id: 'PKG0001', download_event: { source: 'masv_api' } };
    deliveries.push({ version: '1', checksum: SUM, status: 'approved', nonce: null, packageId: null });
    expect(await send('POST', downloaded, report, { idem: idem(1) })).toMatchObject({ status: 409, body: { outcome: 'not_dispatched' } });
    const delivery = find('1');
    if (delivery) { delivery.status = 'dispatched'; delivery.packageId = 'PKG0001'; }
    expect(await send('POST', downloaded, { ...report, masv_package_id: 'OTHER' }, { idem: idem(2) })).toMatchObject({ status: 409, body: { outcome: 'package_mismatch' } });
    expect(await send('POST', downloaded, { ...report, download_event: { source: 'engine' } }, { idem: idem(3) })).toMatchObject({ status: 400, body: { error: 'invalid_source' } });
    expect(find('1')?.status).toBe('dispatched');
    expect(await send('POST', downloaded, report, { idem: idem(4) })).toMatchObject({ status: 200, body: { outcome: 'downloaded' } });
    expect(await send('POST', downloaded, report, { idem: idem(5) })).toMatchObject({ status: 200, body: { outcome: 'already_downloaded' } });
  });
  it('records the engine answer to a decision and cancels an approval the engine refused', async () => {
    const { send, find, deliveries } = world();
    const outcome = `orders/${PAID}/deliveries/decision-outcome`;
    expect(await send('POST', outcome, { delivery_version: '1', outcome: 'approved' }, { idem: idem(1) })).toMatchObject({ status: 404, body: { error: 'delivery_not_found' } });
    deliveries.push({ version: '1', checksum: SUM, status: 'approved', nonce: null, packageId: null });
    expect(await send('POST', outcome, { delivery_version: '1', nonce: 'n-1', outcome: 'refused', reason: 'expired' }, { idem: idem(2) })).toMatchObject({ status: 200, body: { outcome: 'recorded' }, effect: { kind: 'approval_refused' } });
    expect(find('1')?.status).toBe('approval_invalid');
  });
});
