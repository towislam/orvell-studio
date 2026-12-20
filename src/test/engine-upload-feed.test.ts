import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ChangeRow } from '@/lib/engine-api';

// A disposable local PostgreSQL instance: never connects to Lovable Cloud, MASV or email.
let directory: string;
let db: ReturnType<typeof postgres>;
let started = false;
const local = (program: string, args: string[]) => {
  // Resolve packaged binary symlinks so PostgreSQL can find its own library directory.
  const executable = realpathSync(execFileSync('which', [program], { encoding: 'utf8' }).trim());
  return process.getuid?.() === 0
    ? execFileSync('runuser', ['-u', 'nobody', '--', executable, ...args], { stdio: 'pipe' })
    : execFileSync(executable, args, { stdio: 'pipe' });
};
const ORDER = '00000000-0000-4000-8000-000000000001';
const INVITATION = '00000000-0000-4000-8000-000000000002';
const ATTEMPT = '00000000-0000-4000-8000-000000000003';

beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), 'orvell-upload-feed-'));
  chmodSync(directory, 0o777);
  local('initdb', ['-D', join(directory, 'db'), '-A', 'trust', '-U', 'local_test', '--no-locale']);
  local('pg_ctl', ['-D', join(directory, 'db'), '-l', join(directory, 'postgres.log'), '-o', `-k ${directory} -h '' -p 55439`, '-w', 'start']);
  started = true;
  db = postgres({ host: directory, port: 55439, username: 'local_test', database: 'postgres', max: 1, ssl: false });
  await db.unsafe(`
    CREATE TYPE public.workflow_status AS ENUM ('awaiting_file_upload', 'files_received', 'awaiting_editing', 'editing_in_progress', 'quality_control', 'ready_for_delivery', 'delivered', 'completed');
    CREATE TABLE photographers (id uuid PRIMARY KEY, business_name text, name text, email text);
    CREATE TABLE orders (id uuid PRIMARY KEY, photographer_id uuid, order_reference text, package_name text,
      photograph_count integer, payment_status text, workflow_status workflow_status, stripe_payment_reference text,
      created_at timestamptz DEFAULT now() - interval '1 day', updated_at timestamptz DEFAULT now() - interval '1 day', upload_received_at timestamptz);
    CREATE TABLE order_deliveries (order_id uuid, status text);
    CREATE TABLE upload_invitations (id uuid PRIMARY KEY, order_id uuid, status text, completed_at timestamptz, completed_attempt_id uuid);
    CREATE TABLE upload_attempts (id uuid PRIMARY KEY, invitation_id uuid, order_id uuid, masv_package_id text, status text, verified_at timestamptz, last_checked_at timestamptz);
    CREATE TABLE upload_invitation_events (invitation_id uuid, order_id uuid, event text, detail jsonb);
  `);
  const confirmation = readFileSync('drizzle/migrations/0011_delivery_download_links.sql', 'utf8');
  await db.unsafe(confirmation.slice(confirmation.indexOf('CREATE OR REPLACE FUNCTION public.record_upload_confirmation')));
  await db.unsafe(readFileSync('drizzle/migrations/0014_engine_order_changes_upload_confirmation.sql', 'utf8'));
}, 20000);

afterAll(async () => {
  if (db) await db.end();
  if (started) local('pg_ctl', ['-D', join(directory, 'db'), '-m', 'immediate', '-w', 'stop']);
  if (directory) rmSync(directory, { recursive: true, force: true });
});

beforeEach(async () => {
  await db.unsafe(`TRUNCATE orders, photographers, order_deliveries, upload_invitations, upload_attempts, upload_invitation_events;
    INSERT INTO photographers VALUES ('${ORDER}', 'Test studio', 'Test photographer', 'test@example.invalid');
    INSERT INTO orders (id, photographer_id, order_reference, package_name, photograph_count, payment_status, workflow_status)
      VALUES ('${ORDER}', '${ORDER}', 'ORV-TEST', 'CLASSIC', 300, 'paid', 'awaiting_file_upload');
    INSERT INTO upload_invitations VALUES ('${INVITATION}', '${ORDER}', 'active', NULL, NULL);
    INSERT INTO upload_attempts VALUES ('${ATTEMPT}', '${INVITATION}', '${ORDER}', 'MASV_Exact-Package123', 'started', NULL, NULL);`);
});

async function feed(): Promise<ChangeRow> {
  const rows = await db<{ items: ChangeRow[] }[]>`SELECT engine_order_changes(NULL, NULL, 100) AS items`;
  expect(rows[0]?.items).toHaveLength(1);
  return rows[0]!.items[0]!;
}
async function confirm() {
  const result = await db`SELECT record_upload_confirmation(${ATTEMPT}::uuid, 'verified', '2026-12-18T09:00:00Z'::timestamptz) AS outcome`;
  expect(result[0]?.['outcome']).toBe('verified');
  const recorded = await db<{ stamp: string }[]>`SELECT to_char(verified_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp FROM upload_attempts WHERE id = ${ATTEMPT}`;
  return recorded[0]!.stamp;
}

describe('Authoritative confirmed uploads in engine_order_changes (isolated PostgreSQL)', () => {
  it('returns exact MASV package ID and actual verification timestamp after successful confirmation', async () => {
    const stamp = await confirm();
    expect(await feed()).toMatchObject({ workflow_status: 'files_received', upload_received_at: stamp, upload_masv_package_id: 'MASV_Exact-Package123' });
    // The completion/process timestamp can be earlier; it must not replace the actual verification time.
    expect(stamp).not.toBe('2026-12-18T09:00:00.000000Z');
    expect(stamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
  });
  it('returns null before confirmation even when a manual order timestamp exists', async () => {
    await db`UPDATE orders SET upload_received_at = now(), workflow_status = 'completed' WHERE id = ${ORDER}`;
    expect(await feed()).toMatchObject({ upload_received_at: null, upload_masv_package_id: null });
  });
  it.each(['awaiting_editing', 'editing_in_progress', 'quality_control', 'ready_for_delivery', 'delivered', 'completed'])('retains confirmed values in a subsequent change at %s', async (status) => {
    const stamp = await confirm();
    await db`UPDATE orders SET workflow_status = ${status}::workflow_status, updated_at = now() - interval '4 seconds' WHERE id = ${ORDER}`;
    expect(await feed()).toMatchObject({ workflow_status: status, upload_received_at: stamp, upload_masv_package_id: 'MASV_Exact-Package123' });
  });
  it.each(['late', 'failed', 'extra', 'abandoned', 'reported'])('does not expose an unaccepted %s package', async (status) => {
    await db`UPDATE upload_attempts SET status = ${status}, verified_at = now() WHERE id = ${ATTEMPT}`;
    expect(await feed()).toMatchObject({ upload_received_at: null, upload_masv_package_id: null });
  });
  it('keeps the first accepted upload when a reissued invitation later completes', async () => {
    const stamp = await confirm();
    await db.unsafe(`INSERT INTO upload_invitations VALUES ('00000000-0000-4000-8000-000000000004', '${ORDER}', 'completed', now(), '00000000-0000-4000-8000-000000000005');
      INSERT INTO upload_attempts VALUES ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000004', '${ORDER}', 'SECOND-PACKAGE', 'verified', now() + interval '1 second', now());`);
    expect(await feed()).toMatchObject({ upload_received_at: stamp, upload_masv_package_id: 'MASV_Exact-Package123' });
  });
});