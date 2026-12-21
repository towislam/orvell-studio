import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// A disposable local PostgreSQL instance running the real AI-objection migration: never connects to Lovable Cloud.
let directory: string;
let db: ReturnType<typeof postgres>;
let started = false;
const local = (program: string, args: string[]) => {
  const executable = realpathSync(execFileSync('which', [program], { encoding: 'utf8' }).trim());
  return process.getuid?.() === 0
    ? execFileSync('runuser', ['-u', 'nobody', '--', executable, ...args], { stdio: 'pipe' })
    : execFileSync(executable, args, { stdio: 'pipe' });
};
const ORDER = '00000000-0000-4000-8000-000000000001';
const PHOTOGRAPHER = '00000000-0000-4000-8000-000000000002';
const OWNER = '00000000-0000-4000-8000-000000000003';
const ADMIN = '00000000-0000-4000-8000-000000000004';
const STRANGER = '00000000-0000-4000-8000-000000000005';
const record = async (actor: string, objected: boolean, order = ORDER) =>
  (await db`SELECT public.record_ai_objection(${order}, ${actor}, ${objected}, 'privacy-2026-12-13') AS outcome`)[0]!['outcome'];
const feedOrder = async () => {
  await db`UPDATE orders SET updated_at = now() - interval '1 minute' WHERE id = ${ORDER}`;
  return (await db`SELECT public.engine_order_changes(NULL, NULL, 10) AS feed`)[0]!['feed'][0];
};

beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), 'orvell-ai-objection-'));
  chmodSync(directory, 0o777);
  local('initdb', ['-D', join(directory, 'db'), '-A', 'trust', '-U', 'local_test', '--no-locale']);
  local('pg_ctl', ['-D', join(directory, 'db'), '-l', join(directory, 'postgres.log'), '-o', `-k ${directory} -h '' -p 55443`, '-w', 'start']);
  started = true;
  db = postgres({ host: directory, port: 55443, username: 'local_test', database: 'postgres', max: 1, ssl: false, onnotice: () => {} });
  await db.unsafe(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TYPE public.app_role AS ENUM ('admin');
    CREATE TABLE user_roles (user_id uuid, role app_role);
    CREATE FUNCTION public.has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
      AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user_id AND role = _role) $$;
    CREATE FUNCTION public.refuse_history_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'history is permanent'; END $$;
    CREATE TABLE photographers (id uuid PRIMARY KEY, user_id uuid, business_name text, name text, email text);
    CREATE TABLE orders (id uuid PRIMARY KEY, photographer_id uuid, order_reference text, package_name text, photograph_count integer,
      payment_status text, workflow_status text, stripe_payment_reference text, order_type text, terms_version text, privacy_version text,
      dps_version text, terms_accepted_at timestamptz, created_at timestamptz DEFAULT now() - interval '1 day', updated_at timestamptz DEFAULT now() - interval '1 day');
    CREATE TABLE order_deliveries (id uuid, order_id uuid, status text, delivery_version text, staged_at timestamptz);
    CREATE TABLE delivery_download_links (delivery_id uuid, first_opened_at timestamptz);
    CREATE TABLE order_retention_events (order_id uuid, kind text, ref text, status text, occurred_at timestamptz, event_id text, months integer, full_refund boolean);
    CREATE TABLE upload_invitations (id uuid, order_id uuid, completed_attempt_id uuid);
    CREATE TABLE upload_attempts (id uuid, invitation_id uuid, order_id uuid, masv_package_id text, status text, verified_at timestamptz);
    GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
    GRANT SELECT ON orders, photographers TO authenticated;
  `);
  await db.unsafe(readFileSync('drizzle/migrations/0023_order_ai_objections.sql', 'utf8'));
  await db`INSERT INTO photographers (id, user_id, business_name, name, email) VALUES (${PHOTOGRAPHER}, ${OWNER}, 'Studio', 'Owner', 'owner@example.com')`;
  await db`INSERT INTO orders (id, photographer_id, order_reference, package_name, photograph_count, payment_status, workflow_status, terms_version, privacy_version)
    VALUES (${ORDER}, ${PHOTOGRAPHER}, 'ORV-TEST-0001', 'ESSENTIAL', 300, 'paid', 'awaiting_file_upload', 'terms-1', 'privacy-1')`;
  await db`INSERT INTO user_roles VALUES (${ADMIN}, 'admin')`;
}, 20000);

afterAll(async () => {
  if (db) await db.end();
  if (started) local('pg_ctl', ['-D', join(directory, 'db'), '-m', 'immediate', '-w', 'stop']);
  if (directory) rmSync(directory, { recursive: true, force: true });
});

describe('AI objection history', () => {
  it('starts empty in the engine feed', async () => {
    expect((await feedOrder())['ai_objections']).toEqual([]);
  });

  it('refuses anyone who is neither the order owner nor an administrator', async () => {
    expect(await record(STRANGER, true)).toBe('forbidden');
    expect(await record(OWNER, true, '00000000-0000-4000-8000-0000000000ff')).toBe('order_not_found');
    expect((await db`SELECT count(*)::int AS n FROM order_ai_objections`)[0]!['n']).toBe(0);
  });

  it('records the owner objection once, touches the order and repeats as unchanged', async () => {
    const before = (await db`SELECT updated_at FROM orders WHERE id = ${ORDER}`)[0]!['updated_at'];
    expect(await record(OWNER, true)).toBe('recorded');
    expect(await record(OWNER, true)).toBe('unchanged');
    const after = (await db`SELECT updated_at FROM orders WHERE id = ${ORDER}`)[0]!['updated_at'];
    expect(after.getTime()).toBeGreaterThan(before.getTime());
    expect(await db`SELECT objected, source FROM order_ai_objections`).toEqual([{ objected: true, source: 'customer' }]);
  });

  it('adds an administrator withdrawal as a new entry and leaves Terms and Privacy acceptance alone', async () => {
    expect(await record(ADMIN, false)).toBe('recorded');
    const order = await feedOrder();
    expect(order['ai_objections'].map((row: { objected: boolean }) => row.objected)).toEqual([true, false]);
    expect(order['ai_objections'][1]).toMatchObject({ policy_version: 'privacy-2026-12-13' });
    expect(order['ai_objections'][1]['recorded_at']).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(order).toMatchObject({ terms_version: 'terms-1', privacy_version: 'privacy-1', terms_accepted_at: null });
    expect((await db`SELECT source FROM order_ai_objections ORDER BY recorded_at DESC LIMIT 1`)[0]!['source']).toBe('admin');
  });

  it('never lets an entry be edited or deleted', async () => {
    await expect(db`UPDATE order_ai_objections SET objected = true`).rejects.toThrow(/permanent/);
    await expect(db`DELETE FROM order_ai_objections`).rejects.toThrow(/permanent/);
  });

  it('lets signed-in users read only their own order, and write nothing directly', async () => {
    const as = (uid: string, sql: string) => db.begin(async (tx) => {
      await tx.unsafe(`SET LOCAL ROLE authenticated; SET LOCAL test.uid = '${uid}'`);
      return tx.unsafe(sql);
    });
    expect(await as(OWNER, 'SELECT count(*)::int AS n FROM order_ai_objections')).toEqual([{ n: 2 }]);
    expect(await as(ADMIN, 'SELECT count(*)::int AS n FROM order_ai_objections')).toEqual([{ n: 2 }]);
    expect(await as(STRANGER, 'SELECT count(*)::int AS n FROM order_ai_objections')).toEqual([{ n: 0 }]);
    await expect(as(OWNER, `INSERT INTO order_ai_objections (order_id, objected, policy_version, source, actor_id) VALUES ('${ORDER}', true, 'v', 'customer', '${OWNER}')`)).rejects.toThrow(/permission denied/);
    await expect(as(OWNER, `SELECT public.record_ai_objection('${ORDER}', '${OWNER}', true, 'v')`)).rejects.toThrow(/permission denied/);
  });
});
